"""Resistance indicators computed from recorded laboratory isolates.

Everything here is derived from ``LabResult`` rows after the WHO GLASS
first-isolate rule. Nothing is estimated or extrapolated: when there are no
isolates for an indicator the value is ``None`` and the client shows "no data"
instead of a number.

Indicator definitions (simplified from WHO GLASS / SDG 3.d.2):

* ``esbl_ecoli`` - E. coli resistant to a third-generation cephalosporin
  (ceftriaxone, cefotaxime or ceftazidime), the usual phenotypic ESBL proxy.
* ``mrsa`` - S. aureus resistant to oxacillin, cefoxitin, methicillin or
  cloxacillin.
* ``cre`` - Enterobacterales resistant to any carbapenem.
"""

from collections import defaultdict
from typing import Iterable, Optional

from app.models import LabResult
from app.services.antibiogram import first_isolates, normalise_drug

THIRD_GEN_CEPHALOSPORINS = {"ceftriaxone", "cefotaxime", "ceftazidime"}
ANTI_STAPH_BETA_LACTAMS = {"oxacillin", "cefoxitin", "methicillin", "cloxacillin", "flucloxacillin"}
CARBAPENEMS = {"meropenem", "imipenem", "ertapenem", "doripenem"}
ENTEROBACTERALES = {"ecoli", "kpneumo", "ecloacae", "styphi", "shigella"}

INDICATORS = {
    "esbl_ecoli": {
        "label": "3GC-resistant E. coli",
        "organisms": {"ecoli"},
        "drugs": THIRD_GEN_CEPHALOSPORINS,
    },
    "mrsa": {
        "label": "MRSA",
        "organisms": {"saureus"},
        "drugs": ANTI_STAPH_BETA_LACTAMS,
    },
    "cre": {
        "label": "Carbapenem-resistant Enterobacterales",
        "organisms": ENTEROBACTERALES,
        "drugs": CARBAPENEMS,
    },
}


def _tested(result: LabResult, drugs: set[str]) -> list[str]:
    """Interpretations recorded for any drug in ``drugs`` on one isolate."""
    out = []
    for drug, value in (result.susceptibility or {}).items():
        if normalise_drug(drug).lower() in drugs and value in {"S", "I", "R"}:
            out.append(value)
    return out


def _classify(result: LabResult, key: str) -> Optional[bool]:
    """True if resistant, False if tested and not resistant, None if untested."""
    spec = INDICATORS[key]
    if result.organism_id not in spec["organisms"]:
        return None
    values = _tested(result, spec["drugs"])
    if not values:
        return None
    return "R" in values


def _period(result: LabResult) -> str:
    raw = (result.collection_date or result.created_at or "")[:4]
    return raw if raw.isdigit() else "Unknown"


def _rate(resistant: int, tested: int) -> Optional[int]:
    return round(100 * resistant / tested) if tested else None


def indicator_summary(results: Iterable[LabResult]) -> dict:
    """Current value of each indicator across all supplied isolates."""
    isolates = first_isolates(results)
    out = {}
    for key, spec in INDICATORS.items():
        tested = resistant = 0
        for result in isolates:
            verdict = _classify(result, key)
            if verdict is None:
                continue
            tested += 1
            resistant += int(verdict)
        out[key] = {
            "label": spec["label"],
            "pct": _rate(resistant, tested),
            "resistant": resistant,
            "tested": tested,
        }
    return out


def resistance_trends(results: Iterable[LabResult]) -> list[dict]:
    """Indicator values per calendar year of specimen collection."""
    isolates = first_isolates(results)
    counts: dict[str, dict[str, list[int]]] = defaultdict(
        lambda: {key: [0, 0] for key in INDICATORS}
    )
    for result in isolates:
        period = _period(result)
        for key in INDICATORS:
            verdict = _classify(result, key)
            if verdict is None:
                continue
            counts[period][key][0] += int(verdict)
            counts[period][key][1] += 1

    rows = []
    for period in sorted(p for p in counts if p != "Unknown"):
        row = {"year": period}
        for key, (resistant, tested) in counts[period].items():
            row[key] = _rate(resistant, tested)
            row[f"{key}_n"] = tested
        rows.append(row)
    return rows


def organism_resistance(results: Iterable[LabResult]) -> dict[str, dict]:
    """Per-organism share of resistant AST results among first isolates.

    ``pct_r`` is resistant results / all S-I-R results for that organism, so it
    summarises the whole tested panel; ``isolates`` is the denominator a reader
    needs to judge it.
    """
    stats: dict[str, dict] = defaultdict(lambda: {"isolates": 0, "tests": 0, "resistant": 0})
    for result in first_isolates(results):
        entry = stats[result.organism_id]
        entry["isolates"] += 1
        for value in (result.susceptibility or {}).values():
            if value in {"S", "I", "R"}:
                entry["tests"] += 1
                entry["resistant"] += int(value == "R")
    return {
        organism: {
            **entry,
            "pct_r": _rate(entry["resistant"], entry["tests"]),
        }
        for organism, entry in stats.items()
    }


def surveillance_alerts(results: Iterable[LabResult]) -> list[dict]:
    """Actionable alerts, each backed by a count of isolates."""
    summary = indicator_summary(results)
    alerts: list[dict] = []

    cre = summary["cre"]
    if cre["resistant"]:
        alerts.append({
            "level": "critical",
            "indicator": "cre",
            "title": "Carbapenem-resistant Enterobacterales",
            "message": (
                f"{cre['resistant']} of {cre['tested']} tested Enterobacterales isolates "
                "were carbapenem-resistant. Isolate the patient, notify infection "
                "prevention and seek specialist advice before using Reserve agents."
            ),
        })

    esbl = summary["esbl_ecoli"]
    if esbl["tested"] and esbl["pct"] is not None and esbl["pct"] > 20:
        alerts.append({
            "level": "high",
            "indicator": "esbl_ecoli",
            "title": "High third-generation cephalosporin resistance in E. coli",
            "message": (
                f"{esbl['pct']}% ({esbl['resistant']}/{esbl['tested']}) of E. coli isolates "
                "are resistant to ceftriaxone or another 3rd-generation cephalosporin. "
                "Send cultures before empirical therapy in severe infection."
            ),
        })

    mrsa = summary["mrsa"]
    if mrsa["resistant"]:
        alerts.append({
            "level": "high",
            "indicator": "mrsa",
            "title": "MRSA isolated",
            "message": (
                f"{mrsa['resistant']} of {mrsa['tested']} S. aureus isolates tested "
                "against cefoxitin/oxacillin were MRSA."
            ),
        })
    return alerts
