from fastapi import APIRouter, Depends, HTTPException, Query
from sqlmodel import Session, select, or_
from datetime import date
from pydantic import BaseModel, Field, field_validator, model_validator
from app.services.identity import age_on, normalise_sex, parse_past_date
from typing import Optional, List
from datetime import datetime

from app.db import get_session
from app.models import Patient, User
from app.services.auth import get_current_user, require_clinical_user

router = APIRouter(prefix="/patients", tags=["Patients"])


def _has_patient_access(patient: Patient, current_user: User) -> bool:
    """Admins see the whole network. Clinicians see their own hospital plus
    records they personally entered (covers cross-site referrals)."""
    if current_user.role == "admin":
        return True
    if current_user.hospital and patient.hospital == current_user.hospital:
        return True
    return bool(current_user.username) and patient.entered_by == current_user.username


def _scope_to_hospital(stmt, current_user: User):
    if current_user.role == "admin":
        return stmt
    conditions = []
    if current_user.hospital:
        conditions.append(Patient.hospital == current_user.hospital)
    if current_user.username:
        conditions.append(Patient.entered_by == current_user.username)
    if not conditions:
        # No hospital and no username: never fall back to the whole network.
        return stmt.where(Patient.id == -1)
    return stmt.where(or_(*conditions))


def _require_patient_access(patient: Patient, current_user: User) -> None:
    if not _has_patient_access(patient, current_user):
        raise HTTPException(
            status_code=403,
            detail="You do not have access to patients from another hospital.",
        )


# ============================================================
# REQUEST / RESPONSE MODELS
# ============================================================

class _IdentityRules(BaseModel):
    """Validation shared by create and update."""

    @field_validator("sex", check_fields=False)
    @classmethod
    def _sex(cls, v):
        return None if v is None else normalise_sex(v)

    @field_validator("date_of_birth", check_fields=False)
    @classmethod
    def _dob(cls, v):
        if v is None or v == "":
            return v
        return parse_past_date(v, "date_of_birth").isoformat()

    @field_validator("admission_date", check_fields=False)
    @classmethod
    def _admitted(cls, v):
        if v is None or v == "":
            return v
        return parse_past_date(v, "admission_date", earliest=2000).isoformat()

    @field_validator("name", check_fields=False)
    @classmethod
    def _name(cls, v):
        if v is None:
            return v
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("name is too short")
        return v

    @model_validator(mode="after")
    def _dob_age(self):
        """Age is derived from date of birth when both are given."""
        dob = getattr(self, "date_of_birth", None)
        if dob:
            setattr(self, "age", age_on(date.fromisoformat(dob), date.today()))
        admitted = getattr(self, "admission_date", None)
        if dob and admitted and admitted < dob:
            raise ValueError("admission_date is before date_of_birth")
        return self


class PatientCreate(_IdentityRules):
    name: str = Field(min_length=2, max_length=120)
    national_id: Optional[str] = ""
    hospital: Optional[str] = ""
    age: int = Field(ge=0, le=120)
    sex: str = "M"
    weight_kg: Optional[float] = None
    pregnancy_status: Optional[str] = "Not pregnant"
    allergies: List[str] = []
    renal_function: Optional[str] = "Normal"
    liver_function: Optional[str] = "Normal"
    immunocompromised: bool = False
    diagnosis: str
    infection_site: Optional[str] = ""
    culture_results: Optional[str] = ""
    antibiotic_timeline: List[dict] = []
    ward: Optional[str] = ""
    date_of_birth: Optional[str] = ""
    hospital_number: Optional[str] = Field("", max_length=40)
    admission_date: Optional[str] = ""


class PatientUpdate(_IdentityRules):
    name: Optional[str] = None
    national_id: Optional[str] = None
    hospital: Optional[str] = None
    age: Optional[int] = None
    sex: Optional[str] = None
    weight_kg: Optional[float] = None
    pregnancy_status: Optional[str] = None
    allergies: Optional[List[str]] = None
    renal_function: Optional[str] = None
    liver_function: Optional[str] = None
    immunocompromised: Optional[bool] = None
    diagnosis: Optional[str] = None
    infection_site: Optional[str] = None
    culture_results: Optional[str] = None
    antibiotic_timeline: Optional[List[dict]] = None
    ward: Optional[str] = None
    status: Optional[str] = None
    outcome_note: Optional[str] = None
    date_of_birth: Optional[str] = None
    hospital_number: Optional[str] = Field(None, max_length=40)
    admission_date: Optional[str] = None


class DuplicateCheckRequest(BaseModel):
    name: str
    age: Optional[int] = None
    sex: Optional[str] = None
    national_id: Optional[str] = ""
    hospital_number: Optional[str] = ""
    date_of_birth: Optional[str] = ""


class DuplicateMatch(BaseModel):
    id: int
    name: str
    age: int
    sex: str
    hospital: str
    national_id: str
    risk: str  # "high" or "medium"


class DuplicateCheckResponse(BaseModel):
    is_duplicate: bool
    risk_level: str  # "none" | "medium" | "high"
    matches: List[DuplicateMatch]


