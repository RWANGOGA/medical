"""GLASS-AMC antimicrobial consumption aggregation.

Consumption is expressed in WHO DDDs and reported with the WHO AWaRe split.

Two sources are combined so the ward does not record the same course twice:

* ``recorded``: episodes entered on the consumption screen (pharmacy or ward
  stock data, retrospective entry), stored as ``AntibioticUse``.
* ``course``: antibiotic courses started on patient records. Their dose and
  frequency are parsed when possible; otherwise one DDD per day is assumed.

Each episode's DDDs are spread over the calendar days it covers, so a course
that crosses a month boundary is counted in both months. Rates per 100
patient-days only use consumption from facilities that reported patient-days
for that month, so a missing denominator never inflates the rate.
"""

from __future__ import annotations

import calendar
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Iterable, Optional

from app.data.ddd import ACCESS_TARGET_PCT, DDD_SOURCE, NON_MG_DDD, ROUTE_DDD_MG
from app.models import Antibiotic, AntibioticUse, HospitalActivity, Patient

MAX_EPISODE_DAYS = 180


def _parse_day(value: str) -> date | None:
    try:
        return date.fromisoformat((value or "")[:10])
    except ValueError:
        return None


def route_code(route: str) -> str:
    """Map free-text routes to WHO codes: O (oral) or P (parenteral)."""
    r = (route or "").strip().lower()
    if r in {"po", "o", "oral", "by mouth", "tab", "tablet"}:
        return "O"
    if r in {"iv", "im", "p", "parenteral", "intravenous", "intramuscular", "inj", "injection"}:
        return "P"
    return ""


def reference_ddd(drug_id: str, route: str, drugs: dict[str, Antibiotic]) -> Optional[float]:
    """WHO DDD in mg for this drug and route, or None if mg cannot be used."""
    if drug_id in NON_MG_DDD:
        return None
    by_route = ROUTE_DDD_MG.get(drug_id)
    code = route_code(route)
    if by_route:
        if code and code in by_route:
            return by_route[code]
        if len(by_route) == 1:
            return next(iter(by_route.values()))
        # Unknown route for a drug with route-specific DDDs: use the DB value.
    drug = drugs.get(drug_id)
    return drug.ddd_value_mg if drug and drug.ddd_value_mg else None


@dataclass
class Episode:
    antibiotic_id: str
    hospital: str
    unit: str
    start: date
    days: int
    daily_dose_mg: Optional[float]
    route: str
    source: str  # "recorded" | "course"


def duration_of(use: AntibioticUse) -> int:
    if use.duration_days and use.duration_days > 0:
        return use.duration_days
    start, end = _parse_day(use.start_date), _parse_day(use.end_date)
    if start and end and end >= start:
        return (end - start).days + 1
    return 0


def month_of(use: AntibioticUse) -> str:
    return (use.start_date or use.created_at or "")[:7]


def episode_from_use(use: AntibioticUse) -> Optional[Episode]:
    start = _parse_day(use.start_date) or _parse_day(use.created_at)
    days = duration_of(use)
    if not start or days <= 0:
        return None
    return Episode(use.antibiotic_id, use.hospital or "", use.unit or "", start,
                   min(days, MAX_EPISODE_DAYS), use.daily_dose_mg, use.route or "", "recorded")


_DOSE_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(mg|g|gram|grams)\b", re.I)
_FREQ = [
    (re.compile(r"\b(od|once|daily|q24h|24\s*-?\s*hourly|qd|nocte|mane)\b", re.I), 1),
    (re.compile(r"\b(bd|bid|twice|q12h|12\s*-?\s*hourly)\b", re.I), 2),
    (re.compile(r"\b(tds|tid|three times|q8h|8\s*-?\s*hourly)\b", re.I), 3),
    (re.compile(r"\b(qds|qid|four times|q6h|6\s*-?\s*hourly)\b", re.I), 4),
    (re.compile(r"\b(q4h|4\s*-?\s*hourly)\b", re.I), 6),
]


def parse_daily_dose_mg(dose: str, frequency: str) -> Optional[float]:
    """'2 g' + 'once daily' -> 2000.0. Weight-based or unclear doses -> None."""
    text = dose or ""
    if "/kg" in text.lower() or "per kg" in text.lower():
        return None
    match = _DOSE_RE.search(text)
    if not match:
        return None
    amount = float(match.group(1)) * (1000 if match.group(2).lower().startswith("g") else 1)
    combined = f"{frequency or ''} {text}"
    for pattern, per_day in reversed(_FREQ):
        if pattern.search(combined):
            return amount * per_day
    return None


