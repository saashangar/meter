"""Fixed inputs and the scores Python gives them, for meter-core's parity test.

core/test/forecast.test.ts scores the same inputs with the exported model in
TypeScript and must land on the same numbers.
"""

from __future__ import annotations

import json
from pathlib import Path

from .data import snapshots, week_ratio
from .features import features, pace_over_price, project
from .models import score
from .synth import generate

PARITY_SEED = 99


def cases(n: int = 60) -> list[dict]:
    out = []
    for c in generate(n, PARITY_SEED):
        days = snapshots(c)
        if not days:
            continue
        # an early, a middle and a late snapshot of each customer
        for d in sorted({days[0], days[len(days) // 2], days[-1]}):
            out.append({"daily": list(c.daily[:d]), "price": c.price, "days": c.days, "kind": c.kind})
    return out


def expected(file: dict, inputs: list[dict]) -> list[dict]:
    model = file["model"]
    rows = []
    for i in inputs:
        x = features(i["daily"], i["price"], i["days"], i["kind"])
        if model["kind"] == "pace":
            s = pace_over_price(i["daily"], i["price"], i["days"])
        elif model["kind"] == "week":
            s = week_ratio(i["daily"], i["price"], i["days"])
        else:
            s = score(model, x)
        rows.append(i | {"features": x, "score": s, "warn": s >= file["threshold"], "projected": round(project(i["daily"], i["days"]))})
    return rows


def write(file: dict, path: Path) -> None:
    path.write_text(json.dumps({"synthetic": True, "cases": expected(file, cases())}, separators=(",", ":")) + "\n")
