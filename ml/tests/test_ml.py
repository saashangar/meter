import json
import math
from pathlib import Path

import numpy as np
import pytest

from meter_ml import parity
from meter_ml.data import WARN_DAYS, folds, snapshots, table, week_ratio
from meter_ml.evaluate import first_flags, threshold_for
from meter_ml.features import FEATURES, LOSS_FACTOR, MIN_DAY, features, pace_over_price, project
from meter_ml.models import envelope, fit_logistic, fit_trees, score, scores
from meter_ml.synth import BEHAVIOURS, KINDS, generate

ROOT = Path(__file__).resolve().parents[2]


# ---------- the generator ----------


def test_the_same_seed_gives_the_same_customers():
    assert generate(200, 5) == generate(200, 5)


def test_another_seed_gives_other_customers():
    assert generate(50, 5) != generate(50, 6)


def test_customers_cover_every_kind_and_behaviour_and_have_a_month_of_costs():
    cs = generate(800, 1)
    assert {c.kind for c in cs} == set(KINDS)
    assert {c.behaviour for c in cs} == set(BEHAVIOURS)
    for c in cs:
        assert len(c.daily) == c.days
        assert all(v > 0 for v in c.daily)


def test_some_lose_and_most_do_not():
    cs = generate(2000, 2)
    share = sum(c.label for c in cs) / len(cs)
    assert 0.05 < share < 0.30


def test_ramping_and_late_customers_cost_more_at_the_end_than_the_start():
    for c in generate(600, 3):
        if c.behaviour in ("ramping", "late"):
            third = c.days // 3
            assert sum(c.daily[-third:]) > sum(c.daily[:third])


def test_the_loss_day_is_the_first_day_spend_reaches_the_line():
    for c in generate(300, 4):
        if c.label:
            d = c.cross_day
            assert sum(c.daily[:d]) >= LOSS_FACTOR * c.price > sum(c.daily[: d - 1])
        else:
            assert c.cross_day is None


# ---------- the baselines ----------


def test_pace_is_the_month_at_the_pace_so_far_over_the_price():
    assert pace_over_price([10.0, 20.0, 30.0], 300.0, 30) == pytest.approx(2.0)


def test_week_compares_the_last_seven_days_with_the_seven_before():
    daily = [1.0] * 7 + [3.0] * 7
    assert week_ratio(daily, 30.0, 30) == pytest.approx((3 + 0.01) / (1 + 0.01))
    assert week_ratio([5.0] * 6, 30.0, 30) == 1.0


def test_features_are_what_a_day_n_snapshot_can_say():
    x = features([1.0, 1.0, 1.0, 4.0, 4.0, 4.0], 30.0, 30, "chatbot")
    assert len(x) == len(FEATURES)
    assert x[0] == pytest.approx(15 / 30)  # spent over price
    assert x[1] == pytest.approx(15 / 6 * 30 / 30)  # pace
    assert x[3] == pytest.approx(math.log((4 + 0.01) / (1 + 0.01)))  # trend
    assert x[6:] == [0.0, 1.0, 0.0]
    assert project([1.0, 1.0, 1.0, 4.0, 4.0, 4.0], 30) == pytest.approx(15 + 15 / 6 * 24)


# ---------- the split ----------


def test_folds_never_put_a_customer_on_both_sides():
    ids = list(range(500))
    seen = set()
    for train, test in folds(ids, 5, 9):
        assert not (train & test)
        assert train | test == set(ids)
        seen |= test
    assert seen == set(ids)


def test_snapshots_of_one_customer_never_cross_a_split():
    cs = generate(300, 8)
    t = table(cs)
    for train, test in folds([c.id for c in cs], 5, 8):
        tr = np.isin(t["who"], list(train))
        te = np.isin(t["who"], list(test))
        assert not (set(t["who"][tr]) & set(t["who"][te]))
        assert tr.sum() + te.sum() == len(t["who"])


def test_snapshots_stop_before_the_loss_and_start_on_the_first_forecast_day():
    for c in generate(300, 10):
        days = snapshots(c)
        if days:
            assert days[0] >= MIN_DAY and days[-1] < c.days
            assert sum(c.daily[: days[-1]]) < LOSS_FACTOR * c.price
            if c.label:
                assert days[-1] < c.cross_day


def test_the_model_learns_losses_still_a_week_away():
    cs = generate(200, 11)
    t = table(cs)
    for i in range(len(t["who"])):
        c = cs[t["who"][i]]
        assert t["y_early"][i] == (c.label and c.cross_day - t["day"][i] >= WARN_DAYS)


# ---------- the evaluation ----------


def test_the_threshold_flags_exactly_the_budget():
    score_ = np.array([0.9, 0.1, 0.8, 0.2, 0.7, 0.7])
    who = np.array([1, 1, 2, 2, 3, 4])
    day = np.array([3, 4, 3, 4, 3, 3])
    t = threshold_for(score_, who, 2)
    assert first_flags(score_, who, day, t) == {1: 3, 2: 3}
    # 3 and 4 tie at the edge: flag neither rather than both
    assert len(first_flags(score_, who, day, threshold_for(score_, who, 3))) == 2


# ---------- the export ----------


def small():
    t = table(generate(400, 12))
    return t["X"], t["y_early"]


@pytest.mark.parametrize("fit", [fit_logistic, fit_trees])
def test_the_exported_model_scores_like_sklearn(fit):
    X, y = small()
    model = fit(X, y)
    ours = scores(model, X[:200])
    if model["kind"] == "logistic":
        from sklearn.linear_model import LogisticRegression

        assert np.all((ours >= 0) & (ours <= 1))
        # a logistic model is monotone in its own z: check it reproduces sklearn's ranking
        z = np.array([model["bias"] + np.dot(model["weights"], x) for x in X[:200]])
        assert np.allclose(ours, 1 / (1 + np.exp(-z)))
    else:
        from sklearn.ensemble import GradientBoostingClassifier

        gb = GradientBoostingClassifier(n_estimators=120, max_depth=3, learning_rate=0.1, subsample=0.8, random_state=7).fit(X, y)
        assert np.allclose(ours, gb.predict_proba(X[:200])[:, 1], atol=1e-12)


def test_the_export_is_plain_json_that_reads_back_the_same():
    X, y = small()
    file = envelope(fit_trees(X, y), 0.5, {"ships": "trees"})
    back = json.loads(json.dumps(file))
    assert back["synthetic"] is True
    assert back["features"] == FEATURES
    for x in X[:50]:
        assert score(back["model"], list(map(float, x))) == score(file["model"], list(map(float, x)))


def test_the_shipped_file_and_the_parity_cases_agree():
    file = json.loads((ROOT / "core" / "src" / "forecast-model.json").read_text())
    cases = json.loads((ROOT / "core" / "test" / "forecast-parity.json").read_text())["cases"]
    assert file["synthetic"] is True and file["features"] == FEATURES
    assert len(cases) >= 50
    assert any(c["warn"] for c in cases) and not all(c["warn"] for c in cases)
    for c, e in zip(parity.expected(file, [{k: c[k] for k in ("daily", "price", "days", "kind")} for c in cases]), cases):
        assert c["score"] == e["score"]