def episodes_from_courses(patients: Iterable[Patient], drugs: dict[str, Antibiotic], today: date) -> list[Episode]:
    """Antibiotic courses on patient records, as consumption episodes."""
    by_name = {d.generic_name.lower(): d.id for d in drugs.values()}
    out = []
    for patient in patients:
        for course in patient.antibiotic_timeline or []:
            if "id" not in course:
                continue  # legacy free-text history has no dates or doses
            drug_id = by_name.get((course.get("drug") or "").strip().lower())
            start = _parse_day(course.get("start_date", ""))
            if not drug_id or not start or start > today:
                continue
            end = _parse_day(course.get("end_date", "")) or today
            days = (min(end, today) - start).days + 1
            if days <= 0:
                continue
            out.append(Episode(
                drug_id, patient.hospital or "", patient.ward or "", start, min(days, MAX_EPISODE_DAYS),
                parse_daily_dose_mg(course.get("dose", ""), course.get("frequency", "")),
                course.get("route", ""), "course",
            ))
    return out


def daily_ddd(ep: Episode, drugs: dict[str, Antibiotic]) -> tuple[float, bool]:
    """(DDDs per day, estimated?). One DDD/day is the GLASS fallback."""
    reference = reference_ddd(ep.antibiotic_id, ep.route, drugs)
    if ep.daily_dose_mg and reference:
        return ep.daily_dose_mg / reference, False
    return 1.0, True


def ddd_of(use: AntibioticUse, drugs: dict[str, Antibiotic]) -> tuple[float, bool]:
    """Total DDDs for one recorded use (kept for callers and tests)."""
    ep = episode_from_use(use)
    if not ep:
        return 0.0, True
    per_day, estimated = daily_ddd(ep, drugs)
    return round(per_day * ep.days, 2), estimated


def _days_in_month(month: str) -> int:
    y, m = int(month[:4]), int(month[5:7])
    return calendar.monthrange(y, m)[1]


