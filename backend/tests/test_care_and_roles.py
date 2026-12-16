from datetime import datetime, timedelta, timezone

from tests.conftest import approve


def _register(client, username, role="doctor", hospital="Test Hospital"):
    res = client.post("/api/v1/auth/register", json={
        "username": username, "email": f"{username}@example.org", "password": "password-123",
        "full_name": username.title(), "role": role, "hospital": hospital,
    })
    assert res.status_code == 200, res.text
    return res.json(), {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_unverified_doctor_cannot_read_patients(client):
    body, headers = _register(client, "pending.doc")
    assert body["approval_status"] == "pending"
    res = client.get("/api/v1/patients/", headers=headers)
    assert res.status_code == 403
    assert "verification" in res.json()["detail"]
    approve("pending.doc")
    assert client.get("/api/v1/patients/", headers=headers).status_code == 200


def test_students_never_see_patient_data_or_chat(client):
    body, headers = _register(client, "a.student", role="student")
    assert body["approval_status"] == "approved"
    assert client.get("/api/v1/patients/", headers=headers).status_code == 403
    assert client.get("/api/v1/chat/messages", headers=headers).status_code == 403


def test_chat_history_is_scoped_to_hospital(client, auth_headers):
    from sqlmodel import Session
    import app.db as app_db
    from app.models import ChatMessage

    with Session(app_db.engine) as s:
        s.add(ChatMessage(sender_id=999, sender_name="X", sender_hospital="Other Hospital", message="secret"))
        s.add(ChatMessage(sender_id=998, sender_name="Y", sender_hospital="Test Hospital", message="hello"))
        s.commit()
    msgs = client.get("/api/v1/chat/messages", headers=auth_headers).json()
    texts = {m["message"] for m in msgs}
    assert "hello" in texts and "secret" not in texts


def test_course_lifecycle_and_review(client, auth_headers):
    pid = client.post("/api/v1/patients/", headers=auth_headers, json={
        "name": "Course Patient", "age": 40, "sex": "F", "diagnosis": "Pyelonephritis", "ward": "Medical",
    }).json()["id"]
    started = (datetime.now(timezone.utc) - timedelta(hours=80)).isoformat()
    course = client.post(f"/api/v1/patients/{pid}/courses", headers=auth_headers, json={
        "drug": "Ceftriaxone", "dose": "2 g", "route": "IV", "frequency": "OD", "start_date": started,
    }).json()
    assert course["review_state"] == "overdue"

    due = client.get("/api/v1/patients/reviews/due", headers=auth_headers).json()
    assert any(r["course_id"] == course["id"] for r in due)

    reviewed = client.post(f"/api/v1/patients/{pid}/courses/{course['id']}/review", headers=auth_headers,
                           json={"decision": "iv-to-oral", "note": "Afebrile 48h"}).json()
    assert reviewed["route"] == "PO" and reviewed["review_state"] == "done"

    record = client.get(f"/api/v1/patients/{pid}/record", headers=auth_headers).json()
    assert record["summary"]["active_courses"] == 1
    assert record["courses"][0]["aware"] == "Watch"

    stopped = client.post(f"/api/v1/patients/{pid}/courses/{course['id']}/stop", headers=auth_headers,
                          json={"reason": "completed", "outcome": "cured"}).json()
    assert stopped["status"] == "stopped"

    ep = client.put(f"/api/v1/patients/{pid}/episode", headers=auth_headers,
                    json={"status": "discharged", "outcome_note": "Well"}).json()
    assert ep["status"] == "discharged"


def test_admin_counts_hospitals_from_all_sources(client):
    from sqlmodel import Session, select
    import app.db as app_db
    from app.models import User
    from app.services.auth import create_access_token, hash_password

    with Session(app_db.engine) as s:
        admin = s.exec(select(User).where(User.username == "root.admin")).first()
        if not admin:
            admin = User(username="root.admin", email="root@example.org", hashed_password=hash_password("x" * 10),
                         full_name="Root", role="admin")
            s.add(admin); s.commit(); s.refresh(admin)
        token = create_access_token({"sub": str(admin.id)})
    stats = client.get("/api/v1/admin/dashboard", headers={"Authorization": f"Bearer {token}"}).json()
    assert stats["total_hospitals"] >= 2  # seeded Mulago + Jinja even with one doctor
    assert "pending_verification" in stats
