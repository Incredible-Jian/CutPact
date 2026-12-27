"""Portable evidence package, independent rebuild check and edit markers."""

import csv
import hashlib
import html
import io
import zipfile
from pathlib import Path

from .db import dump

STATUS = {
    "matched": "找到证据",
    "conflict": "冲突",
    "uncertain": "证据不足",
    "clear": "抽样未见",
    "manual": "人工判断",
}
DECISIONS = {"waived": "已豁免", "confirmed": "已确认", "fix": "要求修改", "reset": "待复核"}
CLOSE = {"open": "待复核", "approved": "已批准", "returned": "已退回"}


def stamp(t):
    ms = round(float(t) * 1000)
    return f"{ms // 60000:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"


def protect_csv(value):
    s = str(value)
    return "'" + s if s.lstrip().startswith(("=", "+", "-", "@", "\t", "\r")) else s


def marker_csv(report, decisions, extras=()):
    stream = io.StringIO(newline="")
    table = csv.writer(stream)
    table.writerow(["开始", "结束", "条款", "检测", "证据来源", "识别内容", "操作建议", "复核意见"])
    for f in report["findings"]:
        rule = report["rules"][f["rule_id"]]
        decision = decisions.get(f["rule_id"], {})
        for key in f["evidence"] or [None]:
            ev = report["evidence"].get(key, {})
            table.writerow(
                [
                    protect_csv(s)
                    for s in (
                        stamp(ev["start"]) if ev else "",
                        stamp(ev["end"]) if ev else "",
                        rule["label"],
                        STATUS[f["status"]],
                        ev.get("source", ""),
                        ev.get("text", ""),
                        f["action"],
                        decision.get("note", ""),
                    )
                ]
            )
    for x in extras:
        rid = x["rule_id"]
        table.writerow(
            [
                protect_csv(value)
                for value in (
                    stamp(x["time"]),
                    stamp(x["time"] + 1 / 24),
                    report["rules"][rid]["label"],
                    "人工指定补查" + ("" if x["in_window"] else " · 窗口外，仅供定位"),
                    "画面 F" + str(x["frame"]),
                    " / ".join(line["text"] for line in x["lines"]),
                    x["note"],
                    decisions.get(rid, {}).get("note", ""),
                )
            ]
        )
    return stream.getvalue().encode("utf-8-sig")


def subtitle_text(s):
    """Keep each marker a single SRT line, even for a pasted multiline review note."""
    return " ".join(str(s).replace("-->", "→").split()).replace("<", "〈").replace(">", "〉")[:170]


def srt_time(ms):
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def edit_track(report, decisions, extras=()):
    """Sidecar review track. Cues never extend past the proxy or overlap each other."""
    duration = round(report["meta"]["duration"] * 1000)
    markers = []
    rechecked = {x["rule_id"] for x in extras}
    for f in report["findings"]:
        d = decisions.get(f["rule_id"], {})
        if d.get("resolution") in {"confirmed", "waived"}:
            continue
        if f["status"] not in {"uncertain", "manual", "conflict"}:
            # A correction to a previously clear rule belongs at the reviewer's chosen frame.
            if d.get("resolution") != "fix" or f["rule_id"] in rechecked:
                continue
        r = report["rules"][f["rule_id"]]
        ev = next((report["evidence"][k] for k in f["evidence"] if k in report["evidence"]), None)
        default = max(0, duration - round(r.get("seconds", 0) * 1000)) if r.get("window") == "last" else 0
        start = round(ev["start"] * 1000) if ev else default
        start = max(0, min(start, duration - 1))
        word = DECISIONS["fix"] if d.get("resolution") == "fix" else STATUS[f["status"]]
        line = f"[审片 · {word}] {r['label']} ｜ {d.get('note') or f['reason']}"
        markers.append((start, subtitle_text(line)))
    for x in extras:
        d = decisions.get(x["rule_id"], {})
        if d.get("resolution") in {"confirmed", "waived"}:
            continue
        pos = max(0, min(round(x["time"] * 1000), duration - 1))
        rule_label = report["rules"][x["rule_id"]]["label"]
        word = "补查 · 窗口外" if not x["in_window"] else "补查"
        note = x["note"]
        if d.get("resolution") == "fix":
            word += " · 要求修改"
            note = d.get("note") or note
        markers.append((pos, subtitle_text(f"[{word} F{x['frame']}] {rule_label} ｜ {note}")))
    if not markers:
        markers = [(0, "[审片] 暂无待处理修改标记，仍需核对最终审阅状态。")]
    groups = {}
    for start, label in sorted(markers):
        groups.setdefault(start, []).append(label)
    starts = list(groups)
    cues = []
    for i, start in enumerate(starts):
        stop = min(start + 2500, duration, starts[i + 1] if i + 1 < len(starts) else duration)
        cues.append(f"{i + 1}\n{srt_time(start)} --> {srt_time(stop)}\n" + "\n".join(groups[start]))
    return ("\n\n".join(cues) + "\n").encode("utf-8-sig")


