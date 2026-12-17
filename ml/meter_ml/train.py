"""make ml: synthetic data, two baselines, two models, one evaluation, one file.

Every method is scored the same way, on customers it never saw, at the same
alert budget. What counts is a losing customer warned at least WARN_DAYS
before the loss: a warning the founder can still act on.

The best model ships only if it warns more losing customers that early than
the best baseline, in the cross-validation AND on a fresh draw of customers
it never saw during development, with precision no lower. Otherwise the best
baseline ships, and the metrics say so.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

from .data import WARN_DAYS, folds, table
from .evaluate import first_flags, threshold_for
from .features import LOSS_FACTOR
from . import parity
from .models import envelope, fit_logistic, fit_trees, scores
from .synth import generate

DEV_SEED = 2026  # the customers the work was developed on, in folds
CONFIRM_SEED = 2027  # a fresh draw, scored once, by models fitted on every dev customer
CUSTOMERS = 3000
FOLDS = 5
# the founder reads forecasts for this share of their customers a month
BUDGET = 0.10

BASELINES = ["pace", "week"]
MODELS = ["logistic", "trees"]
NAMES = {
    "pace": "Baseline: month at the pace so far",
    "week": "Baseline: this week vs last week",
    "logistic": "Model: logistic regression",
    "trees": "Model: boosted trees",
}

HERE = Path(__file__).resolve().parent.parent
OUT_MODEL = HERE.parent / "core" / "src" / "forecast-model.json"
OUT_METRICS = HERE / "out" / "metrics.json"
OUT_CHART = HERE.parent / "docs" / "forecast-eval.png"
OUT_PARITY = HERE.parent / "core" / "test" / "forecast-parity.json"


class Tally:
    def __init__(self) -> None:
        self.flagged = self.lost = self.early = self.losers = 0
        self.leads: list[int] = []

    def add(self, flags: dict[int, int], label: dict[int, bool], cross: dict[int, int | None]) -> None:
        self.flagged += len(flags)
        self.losers += sum(label.values())
        for w, d in flags.items():
            if label[w]:
                lead = cross[w] - d
                self.lost += 1
                self.early += lead >= WARN_DAYS
                self.leads.append(int(lead))

    def row(self) -> dict:
        return {
            "flagged": self.flagged,
            "losers": self.losers,
            "caught": self.lost,
            "caught_a_week_early": self.early,
            "precision": round(self.lost / self.flagged, 4) if self.flagged else 0.0,
            "recall": round(self.lost / self.losers, 4) if self.losers else 0.0,
            "recall_a_week_early": round(self.early / self.losers, 4) if self.losers else 0.0,
            "median_days_early": float(np.median(self.leads)) if self.leads else 0.0,
            "leads": self.leads,
        }


def score_all(fitted: dict, t: dict) -> dict[str, np.ndarray]:
    return {"pace": t["pace"], "week": t["week"]} | {m: scores(fitted[m], t["X"]) for m in MODELS}


def fit_all(t: dict, rows: np.ndarray) -> dict:
    # the models learn the question that matters: a loss, still a week or more away
    return {"logistic": fit_logistic(t["X"][rows], t["y_early"][rows]), "trees": fit_trees(t["X"][rows], t["y_early"][rows])}


def tally_into(tallies: dict[str, Tally], s: dict[str, np.ndarray], t: dict, rows: np.ndarray, ids: set[int], label: dict, cross: dict) -> None:
    budget = round(BUDGET * len(ids))
    test_label = {i: label[i] for i in ids}
    for m, v in s.items():
        th = threshold_for(v[rows], t["who"][rows], budget)
        tallies[m].add(first_flags(v[rows], t["who"][rows], t["day"][rows], th), test_label, cross)


def evaluate_cv(customers, t) -> dict[str, dict]:
    label = {c.id: c.label for c in customers}
    cross = {c.id: c.cross_day for c in customers}
    tallies = {m: Tally() for m in BASELINES + MODELS}
    for train_ids, test_ids in folds([c.id for c in customers], FOLDS, DEV_SEED):
        assert not (train_ids & test_ids), "a customer is in both halves of a split"
        tr = np.isin(t["who"], list(train_ids))
        te = np.isin(t["who"], list(test_ids))
        assert not (set(t["who"][tr]) & set(t["who"][te])), "a customer's snapshots leaked across the split"
        tally_into(tallies, score_all(fit_all(t, tr), t), t, te, test_ids, label, cross)
    return {m: v.row() for m, v in tallies.items()}


def evaluate_fresh(fitted: dict) -> dict[str, dict]:
    fresh = generate(CUSTOMERS, CONFIRM_SEED)
    t = table(fresh)
    label = {c.id: c.label for c in fresh}
    cross = {c.id: c.cross_day for c in fresh}
    tallies = {m: Tally() for m in BASELINES + MODELS}
    tally_into(tallies, score_all(fitted, t), t, np.ones(len(t["who"]), dtype=bool), set(label), label, cross)
    return {m: v.row() for m, v in tallies.items()}


def best(rows: dict[str, dict], among: list[str]) -> str:
    return max(among, key=lambda m: (rows[m]["caught_a_week_early"], rows[m]["precision"]))


def beats(rows: dict[str, dict], model: str, base: str) -> bool:
    a, b = rows[model], rows[base]
    return a["caught_a_week_early"] > b["caught_a_week_early"] and a["precision"] >= b["precision"]


def run() -> dict:
    customers = generate(CUSTOMERS, DEV_SEED)
    t = table(customers)
    cv = evaluate_cv(customers, t)
    fitted = fit_all(t, np.ones(len(t["who"]), dtype=bool))
    fresh = evaluate_fresh(fitted)

    base, model = best(cv, BASELINES), best(cv, MODELS)
    wins = beats(cv, model, base) and beats(fresh, model, base)
    ships = model if wins else base
    a, b = cv[model], cv[base]
    why = (
        f"{NAMES[model]} warned {a['caught_a_week_early']} losing customers a week or more ahead, "
        f"{NAMES[base].lower()} {b['caught_a_week_early']}, at precision {a['precision']:.1%} against {b['precision']:.1%}"
        + (" in cross-validation, and won again on the fresh customers" if wins else "; the model did not win on both sets, so the baseline ships")
    )

    # the shipped method's threshold: the score at which it flags the budget's share of every dev customer
    s = score_all(fitted, t)[ships]
    threshold = float(threshold_for(s, t["who"], round(BUDGET * CUSTOMERS)))
    shipped = fitted[ships] if ships in MODELS else {"kind": ships}

    metrics = {
        "synthetic": True,
        "question": f"will this customer's month cost at least {LOSS_FACTOR}x what they pay?",
        "customers": CUSTOMERS,
        "dev_seed": DEV_SEED,
        "confirm_seed": CONFIRM_SEED,
        "folds": FOLDS,
        "split": "by customer: no customer is in both the training and the test half of a fold; the fresh set shares no customer with training",
        "alert_budget": BUDGET,
        "warn_days": WARN_DAYS,
        "losers": int(sum(c.label for c in customers)),
        "snapshots": int(len(t["who"])),
        "behaviours": {k: sum(1 for c in customers if c.behaviour == k) for k in sorted({c.behaviour for c in customers})},
        "cross_validation": cv,
        "fresh": fresh,
        "best_baseline": base,
        "best_model": model,
        "ships": ships,
        "why": why,
    }
    return {"metrics": metrics, "model": shipped, "threshold": threshold}


def print_table(title: str, rows: dict[str, dict]) -> None:
    print(f"\n{title}")
    print(f"{'method':<38}{'flagged':>8}{'lost':>6}{'precision':>11}{'recall':>8}{'≥ a week early':>16}{'median days early':>19}")
    for k, r in rows.items():
        print(
            f"{NAMES[k]:<38}{r['flagged']:>8}{r['caught']:>6}{r['precision']:>11.1%}{r['recall']:>8.1%}"
            f"{r['caught_a_week_early']:>9} ({r['recall_a_week_early']:>4.0%}){r['median_days_early']:>19g}"
        )


def chart(m: dict, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    rows = m["cross_validation"]
    keys = list(rows)
    colors = {"pace": "#9A9486", "week": "#C9C3B4", "logistic": "#6B5A1E", "trees": "#1B1915"}
    fig, (a, b) = plt.subplots(1, 2, figsize=(11, 4.2), dpi=120)
    x = np.arange(len(keys))
    a.bar(x - 0.2, [rows[k]["precision"] for k in keys], 0.4, color=[colors[k] for k in keys])
    a.bar(x + 0.2, [rows[k]["recall_a_week_early"] for k in keys], 0.4, color=[colors[k] for k in keys], alpha=0.4, hatch="//", edgecolor="white")
    for i, k in enumerate(keys):
        a.text(i - 0.2, rows[k]["precision"] + 0.02, f"{rows[k]['precision']:.0%}", ha="center", fontsize=7)
        a.text(i + 0.2, rows[k]["recall_a_week_early"] + 0.02, f"{rows[k]['recall_a_week_early']:.0%}", ha="center", fontsize=7)
    a.set_xticks(x, [NAMES[k].split(": ")[1] for k in keys], rotation=12, ha="right", fontsize=8)
    a.set_ylim(0, 1.08)
    a.set_title("Precision (solid) · losers warned ≥ a week early (hatched)", fontsize=9)
    for k in keys:
        leads = rows[k]["leads"]
        if leads:
            xs = np.sort(leads)
            b.step(xs, len(xs) - np.arange(len(xs)), where="post", color=colors[k], lw=2 if k == m["ships"] else 1.2, label=NAMES[k].split(": ")[1])
    b.axvline(WARN_DAYS, color="#B23A2E", lw=1, ls="--")
    b.text(WARN_DAYS + 0.3, b.get_ylim()[1] * 0.5, "a week", color="#B23A2E", fontsize=7, va="top")
    b.set_xlabel("days between the warning and the loss", fontsize=8)
    b.set_ylabel("losing customers warned at least this early", fontsize=8)
    b.set_title("How early each one warns", fontsize=9)
    b.legend(fontsize=7)
    for ax in (a, b):
        ax.spines[["top", "right"]].set_visible(False)
        ax.tick_params(labelsize=7)
    fig.suptitle(
        f"SYNTHETIC customers ({m['customers']}, {m['folds']} folds held out by customer), alert budget {m['alert_budget']:.0%}. Ships: {NAMES[m['ships']]}",
        fontsize=10,
    )
    fig.tight_layout()
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, metadata={"Software": None})
    plt.close(fig)


def _plain(o):
    """numpy scalars, as plain numbers"""
    return o.item()


def main() -> int:
    r = run()
    m = r["metrics"]
    print(f"SYNTHETIC data: {m['customers']} customers, {m['losers']} of them cost ≥ {LOSS_FACTOR}× what they pay.")
    print(f"Alert budget: {m['alert_budget']:.0%} of customers flagged, for every method.")
    print_table(f"Held-out customers ({m['folds']} folds, split by customer):", m["cross_validation"])
    print_table(f"Fresh customers (seed {m['confirm_seed']}, never seen while developing):", m["fresh"])
    print(f"\nShips: {NAMES[m['ships']]}. {m['why']}.")
    OUT_METRICS.parent.mkdir(parents=True, exist_ok=True)
    OUT_METRICS.write_text(json.dumps(m, indent=2, default=_plain) + "\n")
    slim = {
        k: v if k not in ("cross_validation", "fresh") else {mm: {kk: vv for kk, vv in rr.items() if kk != "leads"} for mm, rr in v.items()}
        for k, v in m.items()
    }
    file = envelope(r["model"], r["threshold"], slim)
    OUT_MODEL.write_text(json.dumps(file, separators=(",", ":"), default=_plain) + "\n")
    parity.write(json.loads(OUT_MODEL.read_text()), OUT_PARITY)
    chart(m, OUT_CHART)
    wrote = ", ".join(str(p.relative_to(HERE.parent)) for p in (OUT_MODEL, OUT_METRICS, OUT_CHART, OUT_PARITY))
    print(f"\nwrote {wrote}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
