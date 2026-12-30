"""One fixed price corpus for browser, studio, contract and observation paths."""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest

from cutpact import brief
from cutpact.money import POLICY, condition_reason, exact_price, prices
from cutpact.schema import Evidence, Rule
from cutpact.verdict import decide

DATA = Path(__file__).resolve().parents[1] / "research"
CASES = [
    row
    for name in ("price_cases", "price_followup")
    for row in json.loads((DATA / f"{name}.json").read_text("utf8"))
]
META = {"width": 720, "height": 1280, "duration": 12, "audio": True}
RUNTIME = SimpleNamespace(llm_base=None)
COVERED = {"screen": True, "speech": True}


def media(text, start=2.0, channel="screen"):
    return Evidence(text=text, score=0.99, source=channel, start=start, end=start + 0.2)


def check(source, target="39", channel="screen"):
    return decide(Rule(kind="price", target=target, channel=channel), META, source, COVERED)


@pytest.mark.parametrize("case", CASES, ids=[f"{row['kind']}-{i:03}" for i, row in enumerate(CASES)])
def test_price_contract_and_observation(case):
    line = case["text"]
    report = brief.compile_brief(line, RUNTIME)
    offers = [Decimal(r["target"]) for r in report["rules"] if r["kind"] == "price"]
    primary = [v for v, uncertain in prices(line) if not uncertain]
    expected = [Decimal(case["cents"]) / 100] if case["kind"] == "direct" else []
    assert offers == primary == expected, line
    if expected:
        assert check([media(line)], format(expected[0], "f")).status == "matched", line
    else:
        assert check([media(line)]).status == "uncertain", line


def test_classes_and_decimal_bounds_round_trip():
    assert len(CASES) == len({c["text"] for c in CASES}) == 156
    assert len(POLICY) == len({why for _, why in POLICY})
    for cents in (1, 5, 9, 10, 99, 105, 333, 99999, 100000, 760199, 6000898, 99999999):
        major, minor = divmod(cents, 100)
        expected = Decimal(cents) / 100
        for s in (f"{major:,}.{minor:02d}", f"{major}.{minor:02d}"):
            assert exact_price(f"实付￥{s}") == expected
            assert exact_price(f"实付 {s} 元") == expected
            assert exact_price(f"首购实付 {s} 元") is None


def test_split_qualifiers_are_channel_and_time_scoped():
    offer = media("29 元")
    marker = media("仅限会员", 2.01)
    result = check([offer, marker])
    assert result.status == "uncertain"
    assert {marker.key, offer.key}.issubset(result.evidence)
    assert condition_reason(marker.text) in result.reason
    assert check([offer, media("会员价", 3.2)]).status == "conflict"
    assert check([offer, media("会员价", 2, "speech")]).status == "conflict"
    spoken = [media("限首单", 1.6, "speech"), media("二十九元", 2, "speech")]
    assert check(spoken, channel="speech").status == "uncertain"
    assert check([media("39 元"), marker]).status == "uncertain"


def test_alternative_prices_and_time_of_day_do_not_create_impossible_contracts():
    result = brief.compile_brief("小瓶售价 39 元。大瓶售价 59 元。活动 12:30 开始。画幅 9:16。", RUNTIME)
    assert [r["kind"] for r in result["rules"]] == ["manual", "manual", "manual", "ratio"]
    assert result["rules"][-1]["target"] == "9:16"
    assert any("不同成交价" in w for w in result["warnings"])
    assert [r["kind"] for r in brief.compile_brief("实付 39 元。成交价 39.00 元。", RUNTIME)["rules"]] == [
        "price"
    ]


def test_unclear_amounts_stay_out_of_the_model_request(monkeypatch):
    calls = []

    def propose(line, _cfg):
        calls.append(line)
        return []

    monkeypatch.setattr(brief, "model_rules", propose)
    cfg = SimpleNamespace(llm_base="unused")
    result = brief.compile_brief("会员价 29 元。实付￥1,29.90。口播提一下青柚。", cfg, True)
    assert calls == ["口播提一下青柚"]
    assert result["model_lines"] == 1
    assert all(r["kind"] == "manual" for r in result["rules"])
    assert any("资格限制" in w for w in result["warnings"])
    assert any("格式不清" in w for w in result["warnings"])


def test_model_cannot_select_a_visible_fragment_or_conditional_sum(monkeypatch):
    rows = [
        ("限首单 39 元", "39"),
        ("实付 ￥1,299.90", "1"),
        ("实付 1,299 元", "299"),
        ("九折后价 29 元", "29"),
        ("成交价 39.90 元", "39.9"),
    ]
    response = {
        "rules": [
            {"line": n, "kind": "price", "target": target, "channel": "both"}
            for n, (_, target) in enumerate(rows, 1)
        ]
    }

    def post(*args, **kwargs):
        return SimpleNamespace(
            raise_for_status=lambda: None,
            json=lambda: {"choices": [{"message": {"content": json.dumps(response)}}]},
        )

    monkeypatch.setattr(brief.httpx.Client, "post", post)
    cfg = SimpleNamespace(llm_base="http://127.0.0.1", llm_key="", llm_model="test")
    approved = brief.model_rules("\n".join(text for text, _ in rows), cfg)
    assert [r.target for r in approved] == ["39.9"]