# ============================================================
# ENDPOINTS
# ============================================================

@router.get("/", response_model=List[Patient])
def list_patients(
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    """List patients for the current hospital, most recently added first."""
    stmt = _scope_to_hospital(select(Patient).order_by(Patient.id.desc()), current_user)
    return session.exec(stmt).all()


@router.get("/{patient_id}", response_model=Patient)
def get_patient(
    patient_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    patient = session.get(Patient, patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    _require_patient_access(patient, current_user)
    return patient


@router.post("/", response_model=Patient)
def create_patient(
    payload: PatientCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    # Default to the clinician's hospital, but allow an explicit site for
    # cross-site referrals and retrospective surveillance entry.
    hospital = payload.hospital or current_user.hospital or ""

    patient = Patient(
        name=payload.name,
        national_id=payload.national_id or "",
        hospital=hospital,
        age=payload.age,
        sex=payload.sex,
        weight_kg=payload.weight_kg,
        pregnancy_status=payload.pregnancy_status,
        allergies=payload.allergies,
        renal_function=payload.renal_function,
        liver_function=payload.liver_function,
        immunocompromised=payload.immunocompromised,
        ward=payload.ward or "",
        date_of_birth=payload.date_of_birth or "",
        hospital_number=(payload.hospital_number or "").strip(),
        admission_date=payload.admission_date or "",
        diagnosis=payload.diagnosis,
        infection_site=payload.infection_site or "",
        culture_results=payload.culture_results or "",
        antibiotic_timeline=payload.antibiotic_timeline,
        entered_by=current_user.username,
    )
    session.add(patient)
    session.commit()
    session.refresh(patient)
    return patient


@router.put("/{patient_id}", response_model=Patient)
def update_patient(
    patient_id: int,
    payload: PatientUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    patient = session.get(Patient, patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    _require_patient_access(patient, current_user)

    # Apply only the fields that were provided
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(patient, field, value)

    session.add(patient)
    session.commit()
    session.refresh(patient)
    return patient


@router.post("/check-duplicate", response_model=DuplicateCheckResponse)
def check_duplicate(
    payload: DuplicateCheckRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    name = (payload.name or "").strip().lower()
    if not name:
        return DuplicateCheckResponse(is_duplicate=False, risk_level="none", matches=[])

    # Find candidates by similar name OR same national ID, within the caller's
    # hospital unless they are an administrator.
    candidates = list(session.exec(
        _scope_to_hospital(
            select(Patient).where(Patient.name.ilike(f"%{name}%")), current_user
        )
    ).all())

    if payload.national_id:
        for p in session.exec(
            _scope_to_hospital(
                select(Patient).where(Patient.national_id == payload.national_id),
                current_user,
            )
        ).all():
            if p.id not in [c.id for c in candidates]:
                candidates.append(p)

    if payload.hospital_number:
        for p in session.exec(
            _scope_to_hospital(
                select(Patient).where(Patient.hospital_number == payload.hospital_number.strip()),
                current_user,
            )
        ).all():
            if p.id not in [c.id for c in candidates]:
                candidates.append(p)

    def _sex(v):
        try:
            return normalise_sex(v)
        except ValueError:
            return (v or "").lower()

    risk_level = "none"
    matches = []

    for p in candidates:
        p_name = (p.name or "").strip().lower()
        same_name = p_name == name
        same_age = payload.age is not None and p.age == payload.age
        same_sex = _sex(p.sex) == _sex(payload.sex)
        same_id = (
            bool(payload.national_id)
            and (p.national_id or "").lower() == payload.national_id.lower()
        ) or (
            bool(payload.hospital_number)
            and (p.hospital_number or "").lower() == payload.hospital_number.strip().lower()
            and (p.hospital == current_user.hospital or current_user.role == "admin")
        )
        same_dob = bool(payload.date_of_birth) and (p.date_of_birth or "") == payload.date_of_birth[:10]

        # HIGH = same national ID / hospital number, or same name + DOB, or
        # same name + age + sex (almost certainly the same person)
        if same_id or (same_name and same_dob) or (same_name and same_age and same_sex):
            risk = "high"
        # MEDIUM = same or overlapping name (possibly the same person)
        elif same_name or name in p_name or p_name in name:
            risk = "medium"
        else:
            continue

        if risk == "high":
            risk_level = "high"
        elif risk == "medium" and risk_level != "high":
            risk_level = "medium"

        matches.append(DuplicateMatch(
            id=p.id,
            name=p.name,
            age=p.age,
            sex=p.sex,
            hospital=p.hospital,
            national_id=p.national_id or "",
            risk=risk,
        ))

    return DuplicateCheckResponse(
        is_duplicate=len(matches) > 0,
        risk_level=risk_level,
        matches=matches,
    )


@router.delete("/{patient_id}")
def delete_patient(
    patient_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    patient = session.get(Patient, patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    _require_patient_access(patient, current_user)
    session.delete(patient)
    session.commit()
    return {"status": "deleted"}