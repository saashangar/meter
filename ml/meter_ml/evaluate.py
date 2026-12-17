"""Scoring a way of flagging customers, the same way for the baseline and the model.

A method gives every snapshot a score. A customer is flagged on the first day
their score reaches the threshold. The threshold is set so that the method
flags the same number of held-out customers as every other method: the alert
budget, the number of warnings a founder is willing to read. It uses no labels.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class Result:
    flagged: int
    caught: int  # flagged, and did lose far more than they pay
    positives: int
    leads: list[int]  # for each caught customer: days between the warning and the loss

    @property
    def precision(self) -> float:
        return self.caught / self.flagged if self.flagged else 0.0

    @property
    def recall(self) -> float:
        return self.caught / self.positives if self.positives else 0.0

    @property
    def median_lead(self) -> float:
        return float(np.median(self.leads)) if self.leads else 0.0

    def add(self, other: "Result") -> "Result":
        return Result(self.flagged + other.flagged, self.caught + other.caught, self.positives + other.positives, self.leads + other.leads)


def first_flags(score: np.ndarray, who: np.ndarray, day: np.ndarray, threshold: float) -> dict[int, int]:
    """customer id -> the first day their score reached the threshold."""
    out: dict[int, int] = {}
    for s, w, d in zip(score, who, day):
        if s >= threshold and (w not in out or d < out[w]):
            out[int(w)] = int(d)
    return out


def threshold_for(score: np.ndarray, who: np.ndarray, budget: int) -> float:
    """The threshold at which exactly `budget` customers are flagged (or the
    nearest below it, when several share a score)."""
    peak: dict[int, float] = {}
    for s, w in zip(score, who):
        peak[int(w)] = max(peak.get(int(w), -np.inf), float(s))
    tops = sorted(peak.values(), reverse=True)
    if budget >= len(tops):
        return tops[-1]
    t = tops[budget - 1]
    # ties at the edge would flag more than the budget: step past them
    if tops[budget] == t:
        t = np.nextafter(t, np.inf)
    return t


def judge(flags: dict[int, int], label: dict[int, bool], cross: dict[int, int | None]) -> Result:
    caught, leads = 0, []
    for w, d in flags.items():
        if label[w]:
            caught += 1
            leads.append(cross[w] - d)
    return Result(len(flags), caught, sum(label.values()), leads)