def summarise(
    uses: Iterable[AntibioticUse],
    activity: Iterable[HospitalActivity],
    antibiotics: Iterable[Antibiotic],
    patients: Iterable[Patient] = (),
    hospital: Optional[str] = None,
    from_month: Optional[str] = None,
    to_month: Optional[str] = None,
    today: Optional[date] = None,
) -> dict:
    today = today or date.today()
    drugs = {drug.id: drug for drug in antibiotics}
    episodes = [e for e in (episode_from_use(u) for u in uses) if e]
    episodes += episodes_from_courses(patients, drugs, today)
    if hospital:
        episodes = [e for e in episodes if e.hospital == hospital]

    activity = [a for a in activity if not hospital or a.hospital == hospital]
    in_range = lambda m: (not from_month or m >= from_month) and (not to_month or m <= to_month)  # noqa: E731

    total_ddd = 0.0
    total_dot = 0
    estimated_episodes = 0
    counted_episodes = 0
    by_aware = defaultdict(float)
    by_drug = defaultdict(float)
    drug_days = defaultdict(int)
    by_unit = defaultdict(lambda: defaultdict(float))
    by_source = defaultdict(lambda: {"episodes": 0, "ddd": 0.0})
    # (hospital, month) -> [ddd, days of therapy]
    by_hosp_month = defaultdict(lambda: [0.0, 0])
    episodes_by_month = defaultdict(int)

    for ep in episodes:
        per_day, estimated = daily_ddd(ep, drugs)
        drug = drugs.get(ep.antibiotic_id)
        category = drug.aware_category if drug else "Unknown"
        counted = False
        seen_months = set()
        for i in range(ep.days):
            day = ep.start + timedelta(days=i)
            month = day.isoformat()[:7]
            if not in_range(month):
                continue
            counted = True
            total_ddd += per_day
            total_dot += 1
            by_aware[category] += per_day
            by_drug[ep.antibiotic_id] += per_day
            drug_days[ep.antibiotic_id] += 1
            by_unit[ep.unit or "Not recorded"][category] += per_day
            by_source[ep.source]["ddd"] += per_day
            cell = by_hosp_month[(ep.hospital, month)]
            cell[0] += per_day
            cell[1] += 1
            seen_months.add(month)
        if counted:
            counted_episodes += 1
            by_source[ep.source]["episodes"] += 1
            if estimated:
                estimated_episodes += 1
            for month in seen_months:
                episodes_by_month[month] += 1

    aware_rows = []
    for category in ("Access", "Watch", "Reserve", "Unknown"):
        value = round(by_aware.get(category, 0.0), 2)
        if value == 0 and category == "Unknown":
            continue
        aware_rows.append({
            "cat": category,
            "ddd": value,
            "pct": round(100 * value / total_ddd) if total_ddd else 0,
            "target": ACCESS_TARGET_PCT if category == "Access" else None,
        })

    denominators = defaultdict(dict)  # month -> hospital -> activity
    for a in activity:
        if in_range(a.period):
            denominators[a.period][a.hospital] = a

    months = sorted({m for (_, m) in by_hosp_month} | set(denominators))
    monthly_rows = []
    for month in months:
        ddd_all = sum(v[0] for (h, m), v in by_hosp_month.items() if m == month)
        reporting = denominators.get(month, {})
        patient_days = sum(a.patient_days for a in reporting.values())
        # Numerator restricted to facilities that reported a denominator.
        ddd_reporting = sum(v[0] for (h, m), v in by_hosp_month.items() if m == month and h in reporting)
        dot_reporting = sum(v[1] for (h, m), v in by_hosp_month.items() if m == month and h in reporting)
        population = sum(a.population for a in reporting.values())
        monthly_rows.append({
            "month": month,
            "ddd": round(ddd_all, 2),
            "episodes": episodes_by_month.get(month, 0),
            "patient_days": patient_days,
            "reporting_hospitals": sorted(reporting),
            "ddd_per_100_patient_days": round(100 * ddd_reporting / patient_days, 2) if patient_days else None,
            "dot_per_100_patient_days": round(100 * dot_reporting / patient_days, 2) if patient_days else None,
            "population": population,
            "ddd_per_1000_per_day": (
                round(1000 * ddd_reporting / (population * _days_in_month(month)), 4) if population else None
            ),
        })

    drug_rows = [
        {
            "antibiotic_id": key,
            "name": drugs[key].generic_name if key in drugs else key,
            "aware_category": drugs[key].aware_category if key in drugs else "Unknown",
            "atc_code": drugs[key].atc_code if key in drugs else "",
            "ddd": round(value, 2),
            "days_of_therapy": drug_days[key],
            "pct": round(100 * value / total_ddd) if total_ddd else 0,
        }
        for key, value in sorted(by_drug.items(), key=lambda item: item[1], reverse=True)
    ]

    unit_rows = []
    for unit, cats in sorted(by_unit.items(), key=lambda item: -sum(item[1].values())):
        unit_total = sum(cats.values())
        unit_rows.append({
            "unit": unit,
            "ddd": round(unit_total, 2),
            "access_pct": round(100 * cats.get("Access", 0) / unit_total) if unit_total else 0,
            "watch_pct": round(100 * cats.get("Watch", 0) / unit_total) if unit_total else 0,
            "reserve_pct": round(100 * cats.get("Reserve", 0) / unit_total) if unit_total else 0,
        })

    monitored = [r for r in monthly_rows if r["ddd"] > 0]
    covered = [r for r in monitored if r["patient_days"] > 0]

    return {
        "total_ddd": round(total_ddd, 2),
        "total_days_of_therapy": total_dot,
        "episodes": counted_episodes,
        "estimated_episodes": estimated_episodes,
        "estimated_pct": round(100 * estimated_episodes / counted_episodes) if counted_episodes else 0,
        "sources": {k: {"episodes": v["episodes"], "ddd": round(v["ddd"], 2)} for k, v in by_source.items()},
        "aware": aware_rows,
        "by_drug": drug_rows,
        "by_unit": unit_rows,
        "by_month": monthly_rows,
        "denominator_months": len(covered),
        "denominator_coverage_pct": round(100 * len(covered) / len(monitored)) if monitored else 0,
        "period": {"from": from_month, "to": to_month},
        "ddd_source": DDD_SOURCE,
        "method": "WHO ATC/DDD + AWaRe (GLASS-AMC)",
    }
