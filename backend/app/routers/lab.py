from datetime import date, datetime, timedelta, timezone
from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlmodel import Session, select, or_

from app.db import get_session
from app.models import LabResult, Patient, User
from app.routers.patients import _has_patient_access, _scope_to_hospital
from app.services.auth import get_current_user, require_clinical_user
from app.services.identity import normalise_sex, origin_from_admission, patient_age_on
from app.services.surveillance import (
    ORIGINS,
    ORIGIN_LABELS,
    duplicate_of,
    patient_key,
    quality_indicators,
)

router = APIRouter(prefix="/lab", tags=["Laboratory"])


class LabResultCreate(BaseModel):
    patient_name: str = ""
    organism_id: str
    specimen: str = ""
    hospital: str = ""
    collection_date: str = ""
    susceptibility: Dict[str, str] = {}
    patient_id: Optional[int] = None
    infection_origin: str = Field(
        "unknown",
        description="community, hospital-onset, healthcare-associated or unknown",
    )
    ast_standard: str = Field(
        "", description="Breakpoint standard used, e.g. EUCAST 2025 or CLSI M100 Ed34"
    )
    age: Optional[int] = Field(None, ge=0, le=120, description="Patient age in years")
    sex: str = Field("", description="M, F or other local code")
    unit: str = Field("", description="Ward or service, e.g. ICU, Medical ward")
    lab_number: str = Field("", max_length=40, description="Laboratory accession number")

    @field_validator("susceptibility")
    @classmethod
    def _sir_only(cls, value: Dict[str, str]) -> Dict[str, str]:
        """Keep only S/I/R results; blank entries are untested agents."""
        cleaned = {}
        for drug, result in (value or {}).items():
            result = (result or "").strip().upper()
            if not result:
                continue
            if result not in {"S", "I", "R"}:
                raise ValueError(f"{drug}: result must be S, I or R")
            cleaned[drug.strip()] = result
        if not cleaned:
            raise ValueError("Record at least one S, I or R result")
        return cleaned

    @field_validator("collection_date")
    @classmethod
    def _valid_date(cls, value: str) -> str:
        """ISO date, not in the future (one day of slack for time zones)."""
        if not value:
            return value
        try:
            parsed = date.fromisoformat(value[:10])
        except ValueError:
            raise ValueError("collection_date must be YYYY-MM-DD")
        if parsed > date.today() + timedelta(days=1):
            raise ValueError("collection_date cannot be in the future")
        if parsed.year < 2000:
            raise ValueError("collection_date is too far in the past")
        return parsed.isoformat()


def _scope_lab_results(stmt, current_user: User):
    """Admins see the whole network; clinicians see their hospital and their
    own entries. Patient names and susceptibility data are not public."""
    if current_user.role == "admin":
        return stmt
    conditions = []
    if current_user.hospital:
        conditions.append(LabResult.hospital == current_user.hospital)
    if current_user.username:
        conditions.append(LabResult.entered_by == current_user.username)
    if not conditions:
        return stmt.where(LabResult.id == -1)
    return stmt.where(or_(*conditions))


