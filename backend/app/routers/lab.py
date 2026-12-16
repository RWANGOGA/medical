from datetime import date, datetime, timedelta, timezone
from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlmodel import Session, select, or_

from app.db import get_session
from app.models import LabResult, Patient, User
from app.routers.patients import _has_patient_access, _scope_to_hospital
from app.services.auth import get_current_user, require_clinical_user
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

    # Link to an existing patient the caller can access, or create one.
    linked_patient_id = payload.patient_id
    linked_patient = session.get(Patient, linked_patient_id) if linked_patient_id else None
    if linked_patient_id and linked_patient is None:
        linked_patient_id = None
    if linked_patient is not None and not _has_patient_access(linked_patient, current_user):
        raise HTTPException(status_code=403, detail="You do not have access to this patient.")
    if not linked_patient_id and payload.patient_name:
        existing = session.exec(
            _scope_to_hospital(
                select(Patient).where(
                    Patient.name.ilike(payload.patient_name.strip())
                ),
                current_user,
            )
        ).first()
        if existing:
            linked_patient_id = existing.id
        # No match: keep the name on the isolate only. Auto-creating a
        # patient with unknown age and diagnosis polluted the patient list.

    # GLASS / EARS-Net stratification: inherit demographics from the linked
    # patient when the submitter did not provide them on the isolate itself.
    age = payload.age
    if age is None and linked_patient is not None and linked_patient.age:
        age = linked_patient.age
    sex = payload.sex.strip()
    if not sex and linked_patient is not None:
        sex = linked_patient.sex or ""

    collection_date = payload.collection_date or datetime.now(timezone.utc).strftime(
        "%Y-%m-%d"
    )
    result = LabResult(
        patient_name=payload.patient_name,
        organism_id=payload.organism_id,
        specimen=payload.specimen,
        hospital=hospital,
        collection_date=collection_date,
        susceptibility=payload.susceptibility,
        entered_by=current_user.username,
        patient_id=linked_patient_id,
        patient_key=patient_key(linked_patient_id, payload.patient_name, hospital),
        infection_origin=origin,
        ast_standard=payload.ast_standard.strip(),
        age=age,
        sex=sex,
        unit=payload.unit.strip(),
    )

    # GLASS first-isolate rule: repeat isolates from the same patient, pathogen
    # and specimen within a year are retained for clinical review but excluded
    # from resistance percentages.
    candidates = session.exec(
        select(LabResult).where(LabResult.organism_id == payload.organism_id)
    ).all()
    prior = duplicate_of(result, candidates)
    result.is_first_isolate = prior is None
    result.duplicate_of = prior

    session.add(result)
    session.commit()
    session.refresh(result)
    return result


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
    limit: int = 10,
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
