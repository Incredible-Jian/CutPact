import copy
import json

import pytest

from research.voice_score import DEFAULT, money_in_order, score


def test_price_boundaries_and_order():
    assert not money_in_order("只卖三十九元", ["九元"])
    assert not money_in_order("十九点九元", ["九元"])
    assert not money_in_order("满一百减十元", ["一百元", "十元"])
    assert not money_in_order("二十元一百元", ["一百元", "二十元"])
    assert money_in_order("原价九十九元现价九块九", ["九十九元", "九块九"])
    assert not money_in_order("九十九元", ["九十九元", "九十九元"])


def test_recorded_pairs_keep_the_fixed_test_cases():
    data = json.loads(DEFAULT.read_text("utf8"))
    report = score(data)
    for task, n, exact in (("money", 48, 41), ("negation", 12, 10), ("control", 6, 6), ("sentence", 54, 27)):
        assert report[task]["n"] == n
        assert report[task]["q8"] == report[task]["fp"] == exact
        assert not report[task]["lost"] and not report[task]["gained"]
    changed = copy.deepcopy(data)
    changed["samples"][0]["targets"] = []
    with pytest.raises(ValueError):
        score(changed)
    changed = copy.deepcopy(data)
    changed["samples"][0]["sha256"] = data["samples"][1]["sha256"]
    with pytest.raises(ValueError):
        score(changed)
    data["samples"][0]["q8"]["text"] = "九元"
    assert score(data)["money"]["lost"] == ["3-00"]
