"""Evidence-based decisions. Absence, contradictions and insufficient observation are distinct."""

import re
import unicodedata
from decimal import Decimal

from .money import condition_reason, prices
from .schema import Evidence, Finding, Rule


def norm(s):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", s).casefold())


def bounds(r: Rule, duration: float):
    if r.window == "first":
        return 0, min(duration, r.seconds)
    if r.window == "last":
        return max(0, duration - r.seconds), duration
    return 0, duration


def relevant(e: Evidence, r: Rule, duration: float):
    a, b = bounds(r, duration)
    return a <= e.start < b if e.source == "screen" else e.start < b and e.end > a


def label(r: Rule):
    c = {
        "screen": "画面",
        "speech": "口播",
        "both": "画面和口播",
        "either": "画面或口播",
        "file": "",
        "human": "",
    }[r.channel]
    w = {"all": "", "first": f"前 {r.seconds:g} 秒", "last": f"最后 {r.seconds:g} 秒"}[r.window]
    return {
        "price": f"{w}{c}价格为 {r.target} 元",
        "require": f"{w}{c}出现「{r.target}」",
        "avoid": f"{w}{c}不含「{r.target}」",
        "manual": r.target,
        "duration": f"时长不超过 {r.target} 秒",
        "ratio": f"画幅 {r.target}",
        "black": f"连续黑场不超过 {r.target} 秒",
        "silence": f"连续静音不超过 {r.target} 秒",
    }[r.kind]


def finding(rule, status, reason, action="", items=(), detail=None):
    return Finding(
        rule_id=rule.identity,
        status=status,
        reason=reason,
        action=action,
        evidence=list(dict.fromkeys(e.key for e in items))[:12],
        detail=detail or {},
    )


def sparse(items, limit=4):
    # Keep a few temporally distinct references instead of repeated adjacent detections.
    out = []
    for item in sorted(items, key=lambda e: e.start):
        if all(x.source != item.source or abs(x.start - item.start) > 0.65 for x in out):
            out.append(item)
    return out[:limit]


