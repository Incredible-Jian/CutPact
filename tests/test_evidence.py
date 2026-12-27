import json
from decimal import Decimal
from types import SimpleNamespace

import numpy as np
import pytest
from pydantic import ValidationError

from cutpact import brief
from cutpact.agent import propose, uniform
from cutpact.media import Tick, audio_map, runs, speech_events
from cutpact.schema import Contract, Evidence, Rule
from cutpact.verdict import bounds, compare, decide, norm, prices
from cutpact.vision import transients

META = {"width": 720, "height": 1280, "duration": 12, "audio": True}
COVERED = {"screen": True, "speech": True}


def e(text, start=5, source="screen", score=0.99):
    return Evidence(
        text=text, start=start, end=start + 0.2, source=source, score=score, box=[0.1, 0.7, 0.6, 0.9]
    )


def price(target="39", channel="both"):
    return Rule(kind="price", target=target, channel=channel)


@pytest.mark.parametrize(
    "s,value",
    [
        ("到手价三十九元", "39"),
        ("三十九点九元", "39.9"),
        ("五千零八十元", "5080"),
        ("￥３９．９０", "39.9"),
        ("四万二千三百元", "42300"),
        ("只要两百块钱", "200"),
        ("价格 ¥ 9.90", "9.9"),
        ("零点一元", "0.1"),
        ("十元", "10"),
        ("一百零二元", "102"),
        ("现在售价３９元", "39"),
    ],
)
def test_money(s, value):
    assert list(prices(s)) == [(Decimal(value), False)]


@pytest.mark.parametrize(
    "s", ["满100元", "原价 59 元", "运费9元", "优惠券10元", "券后39元起", "立减三十元", "支付5元定金优惠"]
)
def test_secondary_currency(s):
    items = list(prices(s))
    assert items
    assert items[0][1]


@pytest.mark.parametrize(
    "s", ["2027 年", "#39号", "39 瓶", "净含量 330 ml", "2件套", "9:16", "价保30天", "12345678元"]
)
def test_nothing_monetary(s):
    assert not list(prices(s))


def test_cross_modal_mismatch_cites_both():
    a, b = e("到手价 59 元"), e("到手价三十九元", 4, "speech")
    f = decide(price(), META, [a, b], COVERED)
    assert f.status == "conflict"
    assert f.evidence == [a.key, b.key]
    assert f.detail["values"][a.key] == "59"


def test_secondary_does_not_assert_wrong_price():
    a, b = e("原价 59 元"), e("到手价三十九元", source="speech")
    f = decide(price(), META, [a, b], COVERED)
    assert f.status == "uncertain" and a.key in f.evidence


def test_combined_price_line_does_not_cite_wrong_amount():
    both = e("原价 59 元，到手价 39 元")
    f = decide(price(channel="screen"), META, [both], COVERED)
    assert f.status == "uncertain" and both.key in f.evidence
    assert not f.detail["values"]


def test_exactly_allowed_silence_is_not_over_threshold():
    r = Rule(kind="silence", channel="file", target="1")
    item = Evidence(source="file", text="", start=0.1, end=1.1, method="silence")
    assert decide(r, META, [item], {}).status == "clear"


def test_require_all_vs_any_and_missing_speech():
    observed = [e("￥39")]
    assert decide(price(), META, observed, {"screen": True}).status == "uncertain"
    assert decide(price(channel="either"), META, observed, {"screen": True}).status == "matched"
    assert decide(price(), META, observed + [e("三十九元", 4, "speech")], COVERED).status == "matched"


def test_low_confidence_does_not_trigger():
    assert decide(price(channel="screen"), META, [e("59元", score=0.32)], COVERED).status == "uncertain"
    banned = Rule(kind="avoid", target="限时加赠")
    assert decide(banned, META, [e("限时加赠", score=0.34)], COVERED).status == "uncertain"
    assert decide(banned, META, [], {}).status == "uncertain"
    assert decide(banned, META, [e("限时换新")], COVERED).status == "clear"


def test_time_windows_and_context_only():
    r = Rule(kind="require", target="购买", window="last", seconds=3)
    assert bounds(r, 12) == (9, 12)
    f = decide(r, META, [e("购买", 8.99), e("看看详情", 10)], COVERED)
    assert f.status == "uncertain" and f.detail["context_only"] == f.evidence
    assert decide(r, META, [e("购买", 9)], COVERED).status == "matched"
    assert decide(r, META, [e("购买", 12)], COVERED).status == "uncertain"


def test_speech_window_overlap_is_insufficient():
    r = Rule(kind="require", channel="speech", target="购买", window="first", seconds=3)
    trans = Evidence(source="speech", text="购买", start=1, end=4)
    assert decide(r, META, [trans], COVERED).status == "uncertain"


def test_file_checks():
    for k, t, ok in (
        ("duration", "12", True),
        ("duration", "10", False),
        ("ratio", "9:16", True),
        ("ratio", "1:1", False),
    ):
        r = Rule(kind=k, target=t, channel="file")
        assert (decide(r, META, [], {}).status == "matched") == ok
    silence = Rule(kind="silence", channel="file", target="1")
    assert decide(silence, {**META, "audio": False}, [], {}).status == "uncertain"
    assert (
        decide(
            silence, META, [Evidence(source="file", text="", start=0.1, end=1.3, method="silence")], {}
        ).status
        == "conflict"
    )
    assert decide(Rule(kind="manual", channel="human", target="轻松的氛围"), META, [], {}).status == "manual"


