from datetime import datetime, timedelta, timezone
from typing import Optional

from jose import JWTError, jwt
from passlib.context import CryptContext
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlmodel import Session

from app.core.config import settings
from app.db import get_session
from app.models import User
from app.services.audit import set_audit_user

# Read from environment so the real secret never lives in code/GitHub
SECRET_KEY = settings.JWT_SECRET
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = settings.ACCESS_TOKEN_EXPIRE_MINUTES

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
# auto_error=False so we control the 401 message cleanly
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


async def get_current_user(
    token: Optional[str] = Depends(oauth2_scheme),
    session: Session = Depends(get_session),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not token:
        raise credentials_exception
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        sub = payload.get("sub")
        if sub is None:
            raise credentials_exception
        user_id = int(sub)
    except (JWTError, ValueError):
        raise credentials_exception

    user = session.get(User, user_id)
    if user is None:
        raise credentials_exception

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been suspended. Contact an administrator.",
        )

    # Let the audit trail know WHO is performing the action.
    # Must happen in the request (event-loop) context so sync endpoints
    # running in threadpool workers inherit it via their copied context.
    set_audit_user(user)
    return user


async def get_optional_user(
    token: Optional[str] = Depends(oauth2_scheme),
    session: Session = Depends(get_session),
) -> Optional[User]:
    """Identify the caller when a token is present, but never reject them.

    Used by endpoints that serve both the public surveillance view and the
    signed-in view (for example, the hospital filter).
    """
    if not token:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        sub = payload.get("sub")
        if sub is None:
            return None
        user_id = int(sub)
    except (JWTError, ValueError):
        return None

    user = session.get(User, user_id)
    if user is None or not user.is_active:
        return None

    set_audit_user(user)
    return user

# Roles that may see identifiable patient data and the clinical discussion.
CLINICAL_ROLES = {"doctor", "nurse", "pharmacist", "lab_attendant", "admin"}


async def require_clinical_user(current_user: User = Depends(get_current_user)) -> User:
    """Verified clinical staff only (students and unverified accounts are refused)."""
    if current_user.role == "admin":
        return current_user
    if current_user.role not in CLINICAL_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This area is limited to verified clinical staff.",
        )
    if (current_user.approval_status or "approved") != "approved":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account is awaiting verification by an administrator.",
        )
    return current_user


def is_verified_clinician(user: User) -> bool:
    return user.role == "admin" or (
        user.role in CLINICAL_ROLES and (user.approval_status or "approved") == "approved"
    )
