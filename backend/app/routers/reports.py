"""Stewardship report for the hospital AMS committee.

One builder (`build_report`) feeds both the in-app view and the CSV export so
the two can never disagree. A report always covers a stated period: lab
results by collection date, antibiotic use by day of therapy, courses by start
date. Patient identifiers are never included.
"""

import csv
import io
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlmodel import Session, select

from app.db import get_session
from app.models import Antibiotic, AntibioticUse, HospitalActivity, LabResult, Patient, User
from app.routers.care import _review_state
from app.routers.lab import _scope_lab_results
from app.routers.patients import _scope_to_hospital
from app.services.amc import summarise
from app.services.antibiogram import aggregate, first_isolates, organism_names
from app.services.auth import require_clinical_user
from app.services.indicators import indicator_summary
from app.services.surveillance import quality_indicators

router = APIRouter(prefix="/reports", tags=["Reports"])

MIN_RELIABLE_N = 30      # CLSI M39
MIN_ALERT_N = 10         # fewer isolates than this never raise a resistance alert
HIGH_RESISTANCE_PCT = 50
LONG_COURSE_DAYS = 7


def _parse_day(value: Optional[str], field: str) -> Optional[date]:
    if not value:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        raise HTTPException(status_code=422, detail=f"{field} must be a date (YYYY-MM-DD).")


def _day(value: Optional[str]) -> Optional[date]:
    try:
        return date.fromisoformat((value or "")[:10])
    except ValueError:
        return None