def decide(r: Rule, meta: dict, evidence: list[Evidence], coverage: dict):
    duration = meta["duration"]
    if r.kind == "manual":
        return finding(r, "manual", "这项要求需要结合创意语境判断。", "请播放原片并填写判断依据。")
    if r.kind == "ratio":
        x, y = map(int, r.target.split(":"))
        ok = abs(meta["width"] / meta["height"] / (x / y) - 1) <= 0.01
        return finding(
            r,
            "matched" if ok else "conflict",
            f"源视频为 {meta['width']} × {meta['height']}，比例容差 1%。",
            "" if ok else "调整项目画布，按要求重新导出。",
        )
    if r.kind == "duration":
        ok = duration <= float(r.target) + 0.04
        return finding(
            r,
            "matched" if ok else "conflict",
            f"文件时长 {duration:g} 秒，容差 0.04 秒。",
            "" if ok else f"缩短至 {r.target} 秒以内。",
        )
    if r.kind in {"black", "silence"}:
        if r.kind == "silence" and not meta["audio"]:
            return finding(r, "uncertain", "文件没有音轨。", "确认无声是否符合交付要求。")
        active = [
            e
            for e in evidence
            if e.source == "file" and e.method == r.kind and e.end - e.start > float(r.target) + 1e-4
        ]
        unit = "黑场" if r.kind == "black" else "静音"
        return finding(
            r,
            "conflict" if active else "clear",
            f"发现 {len(active)} 段超过阈值的{unit}。" if active else "本次扫描未发现超过阈值的片段。",
            "核对转场或音轨是否有意留空。" if active else "",
            sorted(active, key=lambda e: e.end - e.start, reverse=True),
        )
    channels = ["screen", "speech"] if r.channel in {"both", "either"} else [r.channel]
    candidates = [e for e in evidence if e.source in channels and relevant(e, r, duration)]
    seen = {c: [] for c in channels}
    wrong, ambiguous = [], []
    mixed = []
    values = {}
    lo, hi = bounds(r, duration)
    qualifiers = []
    if r.kind == "price":
        qualifiers = [(e, why) for e in candidates if (why := condition_reason(e.text))]
    price_conditions: dict[str, Evidence] = {}
    for e in candidates:
        low = e.score is not None and e.score < 0.72
        if e.source == "speech" and (e.start < lo - 0.12 or e.end > hi + 0.12):
            low = True
        if r.kind == "price":
            parsed = list(prices(e.text))
            if len({value for value, _ in parsed}) > 1:
                mixed.append(e)
                continue
            for value, secondary in parsed:
                values[e.key] = format(value, "f")
                nearby_condition = False
                for item, why in qualifiers:
                    if item.source != e.source:
                        continue
                    nearby = (
                        abs(item.start - e.start) < 0.035
                        if e.source == "screen"
                        else item.start <= e.end + 0.3 and item.end >= e.start - 0.3
                    )
                    if nearby:
                        price_conditions.setdefault(why, item)
                        nearby_condition = True
                        break
                if low or secondary or nearby_condition:
                    ambiguous.append(e)
                elif value == Decimal(r.target):
                    seen[e.source].append(e)
                else:
                    wrong.append(e)
        elif norm(r.target) in norm(e.text):
            if low:
                ambiguous.append(e)
            else:
                seen[e.source].append(e)
    evidence_hits = [e for group in seen.values() for e in sparse(group)]
    names = {"screen": "画面", "speech": "口播"}
    missing = [names[c] for c in channels if not seen[c]]
    unavailable = [names[c] for c in channels if not coverage.get(c, False)]
    detail = {"values": values, "missing": missing, "unavailable": unavailable}
    if wrong:
        amounts = "、".join(dict.fromkeys(names[e.source] + " " + values[e.key] + " 元" for e in wrong))[:140]
        return finding(
            r,
            "conflict",
            f"要求 {r.target} 元，检测到{amounts}。",
            "核对定价口径，修改对应口播或价格贴片并重新验收。",
            sparse(wrong) + evidence_hits,
            detail,
        )
    if r.kind == "avoid":
        if evidence_hits:
            return finding(
                r,
                "conflict",
                f"命中需避开的表述「{r.target}」。",
                "检查上下文，删除或替换该处表述。",
                evidence_hits,
                detail,
            )
        if unavailable or ambiguous:
            return finding(
                r,
                "uncertain",
                "通道不可用或存在低置信度线索，无法排除该表述。",
                "人工检查缺失通道或低置信度片段。",
                sparse(ambiguous),
                detail,
            )
        return finding(
            r, "clear", "已检索的证据中未见此词，不能排除采样间隔内出现。", "请抽查关键时段。", detail=detail
        )
    if mixed:
        return finding(
            r,
            "uncertain",
            "同一片段包含多个金额，不能可靠区分商品或计价条件。",
            "人工核对原价、优惠与成交价。",
            sparse(mixed) + evidence_hits,
            detail,
        )
    if price_conditions:
        detail["conditions"] = list(price_conditions)
        return finding(
            r,
            "uncertain",
            "、".join(price_conditions) + "，不能据此确定成交价。",
            "查看相邻的画面与口播，确认商品规格和适用人群。",
            sparse(ambiguous) + list(price_conditions.values()) + evidence_hits,
            detail,
        )
    if ambiguous and r.kind == "price" and any(Decimal(values[e.key]) != Decimal(r.target) for e in ambiguous):
        return finding(
            r,
            "uncertain",
            "发现其他金额，可能是原价、优惠或识别误差。",
            "人工确认金额对应的商品和价格类型。",
            sparse(ambiguous) + evidence_hits,
            detail,
        )
    if not missing or (r.channel == "either" and evidence_hits):
        return finding(
            r,
            "matched",
            "、".join(names[c] for c in channels if seen[c]) + "有对应证据。",
            items=evidence_hits,
            detail=detail,
        )
    if not ambiguous and r.kind == "require" and r.window != "all":
        # A nearby line is a navigation aid only and never satisfies a missing requirement.
        nearby = [e for e in candidates if e.source in channels and not seen[e.source]]
        anchors = sparse([e for e in nearby if e.source == "screen" and e.box and e.box[1] > 0.5], 2)
        if anchors:
            detail["context_only"] = [e.key for e in anchors]
            evidence_hits += anchors
    why = "、".join(missing) + "证据不足。"
    if unavailable:
        why += "、".join(unavailable) + "未启用或不可用。"
    if ambiguous:
        why += "存在低置信度或跨窗口的线索。"
    return finding(
        r,
        "uncertain",
        why,
        "核对原片和时间范围，确认后补录人工结论。",
        evidence_hits + sparse(ambiguous),
        detail,
    )


def compare(previous: dict | None, current: dict) -> dict:
    """Only compare equivalent rules. A renamed/changed obligation cannot silently become a fix."""
    old = {f["rule_id"]: f for f in (previous or {}).get("findings", [])}
    new = {f["rule_id"]: f for f in current.get("findings", [])}
    result = {"resolved": [], "regressed": [], "unchanged": [], "added": [], "removed": [], "changed": []}
    good = {"matched", "clear"}
    for key, now in new.items():
        if key not in old:
            category = "added"
        else:
            a, b = old[key]["status"], now["status"]
            if a == b:
                category = "unchanged"
            elif a not in good and b in good:
                category = "resolved"
            elif a in good and b not in good:
                category = "regressed"
            else:
                category = "changed"
        result[category].append(key)
    result["removed"] = [key for key in old if key not in new]
    return result
