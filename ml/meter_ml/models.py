"""The model, and its export to JSON that meter-core scores without Python.

Two shapes may ship, and meter-core scores both:
- "logistic": z = bias + sum(weight * feature), p = 1 / (1 + e^-z). The
  standard scaling is folded into the weights before export.
- "trees": gradient-boosted regression trees; z = bias + learning_rate * sum
  of the leaf each tree lands in, p = 1 / (1 + e^-z).
"""

from __future__ import annotations

import math

import numpy as np
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

from .features import FEATURES, LOSS_FACTOR, MIN_DAY, RECENT_DAYS, TREND_DAYS

SEED = 7


def fit_logistic(X: np.ndarray, y: np.ndarray) -> dict:
    scaler = StandardScaler().fit(X)
    scale = np.where(scaler.scale_ == 0, 1.0, scaler.scale_)
    lr = LogisticRegression(max_iter=2000).fit((X - scaler.mean_) / scale, y)
    w = lr.coef_[0] / scale
    b = float(lr.intercept_[0] - np.sum(lr.coef_[0] * scaler.mean_ / scale))
    return {"kind": "logistic", "bias": b, "weights": [float(v) for v in w]}


def fit_trees(X: np.ndarray, y: np.ndarray) -> dict:
    gb = GradientBoostingClassifier(n_estimators=120, max_depth=3, learning_rate=0.1, subsample=0.8, random_state=SEED).fit(X, y)
    prior = float(gb.init_.class_prior_[1])
    trees = []
    for est in gb.estimators_[:, 0]:
        t = est.tree_
        trees.append(
            {
                "feature": [int(f) for f in t.feature],
                "threshold": [float(v) for v in t.threshold],
                "left": [int(v) for v in t.children_left],
                "right": [int(v) for v in t.children_right],
                "value": [float(v) for v in t.value[:, 0, 0]],
            }
        )
    return {"kind": "trees", "bias": math.log(prior / (1 - prior)), "learning_rate": float(gb.learning_rate), "trees": trees}


def score(model: dict, x: list[float]) -> float:
    """The same arithmetic, in the same order, as meter-core's scoreForecast."""
    if model["kind"] == "logistic":
        z = model["bias"]
        for w, v in zip(model["weights"], x):
            z += w * v
    else:
        s = 0.0
        for t in model["trees"]:
            n = 0
            while t["left"][n] != -1:
                n = t["left"][n] if x[t["feature"][n]] <= t["threshold"][n] else t["right"][n]
            s += t["value"][n]
        z = model["bias"] + model["learning_rate"] * s
    return 1.0 / (1.0 + math.exp(-z))


def scores(model: dict, X: np.ndarray) -> np.ndarray:
    return np.array([score(model, list(map(float, x))) for x in X])


def envelope(model: dict, threshold: float, metrics: dict) -> dict:
    """The file meter-core reads: the model, the settings its features assume,
    and the threshold the evaluation chose."""
    return {
        "synthetic": True,
        "trained_on": "synthetic customers only (ml/meter_ml/synth.py)",
        "features": FEATURES,
        "settings": {"loss_factor": LOSS_FACTOR, "min_day": MIN_DAY, "recent_days": RECENT_DAYS, "trend_days": TREND_DAYS},
        "threshold": threshold,
        "model": model,
        "evaluation": metrics,
    }
