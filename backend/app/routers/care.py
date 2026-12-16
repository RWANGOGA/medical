"""Patient care record: lab results, antibiotic courses and stewardship review.

Antibiotic courses live in ``Patient.antibiotic_timeline`` (JSON) so no new
table is needed. Each course carries a stable ``id`` and its own review log.
Older free-form timeline entries (``{"date", "drug", "outcome", "note"}``) are
returned unchanged with ``legacy: true`` so historic records still display.
"""

from datetime import datetime, timedelta, timezone
from typing import Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm.attributes import flag_modified
from sqlmodel import Session, select

from app.db import get_session
from app.models import Antibiotic, LabResult, Patient, User
from app.routers.lab import _scope_lab_results
from app.routers.patients import _require_patient_access
from app.services.antibiogram import organism_name, organism_names
from app.services.auth import require_clinical_user

router = APIRouter(prefix="/patients", tags=["Patient care"])

# WHO and UCG stewardship practice: review every empirical course at 48-72h.
REVIEW_DUE_HOURS = 48
REVIEW_OVERDUE_HOURS = 72

PATIENT_STATUSES = {"admitted", "discharged", "transferred", "died"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(ts: str) -> Optional[datetime]:
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _review_state(course: dict) -> str:
    """'none' | 'due' | 'overdue' | 'done' for active courses."""
    if course.get("status") != "active":
        return "none"
    if course.get("reviews"):
        return "done"
    started = _parse(course.get("start_date", ""))
    if not started:
        return "none"
    hours = (_now() - started).total_seconds() / 3600
    if hours >= REVIEW_OVERDUE_HOURS:
        return "overdue"
    if hours >= REVIEW_DUE_HOURS:
        return "due"
    return "none"


def _present(course: dict) -> dict:
    if "id" not in course:
        return {**course, "legacy": True}
    started = _parse(course.get("start_date", ""))
    ended = _parse(course.get("end_date", "")) if course.get("end_date") else None
    days = None
    if started:
        days = max(1, ((ended or _now()) - started).days + 1)
    return {**course, "days_on_therapy": days, "review_state": _review_state(course)}


def _get_patient(session: Session, patient_id: int, user: User) -> Patient:
    patient = session.get(Patient, patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    _require_patient_access(patient, user)
    return patient


def _find_course(patient: Patient, course_id: str) -> dict:
    for course in patient.antibiotic_timeline or []:
        if course.get("id") == course_id:
            return course
    raise HTTPException(status_code=404, detail="Antibiotic course not found")


def _save(session: Session, patient: Patient) -> None:
    flag_modified(patient, "antibiotic_timeline")
    session.add(patient)
    session.commit()
    session.refresh(patient)


class CourseCreate(BaseModel):
    drug: str = Field(min_length=2, max_length=80)
    dose: str = Field(default="", max_length=40)
    route: Literal["PO", "IV", "IM", "Other"] = "IV"
    frequency: str = Field(default="", max_length=40)
    indication: str = Field(default="", max_length=200)
    therapy_type: Literal["empirical", "targeted", "prophylaxis"] = "empirical"
    start_date: Optional[str] = None
    planned_days: Optional[int] = Field(default=None, ge=1, le=90)


class CourseReview(BaseModel):
    decision: Literal["continue", "de-escalate", "escalate", "iv-to-oral", "stop"]
    note: str = Field(default="", max_length=500)
    new_drug: Optional[str] = Field(default=None, max_length=80)


class CourseStop(BaseModel):
    reason: Literal["completed", "no-infection", "adverse-event", "switched", "failure", "other"]
    outcome: Literal["cured", "improved", "failed", "unknown"] = "unknown"
    note: str = Field(default="", max_length=500)


class EpisodeUpdate(BaseModel):
    status: Literal["admitted", "discharged", "transferred", "died"]
    outcome_note: str = Field(default="", max_length=500)


@router.get("/{patient_id}/record")
def patient_record(
    patient_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Everything a clinician needs on one screen."""
    patient = _get_patient(session, patient_id, current_user)

    labs = session.exec(
        _scope_lab_results(select(LabResult), current_user).where(LabResult.patient_id == patient.id)
    ).all()
    names = organism_names(session)
    lab_rows = sorted(
        (
            {
                "id": lab.id,
                "organism_id": lab.organism_id,
                "organism": organism_name(lab.organism_id, names),
                "specimen": lab.specimen,
                "collection_date": lab.collection_date or lab.created_at[:10],
                "susceptibility": lab.susceptibility,
                "is_first_isolate": lab.is_first_isolate,
                "infection_origin": lab.infection_origin,
                "unit": lab.unit,
            }
            for lab in labs
        ),
        key=lambda row: row["collection_date"],
        reverse=True,
    )

    aware = {a.generic_name.lower(): a.aware_category for a in session.exec(select(Antibiotic)).all()}
    courses = []
    for course in patient.antibiotic_timeline or []:
        row = _present(course)
        row["aware"] = aware.get((course.get("drug") or "").lower(), "")
        courses.append(row)
    courses.sort(key=lambda c: (c.get("status") != "active", c.get("start_date") or c.get("date") or ""), reverse=False)

    # Flag active drugs that the latest isolate is resistant to.
    resistant = {
        drug.lower()
        for lab in lab_rows[:1]
        for drug, value in (lab["susceptibility"] or {}).items()
        if value == "R"
    }
    for course in courses:
        course["mismatch"] = (
            course.get("status") == "active"
            and (course.get("drug") or "").lower() in resistant
        )

    active = [c for c in courses if c.get("status") == "active"]
    return {
        "patient": patient,
        "labs": lab_rows,
        "courses": courses,
        "summary": {
            "active_courses": len(active),
            "reviews_due": sum(c["review_state"] in {"due", "overdue"} for c in active),
            "mismatches": sum(bool(c["mismatch"]) for c in active),
            "isolates": len(lab_rows),
        },
    }


@router.post("/{patient_id}/courses")
def start_course(
    patient_id: int,
    payload: CourseCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    patient = _get_patient(session, patient_id, current_user)
    start = payload.start_date or _now().isoformat()
    if not _parse(start):
        raise HTTPException(status_code=422, detail="start_date must be an ISO date")
    course = {
        "id": uuid4().hex[:12],
        **payload.model_dump(exclude={"start_date"}),
        "start_date": start,
        "status": "active",
        "prescribed_by": current_user.full_name or current_user.username,
        "reviews": [],
    }
    patient.antibiotic_timeline = [*(patient.antibiotic_timeline or []), course]
    _save(session, patient)
    return _present(course)


@router.post("/{patient_id}/courses/{course_id}/review")
def review_course(
    patient_id: int,
    course_id: str,
    payload: CourseReview,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Record the 48-72h antibiotic time-out decision."""
    patient = _get_patient(session, patient_id, current_user)
    course = _find_course(patient, course_id)
    if course.get("status") != "active":
        raise HTTPException(status_code=400, detail="Only active courses can be reviewed")
    course.setdefault("reviews", []).append({
        "at": _now().isoformat(),
        "by": current_user.full_name or current_user.username,
        **payload.model_dump(),
    })
    if payload.decision == "stop":
        course.update(status="stopped", end_date=_now().isoformat(), stop_reason="review", outcome="unknown")
    elif payload.decision == "iv-to-oral":
        course["route"] = "PO"
    elif payload.decision in {"de-escalate", "escalate"} and payload.new_drug:
        course.update(status="stopped", end_date=_now().isoformat(), stop_reason="switched")
        patient.antibiotic_timeline = [
            *patient.antibiotic_timeline,
            {
                "id": uuid4().hex[:12],
                "drug": payload.new_drug,
                "dose": "", "route": course.get("route", "IV"), "frequency": "",
                "indication": course.get("indication", ""),
                "therapy_type": "targeted",
                "planned_days": None,
                "start_date": _now().isoformat(),
                "status": "active",
                "prescribed_by": current_user.full_name or current_user.username,
                "reviews": [],
                "replaces": course_id,
            },
        ]
    _save(session, patient)
    return _present(_find_course(patient, course_id))


@router.post("/{patient_id}/courses/{course_id}/stop")
def stop_course(
    patient_id: int,
    course_id: str,
    payload: CourseStop,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    patient = _get_patient(session, patient_id, current_user)
    course = _find_course(patient, course_id)
    if course.get("status") != "active":
        raise HTTPException(status_code=400, detail="Course is already stopped")
    course.update(
        status="stopped",
        end_date=_now().isoformat(),
        stop_reason=payload.reason,
        outcome=payload.outcome,
        stop_note=payload.note,
    )
    _save(session, patient)
    return _present(course)


@router.put("/{patient_id}/episode")
def update_episode(
    patient_id: int,
    payload: EpisodeUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Discharge, transfer or record death; active courses are closed."""
    patient = _get_patient(session, patient_id, current_user)
    patient.status = payload.status
    patient.outcome_note = payload.outcome_note
    if payload.status != "admitted":
        for course in patient.antibiotic_timeline or []:
            if course.get("status") == "active":
                course.update(status="stopped", end_date=_now().isoformat(), stop_reason=payload.status)
        flag_modified(patient, "antibiotic_timeline")
    session.add(patient)
    session.commit()
    session.refresh(patient)
    return patient


@router.get("/reviews/due")
def reviews_due(
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Active courses awaiting the 48-72h review, for the clinician home screen."""
    from app.routers.patients import _scope_to_hospital

    rows = []
    for patient in session.exec(_scope_to_hospital(select(Patient), current_user)).all():
        for course in patient.antibiotic_timeline or []:
            state = _review_state(course) if "id" in course else "none"
            if state in {"due", "overdue"}:
                rows.append({
                    "patient_id": patient.id,
                    "patient_name": patient.name,
                    "ward": patient.ward,
                    "course_id": course["id"],
                    "drug": course.get("drug"),
                    "start_date": course.get("start_date"),
                    "review_state": state,
                })
    return sorted(rows, key=lambda r: r["start_date"] or "")