def _resolve_period(from_date: Optional[str], to_date: Optional[str]) -> tuple[date, date]:
    """Default: the current month and the two before it."""
    today = date.today()
    end = _parse_day(to_date, "to_date") or today
    start = _parse_day(from_date, "from_date")
    if start is None:
        m = end.month - 2
        start = date(end.year + (m - 1) // 12, (m - 1) % 12 + 1, 1)
    if start > end:
        raise HTTPException(status_code=422, detail="The start date must be before the end date.")
    if end > today:
        end = today
    if (end - start).days > 366 * 5:
        raise HTTPException(status_code=422, detail="Choose a period of at most five years.")
    return start, end


def _in(d: Optional[date], start: date, end: date) -> bool:
    return d is not None and start <= d <= end


def _safe_cell(value) -> str:
    """Neutralise spreadsheet formulas (CSV injection) in user-entered text."""
    text = "" if value is None else str(value)
    if text and text[0] in "=+-@\t\r":
        return "'" + text
    return text


def build_report(session: Session, user: User, hospital: Optional[str], start: date, end: date) -> dict:
    patients = session.exec(_scope_to_hospital(select(Patient), user)).all()
    labs = session.exec(_scope_lab_results(select(LabResult), user)).all()
    if hospital:
        patients = [p for p in patients if p.hospital == hospital]
        labs = [l for l in labs if l.hospital == hospital]
    visible_hospitals = {p.hospital for p in patients} | {l.hospital for l in labs}

    labs = [l for l in labs if _in(_day(l.collection_date) or _day(l.created_at), start, end)]
    admitted = [p for p in patients if _in(_day(p.admission_date) or _day(p.created_at), start, end)]

    # --- resistance ---------------------------------------------------------
    first = first_isolates(labs)
    quality = quality_indicators(labs)
    organisms, drugs, values = aggregate(first, organism_names(session))
    rows, alerts = [], []
    for organism in organisms:
        cells = []
        for drug in drugs:
            vals = values[organism][drug]
            n = len(vals)
            cell = {
                "drug": drug, "n": n,
                "s": vals.count("S"), "i": vals.count("I"), "r": vals.count("R"),
                "pct_s": round(100 * vals.count("S") / n) if n else None,
                "pct_r": round(100 * vals.count("R") / n) if n else None,
                "low_n": 0 < n < MIN_RELIABLE_N,
            }
            cells.append(cell)
            if n >= MIN_ALERT_N and cell["pct_r"] >= HIGH_RESISTANCE_PCT:
                alerts.append({"organism": organism, "drug": drug, "pct_r": cell["pct_r"], "n": n,
                               "low_n": n < MIN_RELIABLE_N})
        rows.append({"organism": organism, "cells": cells, "isolates": max((c["n"] for c in cells), default=0)})
    alerts.sort(key=lambda a: (-a["pct_r"], -a["n"]))

    # --- consumption (same engine as the consumption dashboard) -------------
    use_rows = session.exec(select(AntibioticUse)).all()
    activity = session.exec(select(HospitalActivity)).all()
    if user.role != "admin":
        use_rows = [u for u in use_rows if u.hospital in visible_hospitals or u.hospital == user.hospital]
        activity = [a for a in activity if a.hospital in visible_hospitals or a.hospital == user.hospital]
    consumption = summarise(
        use_rows, activity, session.exec(select(Antibiotic)).all(), patients=patients,
        hospital=hospital, from_month=start.isoformat()[:7], to_month=end.isoformat()[:7],
    )
    rates = [m for m in consumption["by_month"] if m["ddd_per_100_patient_days"] is not None]
    pd_total = sum(m["patient_days"] for m in rates)
    access = next((a for a in consumption["aware"] if a["cat"] == "Access"), {"pct": 0})
    reserve = next((a for a in consumption["aware"] if a["cat"] == "Reserve"), {"ddd": 0})

    # --- stewardship process (from patient antibiotic courses) --------------
    drugs_by_name = {d.generic_name.lower(): d for d in session.exec(select(Antibiotic)).all()}
    started = active = reviewed = review_overdue = with_indication = long_courses = 0
    reserve_courses = []
    today = date.today()
    for p in patients:
        for c in p.antibiotic_timeline or []:
            if "id" not in c:
                continue
            s = _day(c.get("start_date"))
            if c.get("status") == "active":
                active += 1
                if _review_state(c) == "overdue":
                    review_overdue += 1
                if s and (today - s).days + 1 > LONG_COURSE_DAYS:
                    long_courses += 1
            if not _in(s, start, end):
                continue
            started += 1
            if c.get("reviews"):
                reviewed += 1
            if (c.get("indication") or "").strip():
                with_indication += 1
            drug = drugs_by_name.get((c.get("drug") or "").lower())
            if drug and drug.aware_category == "Reserve":
                reserve_courses.append({"drug": drug.generic_name, "ward": p.ward or "", "start_date": c.get("start_date", "")[:10]})

    def pct(part: int, whole: int) -> Optional[int]:
        return round(100 * part / whole) if whole else None

    scope = hospital or ("All hospitals" if user.role == "admin" else (user.hospital or "Your hospital"))
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "scope": scope,
        "period": {"from": start.isoformat(), "to": end.isoformat()},
        "workload": {
            "admissions": len(admitted),
            "lab_results": len(labs),
            "first_isolates": quality["first_isolates"],
            "duplicate_isolates": quality["duplicate_isolates"],
        },
        "indicators": indicator_summary(labs),
        "antibiogram": {"drugs": drugs, "rows": rows, "min_reliable_n": MIN_RELIABLE_N},
        "alerts": alerts,
        "alert_rule": f">= {HIGH_RESISTANCE_PCT}% resistant with at least {MIN_ALERT_N} first isolates",
        "consumption": {
            "total_ddd": consumption["total_ddd"],
            "days_of_therapy": consumption["total_days_of_therapy"],
            "episodes": consumption["episodes"],
            "patient_days": pd_total,
            # Pooled over the period: each month's rate weighted by its patient-days.
            "ddd_per_100_patient_days": round(sum(m["ddd_per_100_patient_days"] * m["patient_days"] for m in rates) / pd_total, 2) if pd_total else None,
            "dot_per_100_patient_days": round(sum(m["dot_per_100_patient_days"] * m["patient_days"] for m in rates) / pd_total, 2) if pd_total else None,
            "months_without_patient_days": [m["month"] for m in consumption["by_month"] if m["ddd"] > 0 and not m["patient_days"]],
            "aware": consumption["aware"],
            "access_pct": access["pct"],
            "access_target_pct": 60,
            "reserve_ddd": reserve.get("ddd", 0),
            "top_drugs": consumption["by_drug"][:8],
            "by_unit": consumption["by_unit"][:8],
        },
        "stewardship": {
            "courses_started": started,
            "reviewed_pct": pct(reviewed, started),
            "indication_pct": pct(with_indication, started),
            "active_courses": active,
            "reviews_overdue": review_overdue,
            "courses_over_7_days": long_courses,
            "reserve_courses": reserve_courses,
        },
        "quality": {k: quality[k] for k in (
            "identified_pct", "origin_known_pct", "ast_standard_pct", "invasive_pct", "sir_pct", "dedup_window_days", "method",
        )},
    }