@router.post("/results")
def create_lab_result(
    payload: LabResultCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    # Default to the caller's hospital, but respect an explicit site.
    hospital = payload.hospital or current_user.hospital or ""

    origin = payload.infection_origin.strip().lower()
    if origin not in ORIGINS:
        raise HTTPException(
            status_code=422,
            detail=f"infection_origin must be one of: {', '.join(sorted(ORIGINS))}",
        )

    # A result is linked to a patient only by an explicit patient_id. Matching
    # by name attached results to the wrong person when two patients shared a
    # name. Name-only results (e.g. referral isolates) are kept for
    # surveillance de-duplication but never attached to a patient record.
    linked_patient = session.get(Patient, payload.patient_id) if payload.patient_id else None
    if payload.patient_id and linked_patient is None:
        raise HTTPException(status_code=404, detail="Patient not found.")
    if linked_patient is not None and not _has_patient_access(linked_patient, current_user):
        raise HTTPException(status_code=403, detail="You do not have access to this patient.")

    collection_date = payload.collection_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    collected = date.fromisoformat(collection_date[:10])

    patient_name = payload.patient_name.strip()
    age = payload.age
    sex = payload.sex.strip()
    unit = payload.unit.strip()
    if linked_patient is not None:
        # The patient record is the source of truth for identity.
        if linked_patient.date_of_birth and collected < date.fromisoformat(linked_patient.date_of_birth[:10]):
            raise HTTPException(status_code=422, detail="Collection date is before the patient's date of birth.")
        hospital = linked_patient.hospital or hospital
        patient_name = linked_patient.name
        age = patient_age_on(linked_patient, collected)
        sex = linked_patient.sex or sex
        unit = unit or linked_patient.ward or ""
        if origin == "unknown":
            origin = origin_from_admission(linked_patient, collected) or origin
    if sex:
        try:
            sex = normalise_sex(sex)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))

    lab_number = payload.lab_number.strip()
    if lab_number and session.exec(
        select(LabResult).where(LabResult.lab_number == lab_number, LabResult.hospital == hospital)
    ).first():
        raise HTTPException(status_code=409, detail=f"Lab number {lab_number} has already been entered at {hospital}.")

    result = LabResult(
        patient_name=patient_name,
        organism_id=payload.organism_id,
        specimen=payload.specimen,
        hospital=hospital,
        collection_date=collection_date,
        susceptibility=payload.susceptibility,
        entered_by=current_user.username,
        patient_id=linked_patient.id if linked_patient else None,
        patient_key=patient_key(linked_patient.id if linked_patient else None, patient_name, hospital),
        infection_origin=origin,
        ast_standard=payload.ast_standard.strip(),
        age=age,
        sex=sex,
        unit=unit,
        lab_number=lab_number,
    )
    session.add(result)
    session.flush()
    _recompute_episode(session, result.patient_key, result.organism_id)
    session.commit()
    session.refresh(result)
    return result


def _recompute_episode(session: Session, key: str, organism_id: str) -> None:
    """Re-apply the GLASS first-isolate rule to one patient and pathogen.

    Needed when a result is back-dated (an older isolate entered later) or
    deleted, otherwise a repeat isolate could stay excluded forever.
    """
    if not key:
        return
    rows = session.exec(
        select(LabResult).where(LabResult.patient_key == key, LabResult.organism_id == organism_id)
    ).all()
    rows.sort(key=lambda r: ((r.collection_date or r.created_at or "")[:10], r.id or 0))
    for i, row in enumerate(rows):
        prior = duplicate_of(row, rows[:i])
        row.is_first_isolate = prior is None
        row.duplicate_of = prior
        session.add(row)


@router.delete("/results/{result_id}")
def delete_lab_result(
    result_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Remove a mistaken result (the person who entered it, or an admin)."""
    result = session.get(LabResult, result_id)
    if not result:
        raise HTTPException(status_code=404, detail="Lab result not found.")
    if current_user.role != "admin" and result.entered_by != current_user.username:
        raise HTTPException(status_code=403, detail="You can only delete results you entered.")
    key, organism = result.patient_key, result.organism_id
    session.delete(result)
    session.flush()
    _recompute_episode(session, key, organism)
    session.commit()
    return {"status": "deleted", "id": result_id}


@router.get("/results")
def list_lab_results(
    limit: int = 50,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    stmt = _scope_lab_results(
        select(LabResult).order_by(LabResult.id.desc()), current_user
    ).limit(limit)
    return session.exec(stmt).all()


@router.get("/recent-results")
def get_recent_results(
    limit: int = Query(10, ge=1, le=50),
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """Get recent lab results with patient info for the home page."""
    stmt = _scope_lab_results(
        select(LabResult).order_by(LabResult.id.desc()), current_user
    ).limit(limit)
    results = session.exec(stmt).all()
    return [
        {
            "id": r.id,
            "patient_id": r.patient_id,
            "patient_name": r.patient_name,
            "organism_id": r.organism_id,
            "specimen": r.specimen,
            "hospital": r.hospital,
            "collection_date": r.collection_date,
            "susceptibility": r.susceptibility,
            "entered_by": r.entered_by,
            "created_at": r.created_at,
            "is_first_isolate": r.is_first_isolate,
            "duplicate_of": r.duplicate_of,
            "infection_origin": r.infection_origin,
            "infection_origin_label": ORIGIN_LABELS.get(
                r.infection_origin, "Not recorded"
            ),
            "ast_standard": r.ast_standard,
            "age": r.age,
            "sex": r.sex,
            "unit": r.unit,
        }
        for r in results
    ]
