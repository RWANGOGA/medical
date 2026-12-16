from fastapi import APIRouter, Depends
from sqlmodel import Session, select
from pydantic import BaseModel, Field

from app.db import get_session
from app.routers.patients import _scope_to_hospital
from app.models import Patient, User
from app.services.auth import get_current_user, require_clinical_user

router = APIRouter(prefix="/search", tags=["Search"])


class SearchRequest(BaseModel):
    query: str = Field(max_length=100)


class PatientMatch(BaseModel):
    id: int
    name: str
    age: int
    sex: str
    hospital: str
    diagnosis: str
    national_id: str
    hospital_number: str = ""
    ward: str = ""
    status: str = ""


class SearchResponse(BaseModel):
    patients: list[PatientMatch]
    duplicate_warning: str | None = None


@router.post("/patients", response_model=SearchResponse)
def search_patients(
    payload: SearchRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    q = " ".join(payload.query.split())
    # Two characters minimum, so one keystroke cannot list every patient.
    if len(q) < 2:
        return SearchResponse(patients=[], duplicate_warning=None)

    # Escape LIKE wildcards so "%" or "_" are matched literally instead of
    # turning the search into "everything".
    escaped = q.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    query_lower = f"%{escaped}%"

    # Same visibility rule as the patient list: own hospital (plus patients
    # the caller registered); administrators see the network.
    statement = _scope_to_hospital(
        select(Patient).where(
            (Patient.name.ilike(query_lower, escape="\\")) |
            (Patient.national_id.ilike(query_lower, escape="\\")) |
            (Patient.hospital_number.ilike(query_lower, escape="\\")) |
            (Patient.diagnosis.ilike(query_lower, escape="\\"))
        ),
        current_user,
    ).order_by(Patient.id.desc()).limit(50)

    patients = session.exec(statement).all()

    # Build duplicate warning if we found matches
    warning = None
    if patients:
        exact_matches = [p for p in patients if p.name.lower() == q.lower()]
        if exact_matches:
            warning = (
                f"Exact name match found with {len(exact_matches)} patient(s). "
                "Please verify before creating a new record."
            )

    return SearchResponse(
        patients=[
            PatientMatch(
                id=p.id,
                name=p.name,
                age=p.age,
                sex=p.sex,
                hospital=p.hospital,
                diagnosis=p.diagnosis,
                national_id=p.national_id or "",
                hospital_number=p.hospital_number or "",
                ward=p.ward or "",
                status=p.status or "",
            )
            for p in patients
        ],
        duplicate_warning=warning,
    )