def html_report(name, cut, report, decisions, extras=()):
    """A self-contained printable index with relative evidence links. No scripts or remote imports."""

    def esc(s):
        return html.escape(str(s))

    blocks = []
    c = report["coverage"]
    meta = report["meta"]
    n_flags = sum(f["status"] in {"conflict", "uncertain", "manual"} for f in report["findings"])
    for idx, f in enumerate(report["findings"], 1):
        rule = report["rules"][f["rule_id"]]
        d = decisions.get(f["rule_id"])
        lines = []
        for key in f["evidence"]:
            ev = report["evidence"][key]
            frame = ev.get("frame")
            href = "frames/" + esc(frame) if frame else ""
            picture = f'<a href="{href}"><img src="{href}" alt="查看证据帧"></a>' if frame else ""
            context = " · 仅供定位" if key in f.get("detail", {}).get("context_only", []) else ""
            lines.append(
                f"<li>{picture}<div><time>{stamp(ev['start'])}</time> · {esc(ev['method'])}{context}"
                f"<p>{esc(ev['text'])}</p></div></li>"
            )
        for x in extras:
            if x["rule_id"] != f["rule_id"]:
                continue
            href = "supplements/" + esc(x["id"]) + ".jpg"
            lines_read = " / ".join(esc(s["text"]) for s in x["lines"]) or "本帧未读到文字"
            context = " · 窗口外，仅供定位" if not x["in_window"] else ""
            previous = x.get("superseded")
            history = (
                f"<p>补查前的决定已重开 · {esc(previous['actor'])} · {esc(previous['note'])}</p>"
                if previous
                else ""
            )
            lines.append(
                f'<li><a href="{href}"><img src="{href}" alt="补查截图"></a><div><time>{stamp(x["time"])}</time>'
                f" · F{x['frame']} · 人工指定补查{context}<p>{esc(x['actor'])} · {esc(x['note'])}</p>"
                f"<p>OCR · {lines_read}</p>{history}</div></li>"
            )
        notes = (
            '<p class="human">尚未复核</p>'
            if not d
            else f'<p class="human">{esc(d["actor"])} · {DECISIONS[d["resolution"]]}　{esc(d["note"])}</p>'
        )
        label = STATUS[f["status"]]
        mode = "bad" if f["status"] in {"uncertain", "conflict", "manual"} else "ok"
        blocks.append(
            f'<section><b class="{mode}">{label}</b><h3>{idx:02} / {esc(rule["label"])}</h3>'
            f"<small>来源　{esc(rule.get('quote') or '手动添加')} · {'必核' if rule.get('severity') == 'blocking' else '提醒'}</small>"
            f"<p>{esc(f['reason'])} {esc(f['action'])}</p><ul>{''.join(lines)}</ul>{notes}</section>"
        )
    title = esc(name)
    who = esc(cut.get("reviewer") or "待审阅")
    head = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>帧契 · {title}</title>"""
    style = """<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6f0;color:#142e24;font:15px/1.7 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{max-width:880px;margin:auto;background:#fff;padding:38px}header{background:#113d32;border-radius:18px;padding:30px;color:white}
