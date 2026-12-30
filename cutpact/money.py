"""Conservative CNY parsing for both contract drafting and media observations."""

from __future__ import annotations

import json
import re
import unicodedata
from decimal import Decimal, InvalidOperation
from pathlib import Path

DIGIT = {c: i for i, c in enumerate("零一二三四五六七八九")} | {"〇": 0, "两": 2}
UNIT = {"十": 10, "百": 100, "千": 1000}
D = "0-9零〇一二两三四五六七八九"
CN = "零〇一二两三四五六七八九十百千万"
GROUPS = re.compile(r"(?<![\d.])(?<!\d,)\d{1,3}(?:,\d{3})+(?!\d|,\d)")
# A malformed or split number cannot be repaired by matching a shorter suffix.
BROKEN = re.compile(r"\d\s+\d|\d,\d|\d[eE][+-]?\d|\d\.\d{3}|\d\.\d*\.|[−-]¥?\d|¥[−-]\d")
SIGN = re.compile(rf"(?:[¥￥]\s*[{D}]|[{CN}0-9]\s*(?:元(?!素|旦|宵|音|件)|块))")
PRICE = re.compile(
    rf"(?<![0-9.{CN}亿点])(?P<currency>¥|人民币|RMB)?"
    rf"(?P<amount>[0-9]{{1,7}}(?:\.[0-9]{{1,2}})?|[{CN}]{{1,14}}(?:点[零〇一二三四五六七八九]{{1,2}})?)"
    rf"(?![0-9{CN}亿点]|\.\d)(?P<unit>元(?![素旦宵音件])|块钱|块(?![装饼糕糖石地肉布蛋巧点手表面木鱼冰砖屏肥橡]))?",
    re.IGNORECASE,
)
FRACTION = re.compile(rf"([{D}])([角毛分])(?:([{D}])分)?")
SHORT = re.compile(rf"([{D}])(?=$|[!?。，,！了啊哦哈哟就能])")
# One reviewed, versioned policy for browser and studio. Patterns never come from users.
POLICY = [
    (re.compile(row["pattern"]), row["reason"])
    for row in json.loads(Path(__file__).with_name("price_policy.json").read_text("utf8"))
]


def numeric_text(source: str) -> tuple[str, bool]:
    raw = unicodedata.normalize("NFKC", source).replace("圆整", "元")
    split_digits = bool(re.search(r"\d\s+\d", raw))
    compact = re.sub(r"\s", "", raw)
    clean = GROUPS.sub(lambda m: m[0].replace(",", ""), compact)
    return clean, split_digits or bool(BROKEN.search(clean))


def condition_reason(text: str) -> str:
    compact = re.sub(r"\s", "", unicodedata.normalize("NFKC", text))
    return next((reason for pattern, reason in POLICY if pattern.search(compact)), "")


def conditional(text: str) -> bool:
    return bool(condition_reason(text))


def _digit(s: str) -> int:
    return int(s) if s.isascii() else DIGIT[s]


def _group(text: str) -> int:
    if len(text) == 1 and text in DIGIT:
        return DIGIT[text]
    n, last, total, zero = None, 10000, 0, False
    for i, char in enumerate(text):
        if char in DIGIT:
            if n is not None or zero and DIGIT[char] == 0:
                raise ValueError
            if DIGIT[char] == 0:
                if not total or last <= 10:
                    raise ValueError
                zero = True
            else:
                n = DIGIT[char]
        else:
            unit = UNIT[char]
            if unit >= last or n is None and not (i == 0 and unit == 10):
                raise ValueError
            total += (n or 1) * unit
            n, last, zero = None, unit, False
    if (zero and n is None) or (total and n is not None and last >= 100 and not zero):
        raise ValueError  # e.g. 一百二 could mean either 102 or 120.
    return total + (n or 0)


def chinese_amount(word: str) -> Decimal:
    whole, _, fraction = word.partition("点")
    high, wan, low = whole.partition("万")
    if not high or (wan and "万" in low):
        raise ValueError
    value = _group(high)
    if wan:
        value *= 10000
        if low:
            tail = low.removeprefix("零")
            if not tail or (not low.startswith("零") and not any(c in UNIT for c in low)):
                raise ValueError
            value += _group(tail)
    return Decimal(str(value) + ("." + "".join(str(DIGIT[c]) for c in fraction) if fraction else ""))


def prices(text: str):
    """Yield observed values with a flag for amounts that need human interpretation."""
    text, broken = numeric_text(text)
    if broken:
        return
    caution = conditional(text)
    for match in PRICE.finditer(text):
        unit = match["unit"]
        if not (unit or match["currency"]):
            continue
        after = text[match.end() :]
        if not unit and re.match(r"[万亿折号天个件百秒分时毫升罐盒包套瓶杯张倍克斤人岁次年期%]", after):
            continue
        raw = match["amount"]
        try:
            value = Decimal(raw) if raw.isascii() else chinese_amount(raw)
        except (ValueError, KeyError, InvalidOperation):
            continue
        uncertain = caution
        if unit:
            after = re.sub(rf"^[零〇0](?=[{D}]分)", "", after)
            tail = FRACTION.match(after)
            short = SHORT.match(after)
            if tail:
                extra = _digit(tail[1]) * (1 if tail[2] == "分" else 10)
                if tail[3]:
                    extra += _digit(tail[3])
                if "." in raw or "点" in raw or tail[2] == "分" and tail[3]:
                    uncertain = True
                else:
                    value += Decimal(extra) / 100
                uncertain |= bool(re.match(rf"[{D}角毛分厘]", after[tail.end() :]))
            elif short:
                value += Decimal(_digit(short[1])) / 10
                uncertain |= unit != "块" or "." in raw or "点" in raw
            elif re.match(rf"[{D}]+[角毛分厘]", after):
                uncertain = True
        yield value, uncertain


def exact_price(line: str) -> Decimal | None:
    hits = list(prices(line))
    if len(hits) != 1 or hits[0][1]:
        return None
    return hits[0][0]
