"""The general administrator: created from the environment, protected from other admins."""

import uuid

from sqlmodel import Session, select

from app.core.config import settings
from app.db import engine
from app.models import User
from app.seed import ensure_owner_admin
from tests.test_admin import admin_headers  # noqa: F401


def test_owner_is_created_protected_and_can_sign_in_by_email(client, admin_headers, monkeypatch):
    name = f"owner{uuid.uuid4().hex[:6]}"
    monkeypatch.setattr(settings, "OWNER_ADMIN_USERNAME", name)
    monkeypatch.setattr(settings, "OWNER_ADMIN_EMAIL", f"{name}@example.org")
    monkeypatch.setattr(settings, "OWNER_ADMIN_PASSWORD", "Test-pass-123")
    with Session(engine) as s:
        ensure_owner_admin(s)
        s.commit()
        owner = s.exec(select(User).where(User.username == name)).first()
        assert owner.role == "admin" and owner.approval_status == "approved"
        oid = owner.id

    # Signs in with username or email.
    assert client.post("/api/v1/auth/login", json={"username": name, "password": "Test-pass-123"}).status_code == 200
    res = client.post("/api/v1/auth/login", json={"username": f"{name}@example.org", "password": "Test-pass-123"})
    assert res.status_code == 200
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {res.json()['access_token']}"}).json()
    assert me["is_owner"] is True

    # Another administrator cannot demote, suspend or delete the owner.
    assert client.put(f"/api/v1/admin/users/{oid}", headers=admin_headers, json={"role": "doctor"}).status_code == 403
    assert client.put(f"/api/v1/admin/doctors/{oid}/suspend", headers=admin_headers).status_code == 403
    assert client.delete(f"/api/v1/admin/doctors/{oid}", headers=admin_headers).status_code == 403

    # Re-running start-up re-promotes the owner if someone changed it in the database.
    with Session(engine) as s:
        u = s.get(User, oid); u.role = "doctor"; s.add(u); s.commit()
        ensure_owner_admin(s); s.commit()
        assert s.get(User, oid).role == "admin"


def test_owner_not_created_without_a_strong_password(monkeypatch):
    name = f"weak{uuid.uuid4().hex[:6]}"
    monkeypatch.setattr(settings, "OWNER_ADMIN_USERNAME", name)
    monkeypatch.setattr(settings, "OWNER_ADMIN_PASSWORD", "short")
    with Session(engine) as s:
        ensure_owner_admin(s)
        s.commit()
        assert s.exec(select(User).where(User.username == name)).first() is None
