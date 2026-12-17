"""What any day-N snapshot of a customer's month can say.

Plain Python floats, summed left to right, so meter-core computes the same
numbers in TypeScript (core/src/forecast.ts) and the parity test can hold
them equal.
"""

from __future__ import annotations

import math

# "far more than they pay": the month costs at least this many times the price
LOSS_FACTOR = 1.5
# no forecast before this day of the month: too little to go on
MIN_DAY = 3
# the recent pace looks back this many days
RECENT_DAYS = 7
# the trend compares the last few days with the days before them
TREND_DAYS = 3

KINDS = ["voice", "chatbot", "coding"]
FEATURES = [
    "spent_over_price",
    "pace_over_price",
    "recent_over_price",
    "trend",
    "day_of_month",
    "log_price",
    "kind_voice",
    "kind_chatbot",
    "kind_coding",
]


def _mean(xs: list[float]) -> float:
    total = 0.0
    for x in xs:
        total += x
    return total / len(xs)


def pace_over_price(daily: list[float], price: float, days: int) -> float:
    """The month's cost at the pace so far, over the price. The baseline's number."""
    spent = 0.0
    for c in daily:
        spent += c
    return spent / len(daily) * days / price


def features(daily: list[float], price: float, days: int, kind: str) -> list[float]:
    """daily: the cost of each day so far, day 1 first; at least one day."""
    n = len(daily)
    spent = 0.0
    for c in daily:
        spent += c
    k = min(RECENT_DAYS, n)
    recent = _mean(daily[n - k :]) * days / price
    if n > TREND_DAYS:
        floor = 0.01 * price / days
        trend = math.log((_mean(daily[n - TREND_DAYS :]) + floor) / (_mean(daily[: n - TREND_DAYS]) + floor))
    else:
        trend = 0.0
    return [
        spent / price,
        spent / n * days / price,
        recent,
        trend,
        n / days,
        math.log(price),
        1.0 if kind == "voice" else 0.0,
        1.0 if kind == "chatbot" else 0.0,
        1.0 if kind == "coding" else 0.0,
    ]


def project(daily: list[float], days: int) -> float:
    """Where the month is heading: the cost so far, plus the recent pace for the days left."""
    n = len(daily)
    spent = 0.0
    for c in daily:
        spent += c
    k = min(RECENT_DAYS, n)
    return spent + _mean(daily[n - k :]) * (days - n)
