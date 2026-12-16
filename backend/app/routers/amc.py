"""Antimicrobial consumption recording and GLASS-AMC reporting."""

import re
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select, or_

from app.db import get_session
from app.models import Antibiotic, AntibioticUse, HospitalActivity, Patient, User
from app.services.amc import ddd_of, summarise
from app.services.auth import get_current_user, require_clinical_user

router = APIRouter(prefix="/amc", tags=["Antimicrobial Consumption"])

PERIOD_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


class UseCreate(BaseModel):
    antibiotic_id: str
    patient_id: Optional[int] = None
    hospital: str = ""
    unit: str = Field("", max_length=80)
    start_date: str = ""
    end_date: str = ""
    duration_days: int = Field(0, ge=0, le=180)
    daily_dose_mg: Optional[float] = None
    route: str = Field("", max_length=10)
    indication: str = Field("", max_length=200)


class ActivityCreate(BaseModel):
    hospital: str
    period: str = Field(description="YYYY-MM")
    patient_days: int = Field(0, ge=0, le=1_000_000)
    admissions: int = Field(0, ge=0, le=1_000_000)
    population: int = Field(0, ge=0, le=100_000_000)


def _scope_uses(stmt, current_user: User):
    if current_user.role == "admin":
        return stmt
    conditions = []
    if current_user.hospital:
        conditions.append(AntibioticUse.hospital == current_user.hospital)
    if current_user.username:
        conditions.append(AntibioticUse.entered_by == current_user.username)
    if not conditions:
        return stmt.where(AntibioticUse.id == -1)
    return stmt.where(or_(*conditions))


def _assert_hospital(hospital: str, current_user: User) -> None:
    if (
        current_user.role != "admin"
        and current_user.hospital
        and hospital != current_user.hospital
    ):
        raise HTTPException(
            status_code=403, detail="You can only record data for your own hospital."
        )


def _month(value: str) -> bool:
    return bool(PERIOD_RE.match((value or "")[:7]))


def _real_date(value: str, field: str) -> date:
    try:
        parsed = date.fromisoformat((value or "")[:10])
    except ValueError:
        raise HTTPException(status_code=422, detail=f"{field} must be a real date (YYYY-MM-DD).")
    if parsed > date.today() + timedelta(days=1):
        raise HTTPException(status_code=422, detail=f"{field} cannot be in the future.")
    if parsed.year < 2000:
        raise HTTPException(status_code=422, detail=f"{field} is too far in the past.")
    return parsed


