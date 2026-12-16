from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from sqlmodel import Session, select

from app.db import get_session
from app.models import AuditLog, User
from app.services.auth import get_current_user

router = APIRouter(prefix="/audit", tags=["Audit Log"])


def _scoped(stmt, user: User):
    # Clinicians only need their own trail; administrators can audit the whole
    # system. Patient identifiers in details must not leak across hospitals.
    return stmt if user.role == "admin" else stmt.where(AuditLog.user_id == user.id)


@router.get("/", response_model=List[AuditLog])
def list_audit_logs(
    limit: int = Query(100, ge=1, le=500),
    before_id: Optional[int] = Query(None, ge=1, description="Return entries older than this id (paging)"),
    action: Optional[str] = Query(None, max_length=60),
    username: Optional[str] = Query(None, max_length=80),
    from_date: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    to_date: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    stmt = _scoped(select(AuditLog), current_user)
    if before_id:
        stmt = stmt.where(AuditLog.id < before_id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if username:
        stmt = stmt.where(AuditLog.username == username)
    if from_date:
        stmt = stmt.where(AuditLog.timestamp >= from_date)
    if to_date:
        stmt = stmt.where(AuditLog.timestamp < to_date + "T99")
    return session.exec(stmt.order_by(AuditLog.id.desc()).limit(limit)).all()


@router.get("/facets")
def audit_facets(session: Session = Depends(get_session), current_user: User = Depends(get_current_user)):
    """Distinct actions and people, for the filter drop-downs."""
    rows = session.exec(_scoped(select(AuditLog.action, AuditLog.username), current_user)).all()
    return {
        "actions": sorted({a for a, _ in rows if a}),
        "users": sorted({u for _, u in rows if u}),
    }