def test_rule_keys_do_not_depend_on_paraphrase():
    a = price("39.00")
    b = price("39")
    assert a.identity == b.identity
    assert a.identity == b.model_copy(update={"quote": "画面与口播对齐", "severity": "note"}).identity
    assert price("49").identity != b.identity
    with pytest.raises(ValidationError):
        Contract(name="dup", rules=[a, b])


@pytest.mark.parametrize(
    "obj",
    [
        {"kind": "ratio", "target": "0:16", "channel": "file"},
        {"kind": "price", "target": "free"},
        {"kind": "duration", "target": "0", "channel": "file"},
        {"kind": "price", "target": "9.555"},
        {"kind": "manual", "target": "Check"},
        {"kind": "require", "target": "///"},
        {"kind": "require", "target": "今天", "window": "first"},
        {"kind": "avoid", "target": "99", "channel": "file"},
        {"kind": "duration", "channel": "file", "target": "180.1"},
    ],
)
def test_invalid_inputs(obj):
    with pytest.raises(ValidationError):
        Rule(**obj)


def test_structured_brief_and_manual_fallback(cfg):
    sample = "视频比例9:16。前 3 秒画面出现「青柚」。到手价39元，口播和画面一致。气氛够轻松。"
    out = brief.compile_brief(sample, cfg)
    assert [r["kind"] for r in out["rules"]] == ["ratio", "require", "price", "manual"]
    assert out["rules"][1]["window"] == "first"
    assert out["rules"][2]["channel"] == "both"
    assert all(row["quote"] in sample for row in out["rules"])
    assert norm("  青。柚  Ａ") == "青柚a"
    with pytest.raises(ValueError):
        brief.compile_brief("a" * 401, cfg)


def test_grounding_filters_invented_model_values(monkeypatch, cfg):
    response = {
        "rules": [
            {"kind": "price", "channel": "both", "target": "59", "quote": "定价 39 元"},
            {"kind": "require", "channel": "speech", "target": "橙汁", "quote": "不存在的橙汁"},
            {"kind": "require", "channel": "screen", "target": "新品", "quote": "标上新品"},
            {
                "kind": "require",
                "channel": "screen",
                "target": "新品",
                "quote": "标上新品",
                "seconds": 3,
                "window": "last",
            },
            {"kind": "shell", "target": "yes", "quote": "yes"},
        ]
    }

    class Fake:
        def __init__(self, **kw):
            assert not kw["trust_env"] and not kw["follow_redirects"]

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def post(self, *a, **kw):
            return self

        def raise_for_status(self):
            pass

        def json(self):
            return {"choices": [{"message": {"content": json.dumps(response)}}]}

    monkeypatch.setattr(brief.httpx, "Client", Fake)
    rules = brief.model_rules("定价 39 元。标上新品", cfg)
    assert [r.target for r in rules] == ["新品"]


def test_malformed_model_response_falls_back(monkeypatch, cfg):
    from dataclasses import replace

    def fail(*args):
        raise ValueError

    monkeypatch.setattr(brief, "model_rules", fail)
    result = brief.compile_brief(
        "最高时长 10 秒。镜头色调再生动点", replace(cfg, llm_base="http://localhost/v1"), True
    )
    assert result["mode"] == "fallback" and result["rules"][0]["kind"] == "duration"
    assert result["warnings"]


def test_compare_only_identical_requirements():
    def fs(seq):
        return {"findings": [{"rule_id": key, "status": state} for key, state in seq]}

    a = fs([("a", "clear"), ("b", "uncertain"), ("c", "conflict"), ("d", "manual"), ("e", "conflict")])
    b = fs([("a", "uncertain"), ("b", "matched"), ("c", "manual"), ("d", "manual"), ("f", "matched")])
    assert compare(a, b) == {
        "regressed": ["a"],
        "resolved": ["b"],
        "changed": ["c"],
        "unchanged": ["d"],
        "removed": ["e"],
        "added": ["f"],
    }


def test_segment_ends_and_wave():
    assert runs([1, 1, 0, 1], 2) == [(0.0, 1.0), (1.5, 2.0)]
    quiet, spans, wave = audio_map(np.r_[np.zeros(16000), np.ones(16000) * 0.6, np.zeros(8000)])
    assert quiet == [(0.0, 1.0), (2.0, 2.5)] and len(spans) == 1 and max(wave) == 1
    assert audio_map(np.array([])) == ([], [], [])


def test_asr_alignment_fallback_and_numeric_continuity():
    text = "三十九元"
    result = SimpleNamespace(text=text, tokens=list(text), timestamps=[0, 0.2, 0.7, 0.9])
    assert len(speech_events(result, 3, 5)) == 1
    result.tokens = ["not-aligned"]
    assert speech_events(result, 3, 5)[0].start == 3


def test_opposed_edge_burst_has_temporal_support():
    maps = [np.zeros((24, 28), np.uint8) for _ in range(30)]
    maps[14][3:7, 4:8] = 200
    s = transients(maps)
    assert np.argmax(s) == 14 and s[14] > 0
    assert not transients([maps[14]] * 20).any()


def test_frame_plan_unique_and_bounded():
    ticks = [Tick(i / 24, 1, False, 90 if i == 29 else 0) for i in range(192)]
    spec = Contract(name="a", rules=[price()])
    plan = propose(ticks, spec, {"duration": 8}, [], [], [], 8)
    assert len(set(x for x, _ in plan)) == 8
    assert plan[0][0] == 29 / 24
    assert len(set(uniform(ticks, 8))) == 8