@router.post("/use")
def record_use(
    payload: UseCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    drug = session.get(Antibiotic, payload.antibiotic_id)
    if not drug:
        raise HTTPException(status_code=404, detail="Unknown antibiotic.")

    hospital = payload.hospital or current_user.hospital or ""
    _assert_hospital(hospital, current_user)

    start = payload.start_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    start_day = _real_date(start, "start_date")
    start = start_day.isoformat()

    patient_id = payload.patient_id
    if patient_id:
        patient = session.get(Patient, patient_id)
        if not patient:
            raise HTTPException(status_code=404, detail="Unknown patient.")
        _assert_hospital(patient.hospital, current_user)

    days = payload.duration_days
    if days < 0:
        raise HTTPException(status_code=422, detail="duration_days cannot be negative.")
    if days == 0 and payload.end_date:
        end_day = _real_date(payload.end_date, "end_date")
        if end_day < start_day:
            raise HTTPException(status_code=422, detail="end_date is before start_date.")
        days = (end_day - start_day).days + 1
    if days <= 0:
        raise HTTPException(
            status_code=422, detail="Provide duration_days or a valid end_date."
        )
    if days > 180:
        raise HTTPException(status_code=422, detail="An episode cannot be longer than 180 days.")
    if payload.daily_dose_mg is not None and not (0 < payload.daily_dose_mg <= 100_000):
        raise HTTPException(status_code=422, detail="daily_dose_mg must be between 0 and 100 000 mg (100 g).")

    use = AntibioticUse(
        antibiotic_id=payload.antibiotic_id,
        patient_id=patient_id,
        hospital=hospital,
        unit=payload.unit.strip(),
        start_date=start,
        end_date=payload.end_date,
        duration_days=days,
        daily_dose_mg=payload.daily_dose_mg,
        route=payload.route.strip(),
        indication=payload.indication.strip(),
        estimated_ddd=payload.daily_dose_mg is None or not drug.ddd_value_mg,
        entered_by=current_user.username,
    )
    session.add(use)
    session.commit()
    session.refresh(use)
    return use


@router.get("/use")
def list_use(
    limit: int = 50,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    stmt = _scope_uses(
        select(AntibioticUse).order_by(AntibioticUse.id.desc()), current_user
    ).limit(min(max(limit, 1), 200))
    drugs = {d.id: d for d in session.exec(select(Antibiotic)).all()}
    rows = []
    for use in session.exec(stmt).all():
        ddd, estimated = ddd_of(use, drugs)
        drug = drugs.get(use.antibiotic_id)
        rows.append({
            **use.model_dump(),
            "antibiotic_name": drug.generic_name if drug else use.antibiotic_id,
            "aware_category": drug.aware_category if drug else "Unknown",
            "ddd": ddd,
            "estimated_ddd": estimated,
            "can_delete": current_user.role == "admin" or use.entered_by == current_user.username,
        })
    return rows


@router.delete("/use/{use_id}")
def delete_use(
    use_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Remove a mistaken entry. Only the person who entered it, or an admin."""
    use = session.get(AntibioticUse, use_id)
    if not use:
        raise HTTPException(status_code=404, detail="Entry not found.")
    if current_user.role != "admin" and use.entered_by != current_user.username:
        raise HTTPException(status_code=403, detail="You can only delete entries you recorded.")
    session.delete(use)
    session.commit()
    return {"status": "deleted", "id": use_id}


@router.post("/activity")
def record_activity(
    payload: ActivityCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Upsert the monthly patient-day denominator for a facility."""
    hospital = payload.hospital.strip()
    _assert_hospital(hospital, current_user)
    if not hospital or not _month(payload.period) or len(payload.period) != 7:
        raise HTTPException(status_code=422, detail="hospital and YYYY-MM period are required.")
    if payload.period > date.today().isoformat()[:7]:
        raise HTTPException(status_code=422, detail="period cannot be in the future.")
    if payload.patient_days <= 0:
        raise HTTPException(status_code=422, detail="patient_days must be greater than 0.")
    if min(payload.patient_days, payload.admissions, payload.population) < 0:
        raise HTTPException(status_code=422, detail="Counts cannot be negative.")

    existing = session.exec(
        select(HospitalActivity).where(
            HospitalActivity.hospital == hospital,
            HospitalActivity.period == payload.period[:7],
        )
    ).first()
    if existing:
        existing.patient_days = payload.patient_days
        existing.admissions = payload.admissions
        existing.population = payload.population
        existing.entered_by = current_user.username
        activity = existing
    else:
        activity = HospitalActivity(
            hospital=hospital,
            period=payload.period[:7],
            patient_days=payload.patient_days,
            admissions=payload.admissions,
            population=payload.population,
            entered_by=current_user.username,
        )
        session.add(activity)
    session.commit()
    session.refresh(activity)
    return activity


@router.get("/activity")
def list_activity(
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    stmt = select(HospitalActivity)
    if current_user.role != "admin":
        stmt = stmt.where(HospitalActivity.hospital == (current_user.hospital or ""))
    return session.exec(stmt.order_by(HospitalActivity.period.desc())).all()


@router.get("/summary")
def consumption_summary(
    hospital: Optional[str] = None,
    from_month: Optional[str] = None,
    to_month: Optional[str] = None,
    session: Session = Depends(get_session),
):
    """Aggregate consumption from recorded episodes and patient antibiotic
    courses. No patient identifiers are returned."""
    for value in (from_month, to_month):
        if value and not (_month(value) and len(value) == 7):
            raise HTTPException(status_code=422, detail="Months must be YYYY-MM.")
    return summarise(
        session.exec(select(AntibioticUse)).all(),
        session.exec(select(HospitalActivity)).all(),
        session.exec(select(Antibiotic)).all(),
        patients=session.exec(select(Patient)).all(),
        hospital=hospital,
        from_month=from_month,
        to_month=to_month,
    )