@router.get("/summary")
def report_summary(
    hospital: Optional[str] = Query(None),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """The stewardship report as JSON, for the in-app view."""
    start, end = _resolve_period(from_date, to_date)
    return build_report(session, current_user, hospital, start, end)


@router.get("/monthly")
def monthly_report(
    hospital: Optional[str] = Query(None),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """The same report as a CSV file (no patient identifiers)."""
    start, end = _resolve_period(from_date, to_date)
    r = build_report(session, current_user, hospital, start, end)
    buf = io.StringIO()
    w = csv.writer(buf)
    row = lambda *cells: w.writerow([_safe_cell(c) for c in cells])  # noqa: E731

    row("AMR STEWARDSHIP REPORT")
    row("Scope", r["scope"])
    row("Period", f"{r['period']['from']} to {r['period']['to']}")
    row("Generated (UTC)", r["generated_at"][:19])
    row()
    row("== WORKLOAD ==")
    row("Admissions in period", r["workload"]["admissions"])
    row("Lab results", r["workload"]["lab_results"])
    row("First isolates counted (WHO GLASS)", r["workload"]["first_isolates"])
    row("Repeat isolates excluded", r["workload"]["duplicate_isolates"])
    row()
    row("== RESISTANCE INDICATORS ==")
    row("Indicator", "% resistant", "Resistant", "Tested")
    for ind in r["indicators"].values():
        row(ind["label"], "" if ind["pct"] is None else ind["pct"], ind["resistant"], ind["tested"])
    row()
    row("== HIGH RESISTANCE (" + r["alert_rule"] + ") ==")
    for a in r["alerts"]:
        row(f"{a['organism']} vs {a['drug']}", f"{a['pct_r']}% R", f"n={a['n']}", "n<30" if a["low_n"] else "")
    if not r["alerts"]:
        row("None")
    row()
    row("== ANTIBIOGRAM: % susceptible (n), first isolates ==")
    drugs = r["antibiogram"]["drugs"]
    row("Organism", *drugs)
    for org in r["antibiogram"]["rows"]:
        row(org["organism"], *[
            "" if c["n"] == 0 else f"{c['pct_s']}% ({c['n']}){'*' if c['low_n'] else ''}" for c in org["cells"]
        ])
    row("* fewer than 30 isolates (CLSI M39): interpret with caution")
    row()
    c = r["consumption"]
    row("== ANTIBIOTIC CONSUMPTION (WHO ATC/DDD) ==")
    row("Total DDD", c["total_ddd"])
    row("Days of therapy", c["days_of_therapy"])
    row("Patient-days reported", c["patient_days"])
    row("DDD per 100 patient-days", "" if c["ddd_per_100_patient_days"] is None else c["ddd_per_100_patient_days"])
    row("DOT per 100 patient-days", "" if c["dot_per_100_patient_days"] is None else c["dot_per_100_patient_days"])
    row("Access share (%) / WHO target", c["access_pct"], c["access_target_pct"])
    for a in c["aware"]:
        row(f"AWaRe {a['cat']} (DDD, %)", a["ddd"], a["pct"])
    if c["months_without_patient_days"]:
        row("Months without patient-days (excluded from rates)", "; ".join(c["months_without_patient_days"]))
    row("Top antibiotics", "DDD", "% of DDD", "AWaRe")
    for d in c["top_drugs"]:
        row(d["name"], d["ddd"], d["pct"], d["aware_category"])
    row()
    s = r["stewardship"]
    row("== STEWARDSHIP PROCESS ==")
    row("Courses started in period", s["courses_started"])
    row("Reviewed at least once (%)", "" if s["reviewed_pct"] is None else s["reviewed_pct"])
    row("Indication documented (%)", "" if s["indication_pct"] is None else s["indication_pct"])
    row("Active courses now", s["active_courses"])
    row("Reviews overdue now (>72 h)", s["reviews_overdue"])
    row(f"Active courses longer than {LONG_COURSE_DAYS} days", s["courses_over_7_days"])
    row("Reserve-group courses started", len(s["reserve_courses"]))
    for rc in s["reserve_courses"]:
        row("", rc["drug"], rc["ward"], rc["start_date"])
    row()
    q = r["quality"]
    row("== DATA QUALITY (WHO GLASS) ==")
    for label, key in (
        ("Isolates linked to a patient (%)", "identified_pct"),
        ("Infection origin recorded (%)", "origin_known_pct"),
        ("AST breakpoint standard recorded (%)", "ast_standard_pct"),
        ("Invasive isolates, blood/CSF (%)", "invasive_pct"),
        ("Isolates with S/I/R results (%)", "sir_pct"),
    ):
        row(label, q[key])
    row("First-isolate window (days)", q["dedup_window_days"])

    filename = f"amr-stewardship-report-{r['period']['from']}-to-{r['period']['to']}.csv"
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"},
    )