header small{color:#d2f58b;letter-spacing:.5px}h1{margin:16px 0 6px;font-size:29px;line-height:1.26}
header p{color:#d9e8d9}.meta{margin:16px 0;padding:14px;background:#edf4eb;border-radius:11px}
section{border-top:1px solid #d8e3da;padding:21px 0;break-inside:avoid}b{float:right;color:#256249;background:#e7f3e5;padding:3px 12px;border-radius:8px}
.bad{color:#a93723;background:#fff0e6}h3,p{margin:5px 0}small,time,footer{font-size:13px;color:#5d7368}
a{color:#075f4d}ul{display:flex;padding:0;gap:10px;list-style:none;flex-wrap:wrap}li{min-width:180px;flex:1;display:flex;gap:10px;align-items:center;padding:9px;border:1px solid #dce7df;border-radius:10px}
img{max-width:62px;max-height:95px;display:block;border-radius:4px}.human{border-left:3px solid #9cc996;padding-left:11px;font-weight:600}
footer{font:12px/1.8 monospace;border-top:1px solid #dde3dc;padding-top:16px}
@media print{main{padding:0}header{background:white;color:#14372a;padding:0}header p,header small{color:#405347}a{text-decoration:none}}
@media(max-width:570px){main{padding:16px}h1{font-size:21px}header{padding:18px}h3{font-size:15px}}
</style></head>"""
    return (
        head
        + style
        + f"""<body><main><header><small>帧契　CUTPACT　/　交付审阅记录　·　V{cut["n"]}</small>
<h1>{title}</h1><p>{esc(cut["filename"])}　·　{meta["width"]} × {meta["height"]}　·　{meta["duration"]} 秒</p>
<p>{CLOSE[cut["status"]]}　·　{who}　{esc(cut.get("review_note", ""))}</p></header>
<div class="meta">共 {len(report["findings"])} 条要求　·　初检需关注 {n_flags} 项　·　已填复核 {len(decisions)} 项
<p>初检抽样 {len(c["used"])} 帧，人工指定补查 {len(extras)} 次。初检最大取证间隔 {c["largest_gap"]} 秒。识别结果需要人工复核，点击小图可查看证据帧。</p>
<p>{esc("　".join(report["warnings"]))}</p></div>
{"".join(blocks)}<footer>源文件 SHA-256　{esc(cut["sha256"])}<br>证据指纹　{esc(report["evidence_digest"])}</footer></main></body></html>"""
    )


def bundle(name, cut, report, decisions, folder: Path, extras=(), images=None):
    archive = io.BytesIO()
    manifest = {}
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=2) as z:

        def put(path, data):
            if isinstance(data, str):
                data = data.encode()
            manifest[path] = hashlib.sha256(data).hexdigest()
            z.writestr(path, data)

        put("index.html", html_report(name, cut, report, decisions, extras))
        put(
            "review.json",
            dump(
                {
                    "project": name,
                    "version": cut,
                    "report": report,
                    "decisions": decisions,
                    "supplements": extras,
                }
            ),
        )
        put("markers.csv", marker_csv(report, decisions, extras))
        put("review-markers.srt", edit_track(report, decisions, extras))
        for x in extras:
            put("supplements/" + x["id"] + ".jpg", images[x["id"]])
        frames = {
            report["evidence"][k]["frame"]
            for f in report["findings"]
            for k in f["evidence"]
            if report["evidence"][k].get("frame")
        }
        for name in sorted(frames):
            assert Path(name).name == name
            put("frames/" + name, (folder / name).read_bytes())
        z.writestr("SHA256SUMS", "".join(f"{h}  {n}\n" for n, h in manifest.items()))
    return archive.getvalue()
