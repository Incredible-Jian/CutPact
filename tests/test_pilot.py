from pathlib import Path

import pytest

from scripts.pilot_metrics import cluster_interval, evaluate

SAMPLE = Path(__file__).resolve().parents[1] / "examples/pilot-fictional.csv"


def test_not_just_recall():
    out = evaluate(SAMPLE)
    assert out["new_misses_with_assistance"] == out["new_detections_with_assistance"] == 1
    assert out["manual"]["event_recall"] == out["assisted"]["event_recall"] == 0.6667
    assert out["assisted"]["false_positives"] == 1
    assert "scenario_only" not in out
    assert out["active_saved_mean_cluster_bootstrap_95_s"] is None
    assert evaluate(SAMPLE, 90, 0.5)["scenario_only"]["labor_value_minus_variable_cost_per_clip_cny"] == -0.19
    assert cluster_interval([[5], [5], [5, 5], [5], [5]]) == [5, 5]


@pytest.mark.parametrize(
    "old,new",
    [
        ("assisted,r2,56", "assisted,r1,56"),
        ("manual,r1,93", "manual,r1,nan"),
        ("e1|e2,e1\n", "e1,e1\n"),
        ("A,02,manual", "A,02,assisted"),
        ("A,01,manual", "app@example.com,01,manual"),
        ("B,01,assisted", "C,01,assisted"),
        ("e1|e2,e1\n", "e1|e1,e1\n"),
    ],
)
def test_validate_blind_pairs(tmp_path, old, new):
    form = tmp_path / "study.csv"
    form.write_text(SAMPLE.read_text().replace(old, new))
    with pytest.raises(ValueError):
        evaluate(form)


def test_undefined_metrics_and_costs(tmp_path):
    form = tmp_path / "study.csv"
    form.write_text("\n".join(SAMPLE.read_text().splitlines()[i] for i in [0, 3, 4]))
    assert evaluate(form)["manual"]["event_recall"] is None
    assert evaluate(form)["manual"]["event_precision"] is None
    with pytest.raises(ValueError):
        evaluate(form, 90)
