from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.db import get_session
from app.models import (
    Antibiotic, AntibioticUse, AuditLog, DoctorProfile, HospitalActivity, LabResult, Organism, Patient,
    Publication, PublicationView, TreatmentProtocol, User,
)
from app.services.audit import log_action
from app.services.auth import get_current_user

router = APIRouter(prefix="/admin", tags=["Admin"])

STAFF_ROLES = ["doctor", "nurse", "pharmacist", "lab_attendant", "student"]
ALL_ROLES = STAFF_ROLES + ["admin"]


def is_owner(user: User) -> bool:
    """The general administrator configured on the server."""
    from app.core.config import settings

    return bool(settings.OWNER_ADMIN_USERNAME) and (user.username or "").lower() == settings.OWNER_ADMIN_USERNAME.lower()


def _protect_owner(target: User, actor: User, action: str) -> None:
    if is_owner(target) and target.id != actor.id:
        raise HTTPException(status_code=403, detail=f"The general administrator cannot be {action} by another account.")


def _like(text: str) -> str:
    """LIKE pattern with the user's text matched literally."""
    t = text.strip().lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{t}%"



def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """Middleware to require admin role."""
    if current_user.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Admin access required. You do not have permission to perform this action."
        )
    return current_user


@router.get("/dashboard")
def admin_dashboard(
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Admin dashboard statistics."""
    total_doctors = session.exec(
        select(User).where(User.role.in_(STAFF_ROLES))
    ).all()
    total_patients = session.exec(select(Patient)).all()
    active_doctors = [d for d in total_doctors if d.is_active]
    
    hospitals = (
        {d.hospital for d in total_doctors}
        | {p.hospital for p in total_patients}
        | {l.hospital for l in session.exec(select(LabResult)).all()}
    )
    hospitals.discard("")
    hospitals.discard(None)
    return {
        "total_doctors": len(total_doctors),
        "active_doctors": len(active_doctors),
        "suspended_doctors": len(total_doctors) - len(active_doctors),
        "pending_verification": sum((d.approval_status or "approved") == "pending" for d in total_doctors),
        "total_patients": len(total_patients),
        "admitted_patients": sum((p.status or "admitted") == "admitted" for p in total_patients),
        "total_lab_results": len(session.exec(select(LabResult)).all()),
        "total_hospitals": len(hospitals),
    }


@router.get("/doctors")
def list_all_doctors(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    search: Optional[str] = None,
    status: Optional[str] = None,  # active, suspended, all
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """List staff with filtering and pagination. Administrators are included
    (except in the pending list) so they can be managed too."""
    query = select(User).where(User.role.in_(ALL_ROLES))

    if search:
        pattern = _like(search)
        query = query.where(
            User.full_name.ilike(pattern, escape="\\") |
            User.username.ilike(pattern, escape="\\") |
            User.hospital.ilike(pattern, escape="\\")
        )

    if status == "active":
        query = query.where(User.is_active == True, User.approval_status != "pending")  # noqa: E712
    elif status == "suspended":
        query = query.where(User.is_active == False)
    elif status == "pending":
        query = query.where(User.approval_status == "pending")
    
    # Order by most recent
    query = query.order_by(User.id.desc()).offset((page - 1) * limit).limit(limit)
    
    doctors = session.exec(query).all()
    
    return {
        "doctors": [
            {
                "id": d.id,
                "username": d.username,
                "full_name": d.full_name,
                "email": d.email,
                "role": d.role,
                "hospital": d.hospital,
                "specialization": d.specialization,
                "is_active": d.is_active,
                "approval_status": d.approval_status or "approved",
                "license_number": d.license_number or "",
                "created_at": d.created_at,
                "is_owner": is_owner(d),
            }
            for d in doctors
        ],
        "page": page,
        "limit": limit,
    }


@router.put("/doctors/{doctor_id}/approve")
def approve_staff(
    doctor_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Verify a self-registered clinician so they can access patient data."""
    user = session.get(User, doctor_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.approval_status = "approved"
    session.add(user)
    log_action(session, "STAFF_APPROVED", details=f"{user.username} ({user.role}, {user.hospital or 'no facility'}, licence {user.license_number or 'none'})")
    session.commit()
    return {"status": "approved", "doctor_id": doctor_id}


@router.put("/doctors/{doctor_id}/reject")
def reject_staff(
    doctor_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    user = session.get(User, doctor_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.role == "admin":
        raise HTTPException(status_code=403, detail="Cannot reject an administrator")
    _protect_owner(user, admin, "rejected")
    user.approval_status = "rejected"
    session.add(user)
    log_action(session, "STAFF_REJECTED", details=user.username)
    session.commit()
    return {"status": "rejected", "doctor_id": doctor_id}


@router.put("/doctors/{doctor_id}/suspend")
def suspend_doctor(
    doctor_id: int,
    reason: str = "",
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Suspend a doctor account."""
    doctor = session.get(User, doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found")
    _protect_owner(doctor, admin, "suspended")
    if doctor.role == "admin":
        raise HTTPException(status_code=403, detail="Cannot suspend another admin")
    if doctor.id == admin.id:
        raise HTTPException(status_code=403, detail="Cannot suspend your own account")
    
    doctor.is_active = False
    session.add(doctor)
    log_action(session, "STAFF_SUSPENDED", details=f"{doctor.username}: {reason.strip()[:200] or 'no reason given'}")
    session.commit()

    return {"status": "suspended", "doctor_id": doctor_id, "reason": reason}


@router.put("/doctors/{doctor_id}/activate")
def activate_doctor(
    doctor_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Reactivate a suspended doctor account."""
    doctor = session.get(User, doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found")
    
    doctor.is_active = True
    session.add(doctor)
    log_action(session, "STAFF_REACTIVATED", details=doctor.username)
    session.commit()
    
    return {"status": "activated", "doctor_id": doctor_id}


@router.delete("/doctors/{doctor_id}")
def delete_doctor(
    doctor_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Permanently delete a doctor account."""
    doctor = session.get(User, doctor_id)
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found")
    _protect_owner(doctor, admin, "deleted")
    if doctor.role == "admin":
        raise HTTPException(status_code=403, detail="Cannot delete another admin")
    if doctor.id == admin.id:
        raise HTTPException(status_code=403, detail="Cannot delete your own account")
    if session.exec(select(Publication).where(Publication.author_id == doctor.id)).first():
        raise HTTPException(status_code=409, detail="This person authored publications. Suspend the account instead.")

    # Rows that only make sense with the account go with it; clinical records
    # they entered stay (they are stored by username, not by foreign key).
    for view in session.exec(select(PublicationView).where(PublicationView.user_id == doctor.id)).all():
        session.delete(view)
    for profile in session.exec(select(DoctorProfile).where(DoctorProfile.user_id == doctor.id)).all():
        session.delete(profile)
    log_action(session, "STAFF_DELETED", details=f"{doctor.username} ({doctor.role}, {doctor.hospital})")
    session.delete(doctor)
    session.commit()
    
    return {"status": "deleted", "doctor_id": doctor_id}


@router.get("/patients")
def admin_list_patients(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    search: Optional[str] = None,
    hospital: Optional[str] = None,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """List all patients with filtering (admin view)."""
    from app.models import Patient
    
    query = select(Patient)
    
    if search:
        pattern = _like(search)
        query = query.where(
            Patient.name.ilike(pattern, escape="\\") |
            Patient.national_id.ilike(pattern, escape="\\") |
            Patient.hospital_number.ilike(pattern, escape="\\") |
            Patient.diagnosis.ilike(pattern, escape="\\")
        )
    
    if hospital:
        query = query.where(Patient.hospital == hospital)
    
    query = query.order_by(Patient.id.desc()).offset((page - 1) * limit).limit(limit)
    patients = session.exec(query).all()
    
    return {
        "patients": [
            {
                "id": p.id,
                "name": p.name,
                "age": p.age,
                "sex": p.sex,
                "hospital": p.hospital,
                "diagnosis": p.diagnosis,
                "entered_by": p.entered_by,
                "created_at": p.created_at,
            }
            for p in patients
        ],
        "page": page,
        "limit": limit,
    }


@router.delete("/patients/{patient_id}")
def admin_delete_patient(
    patient_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Delete a patient record (admin only)."""
    from app.models import Patient
    
    patient = session.get(Patient, patient_id)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    # Keep the surveillance data: isolates and antibiotic use stay (they still
    # count, de-duplicated by patient_key) but lose the link to the person.
    for lab in session.exec(select(LabResult).where(LabResult.patient_id == patient_id)).all():
        lab.patient_id = None
        lab.patient_name = ""
        session.add(lab)
    for use in session.exec(select(AntibioticUse).where(AntibioticUse.patient_id == patient_id)).all():
        use.patient_id = None
        session.add(use)
    log_action(session, "PATIENT_DELETED", patient_id=patient_id, details=f"record #{patient_id} at {patient.hospital}")
    session.delete(patient)
    session.commit()
    
    return {"status": "deleted", "patient_id": patient_id}


class UserUpdate(BaseModel):
    role: Optional[Literal["student", "doctor", "nurse", "pharmacist", "lab_attendant", "admin"]] = None
    hospital: Optional[str] = Field(default=None, max_length=120)


def _apply_user_update(session: Session, admin: User, user: User, update: UserUpdate) -> User:
    changes = []
    if update.role and update.role != user.role:
        _protect_owner(user, admin, "demoted")
        if user.id == admin.id:
            raise HTTPException(status_code=403, detail="You cannot change your own role.")
        if update.role == "admin" and ((user.approval_status or "approved") != "approved" or not user.is_active):
            raise HTTPException(status_code=409, detail="Only an approved, active account can be made an administrator.")
        changes.append(f"role {user.role} -> {update.role}")
        user.role = update.role
    if update.hospital is not None:
        hospital = " ".join(update.hospital.split())
        if hospital != (user.hospital or ""):
            changes.append(f"facility '{user.hospital}' -> '{hospital}'")
            user.hospital = hospital
    if changes:
        session.add(user)
        log_action(session, "USER_UPDATED", details=f"{user.username}: " + "; ".join(changes))
        session.commit()
        session.refresh(user)
    return user


@router.put("/users/{user_id}")
def update_user(
    user_id: int,
    payload: UserUpdate,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Change a person's role and/or facility (the facility decides which patients they see)."""
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user = _apply_user_update(session, admin, user, payload)
    return {"id": user.id, "role": user.role, "hospital": user.hospital}


@router.put("/users/{user_id}/role")
def change_user_role(
    user_id: int,
    new_role: str,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Older clients: change a user's role only."""
    if new_role not in ALL_ROLES:
        raise HTTPException(status_code=400, detail="Invalid role")
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == admin.id and new_role != "admin":
        raise HTTPException(status_code=403, detail="You cannot remove your own administrator role.")
    user = _apply_user_update(session, admin, user, UserUpdate(role=new_role))
    return {"status": "updated", "user_id": user_id, "new_role": user.role}


# --- Facilities ------------------------------------------------------------

FACILITY_TABLES = (User, Patient, LabResult, AntibioticUse, HospitalActivity)


@router.get("/facilities")
def list_facilities(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    """Every facility name in use, with what is recorded under it.

    Facility names are typed at registration, so the same hospital can appear
    under two spellings; staff then only see half of its patients. This list
    lets an administrator spot and merge such duplicates.
    """
    rows: dict[str, dict] = {}

    def row(name: str) -> dict:
        return rows.setdefault(name, {"name": name, "staff": 0, "pending_staff": 0, "patients": 0, "admitted": 0,
                                      "lab_results": 0, "antibiotic_entries": 0, "patient_day_months": 0, "last_activity": ""})

    def touch(r: dict, ts: str) -> None:
        if ts and ts[:10] > r["last_activity"]:
            r["last_activity"] = ts[:10]

    for u in session.exec(select(User)).all():
        if u.hospital and u.role != "admin":
            r = row(u.hospital)
            r["staff"] += 1
            r["pending_staff"] += (u.approval_status or "approved") == "pending"
    for p in session.exec(select(Patient)).all():
        if p.hospital:
            r = row(p.hospital); r["patients"] += 1
            r["admitted"] += (p.status or "admitted") == "admitted"
            touch(r, p.created_at)
    for l in session.exec(select(LabResult)).all():
        if l.hospital:
            r = row(l.hospital); r["lab_results"] += 1; touch(r, l.created_at)
    for u in session.exec(select(AntibioticUse)).all():
        if u.hospital:
            r = row(u.hospital); r["antibiotic_entries"] += 1; touch(r, u.created_at)
    for a in session.exec(select(HospitalActivity)).all():
        if a.hospital:
            row(a.hospital)["patient_day_months"] += 1
    return sorted(rows.values(), key=lambda r: (-(r["patients"] + r["lab_results"]), r["name"]))


class FacilityRename(BaseModel):
    old: str = Field(min_length=1, max_length=120)
    new: str = Field(min_length=2, max_length=120)


@router.post("/facilities/rename")
def rename_facility(payload: FacilityRename, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    """Rename a facility everywhere, or merge it into another existing name."""
    old, new = payload.old, " ".join(payload.new.split())
    if old == new:
        raise HTTPException(status_code=422, detail="Choose a different name.")
    changed = 0
    for model in FACILITY_TABLES:
        for obj in session.exec(select(model).where(model.hospital == old)).all():
            obj.hospital = new
            session.add(obj)
            changed += 1
    if not changed:
        raise HTTPException(status_code=404, detail="No records use that facility name.")
    log_action(session, "FACILITY_RENAMED", details=f"'{old}' -> '{new}' ({changed} records)")
    session.commit()
    # Patient-days reported under both names for one month are added together.
    _merge_activity(session, new)
    return {"old": old, "new": new, "records_updated": changed}


def _merge_activity(session: Session, hospital: str) -> None:
    """After a merge, add up patient-days reported twice for one month."""
    by_month: dict[str, HospitalActivity] = {}
    for a in session.exec(select(HospitalActivity).where(HospitalActivity.hospital == hospital)).all():
        keep = by_month.get(a.period)
        if keep is None:
            by_month[a.period] = a
            continue
        keep.patient_days += a.patient_days
        keep.admissions += a.admissions
        keep.population = max(keep.population, a.population)
        session.add(keep)
        session.delete(a)
    session.commit()


# --- Treatment protocols used by decision support ---------------------------

class ProtocolUpdate(BaseModel):
    first_line: list[str] = Field(default_factory=list, max_length=10)
    second_line: list[str] = Field(default_factory=list, max_length=10)
    reserve: list[str] = Field(default_factory=list, max_length=10)
    duration: str = Field(default="", max_length=300)
    monitoring: list[str] = Field(default_factory=list, max_length=10)


def _present_protocol(p: TreatmentProtocol, names: dict[str, str], drugs: dict[str, Antibiotic]) -> dict:
    tier = lambda ids: [{"id": i, "name": drugs[i].generic_name if i in drugs else i, "aware": drugs[i].aware_category if i in drugs else ""} for i in ids]  # noqa: E731
    return {
        "organism_id": p.organism_id, "organism": names.get(p.organism_id, p.organism_id),
        "first_line": tier(p.first_line), "second_line": tier(p.second_line), "reserve": tier(p.reserve),
        "duration": p.duration, "monitoring": p.monitoring,
    }


@router.get("/protocols")
def list_protocols(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    names = {o.id: o.name for o in session.exec(select(Organism)).all()}
    drugs = {d.id: d for d in session.exec(select(Antibiotic)).all()}
    rows = session.exec(select(TreatmentProtocol)).all()
    return sorted((_present_protocol(p, names, drugs) for p in rows), key=lambda r: r["organism"])


@router.put("/protocols/{organism_id}")
def update_protocol(organism_id: str, payload: ProtocolUpdate, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    """Let the stewardship team adapt the decision-support order to the local antibiogram."""
    protocol = session.exec(select(TreatmentProtocol).where(TreatmentProtocol.organism_id == organism_id)).first()
    if not protocol:
        raise HTTPException(status_code=404, detail="No protocol for this organism.")
    drugs = {d.id: d for d in session.exec(select(Antibiotic)).all()}
    tiers = [payload.first_line, payload.second_line, payload.reserve]
    every = [d for t in tiers for d in t]
    unknown = [d for d in every if d not in drugs]
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unknown antibiotic: {', '.join(unknown)}")
    if len(every) != len(set(every)):
        raise HTTPException(status_code=422, detail="An antibiotic can be in only one tier.")
    if not payload.first_line:
        raise HTTPException(status_code=422, detail="Choose at least one first-line antibiotic.")
    before = f"{protocol.first_line}/{protocol.second_line}/{protocol.reserve}"
    protocol.first_line, protocol.second_line, protocol.reserve = payload.first_line, payload.second_line, payload.reserve
    if payload.duration.strip():
        protocol.duration = payload.duration.strip()
    if payload.monitoring:
        protocol.monitoring = [m.strip()[:200] for m in payload.monitoring if m.strip()]
    session.add(protocol)
    log_action(session, "PROTOCOL_UPDATED", details=f"{organism_id}: {before} -> {payload.first_line}/{payload.second_line}/{payload.reserve}")
    session.commit()
    names = {o.id: o.name for o in session.exec(select(Organism)).all()}
    return _present_protocol(protocol, names, drugs)
