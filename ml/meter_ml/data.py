"""From synthetic customers to day-N snapshots, and the split by customer."""

from __future__ import annotations

import numpy as np

from .features import LOSS_FACTOR, MIN_DAY, features, pace_over_price
from .synth import Customer


def snapshots(c: Customer) -> list[int]:
    """The days a forecast is made for c: from MIN_DAY, while the month still has
    days left and the loss has not happened yet. Once spend to date passes the
    line, Meter already shows the loss; a forecast would add nothing."""
    out = []
    spent = 0.0
    for day in range(1, c.days):
        spent += c.daily[day - 1]
        if spent >= LOSS_FACTOR * c.price:
            break
        if day >= MIN_DAY:
            out.append(day)
    return out


WARN_DAYS = 7  # a warning is worth something when it comes at least this many days before the loss


def week_ratio(daily: list[float], price: float, days: int) -> float:
    """The second baseline's number: the last 7 days' cost against the 7 before."""
    n = len(daily)
    last = daily[max(0, n - 7) :]
    before = daily[max(0, n - 14) : max(0, n - 7)]
    floor = 0.01 * price / days
    if not before:
        return 1.0
    return (sum(last) / len(last) + floor) / (sum(before) / len(before) + floor)


def table(customers: list[Customer]) -> dict[str, np.ndarray]:
    """One row per snapshot:
    X the features, y whether the month ends in a loss, y_early whether it does
    and the loss is still at least WARN_DAYS away (what the model learns), who,
    day, and the two baselines' numbers."""
    X, y, early, who, day, pace, week = [], [], [], [], [], [], []
    for c in customers:
        for d in snapshots(c):
            daily = list(c.daily[:d])
            X.append(features(daily, c.price, c.days, c.kind))
            y.append(c.label)
            early.append(c.label and c.cross_day - d >= WARN_DAYS)
            who.append(c.id)
            day.append(d)
            pace.append(pace_over_price(daily, c.price, c.days))
            week.append(week_ratio(daily, c.price, c.days))
    return {
        "X": np.array(X),
        "y": np.array(y, dtype=bool),
        "y_early": np.array(early, dtype=bool),
        "who": np.array(who),
        "day": np.array(day),
        "pace": np.array(pace),
        "week": np.array(week),
    }


def folds(ids: list[int], k: int, seed: int) -> list[tuple[set[int], set[int]]]:
    """k (train, test) splits of the customers: every customer is tested once,
    and a customer is never in both halves of a split."""
    rng = np.random.default_rng(seed)
    order = list(rng.permutation(ids))
    out = []
    for f in range(k):
        test = set(int(i) for i in order[f::k])
        train = set(int(i) for i in ids) - test
        out.append((train, test))
    return out
