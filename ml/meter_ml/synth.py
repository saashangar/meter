"""A seeded generator of SYNTHETIC customer months.

Each customer has an agent kind, a flat monthly plan, and one of five
behaviours, and gets a month of daily costs to the founder. Nothing here
came from a real customer; every number that leaves this module is
synthetic, and is labelled so wherever it is shown.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .features import LOSS_FACTOR

# what each kind of agent sells for, a month, flat
PLANS = {"voice": [149.0, 249.0], "chatbot": [99.0, 129.0], "coding": [299.0, 199.0]}
KINDS = list(PLANS)
BEHAVIOURS = ["steady", "ramping", "spiky", "late", "quiet"]
BEHAVIOUR_WEIGHTS = [0.40, 0.15, 0.15, 0.10, 0.20]
MONTH_LENGTHS = [28, 30, 31]


@dataclass(frozen=True)
class Customer:
    id: int
    kind: str
    price: float
    days: int
    behaviour: str
    # cost to the founder on each day of the month, dollars
    daily: tuple[float, ...]

    @property
    def total(self) -> float:
        return sum(self.daily)

    @property
    def label(self) -> bool:
        """Cost far more than they pay: at least LOSS_FACTOR times the price."""
        return self.total >= LOSS_FACTOR * self.price

    @property
    def cross_day(self) -> int | None:
        """The day (1-based) the month's cost first reached LOSS_FACTOR times the price."""
        spent = 0.0
        for day, cost in enumerate(self.daily, start=1):
            spent += cost
            if spent >= LOSS_FACTOR * self.price:
                return day
        return None


def generate(n: int, seed: int) -> list[Customer]:
    """n customers, the same ones for the same seed."""
    rng = np.random.default_rng(seed)
    out = []
    for i in range(n):
        kind = KINDS[rng.integers(len(KINDS))]
        price = PLANS[kind][rng.integers(len(PLANS[kind]))]
        days = MONTH_LENGTHS[rng.integers(len(MONTH_LENGTHS))]
        behaviour = BEHAVIOURS[rng.choice(len(BEHAVIOURS), p=BEHAVIOUR_WEIGHTS)]
        daily = _month(rng, kind, price, days, behaviour)
        out.append(Customer(i, kind, price, days, behaviour, tuple(round(c, 6) for c in daily)))
    return out


def _month(rng: np.random.Generator, kind: str, price: float, days: int, behaviour: str) -> list[float]:
    per_day = price / days  # what they pay a day
    t = np.arange(days) / days
    if behaviour == "steady":
        shape = np.full(days, rng.uniform(0.3, 1.8))
    elif behaviour == "quiet":
        shape = np.full(days, rng.uniform(0.05, 0.4))
    elif behaviour == "ramping":
        start, growth, power = rng.uniform(0.15, 0.6), rng.uniform(2.0, 9.0), rng.uniform(1.0, 2.5)
        shape = start * (1 + (growth - 1) * t**power)
    elif behaviour == "spiky":
        shape = np.full(days, rng.uniform(0.2, 0.9))
        spikes = rng.random(days) < 0.08
        shape[spikes] *= rng.uniform(4.0, 14.0, spikes.sum())
    else:  # "late": quiet, then it takes off part-way through the month
        start = rng.uniform(0.2, 0.8)
        turn = rng.uniform(0.4, 0.85)
        shape = np.where(t < turn, start, start * rng.uniform(3.0, 10.0))
    noise = rng.lognormal(0.0, 0.3, days)
    if kind == "voice":
        # a front desk: weekends are quiet
        offset = rng.integers(7)
        weekend = ((np.arange(days) + offset) % 7) >= 5
        noise[weekend] *= 0.35
    return list(per_day * shape * noise)
