"""Administrator controls: roles, facilities, protocols, safe deletes, audit."""

import uuid

from tests.conftest import approve
from tests.test_admin import admin_headers  # noqa: F401

A = "/api/v1/admin"


def _staff(client, hospital="Test Hospital", role="nurse"):
    name = f"u{uuid.uuid4().hex[:8]}"
    res = client.post("/api/v1/auth/register", json={
        "username": name, "email": f"{name}@example.org", "password": "password-123",
        "full_name": f"Staff {name}", "role": role, "hospital": hospital, "license_number": "UNMC-1",
    })
    assert res.status_code == 200, res.text
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {res.json()['access_token']}"}).json()
    return me["id"], name


def test_admin_cannot_make_pending_user_admin_and_change_is_audited(client, admin_headers):
    uid, name = _staff(client)
    assert client.put(f"{A}/users/{uid}", headers=admin_headers, json={"role": "admin"}).status_code == 409
    approve(name)
    res = client.put(f"{A}/users/{uid}", headers=admin_headers, json={"role": "pharmacist", "hospital": "  Jinja   Regional Hospital "})
    assert res.status_code == 200 and res.json() == {"id": uid, "role": "pharmacist", "hospital": "Jinja Regional Hospital"}
    actions = [r["action"] for r in client.get("/api/v1/audit/?action=USER_UPDATED", headers=admin_headers).json()]
    assert actions and set(actions) == {"USER_UPDATED"}


def test_facility_merge_moves_everything(client, admin_headers):
    typo = f"Mulgo {uuid.uuid4().hex[:4]}"
    uid, _ = _staff(client, hospital=typo)
    names = [f["name"] for f in client.get(f"{A}/facilities", headers=admin_headers).json()]
    assert typo in names
    res = client.post(f"{A}/facilities/rename", headers=admin_headers, json={"old": typo, "new": "Mulago National Referral Hospital"})
    assert res.status_code == 200 and res.json()["records_updated"] >= 1
    names = [f["name"] for f in client.get(f"{A}/facilities", headers=admin_headers).json()]
    assert typo not in names


def test_protocol_edit_validates_and_changes_cds(client, admin_headers, auth_headers):
    bad = client.put(f"{A}/protocols/ecoli", headers=admin_headers, json={"first_line": ["nitro"], "second_line": ["nitro"]})
    assert bad.status_code == 422
    bad = client.put(f"{A}/protocols/ecoli", headers=admin_headers, json={"first_line": ["unicorn"]})
    assert bad.status_code == 422
    original = next(p for p in client.get(f"{A}/protocols", headers=admin_headers).json() if p["organism_id"] == "shigella")
    ok = client.put(f"{A}/protocols/shigella", headers=admin_headers, json={"first_line": ["azithro"], "second_line": ["cipro", "ceftri"], "reserve": ["merope"]})
    assert ok.status_code == 200, ok.text
    body = client.post("/api/v1/cds/recommend", headers=auth_headers, json={"organism_id": "shigella"}).json()
    assert body["first_line"][0].startswith("Azithromycin")
    client.put(f"{A}/protocols/shigella", headers=admin_headers, json={
        "first_line": [d["id"] for d in original["first_line"]], "second_line": [d["id"] for d in original["second_line"]],
        "reserve": [d["id"] for d in original["reserve"]],
    })
    assert client.put(f"{A}/protocols/shigella", headers=auth_headers, json={"first_line": ["cipro"]}).status_code == 403


def test_deleting_patient_keeps_surveillance_data(client, admin_headers, auth_headers):
    res = client.post("/api/v1/patients/", headers=auth_headers, json={
        "name": f"Delete Me {uuid.uuid4().hex[:5]}", "age": 40, "sex": "Female", "hospital": "Test Hospital", "diagnosis": "UTI",
    })
    assert res.status_code == 200, res.text
    pid = res.json()["id"]
    lab = client.post("/api/v1/lab/results", headers=auth_headers, json={
        "patient_id": pid, "organism_id": "ecoli", "specimen": "Urine", "hospital": "Test Hospital",
        "susceptibility": {"Ceftriaxone": "R"},
    })
    assert lab.status_code == 200, lab.text
    assert client.delete(f"{A}/patients/{pid}", headers=admin_headers).status_code == 200
    remaining = [r for r in client.get("/api/v1/lab/results", headers=admin_headers).json() if r["id"] == lab.json()["id"]]
    assert remaining and remaining[0]["patient_id"] is None


def test_audit_facets_and_paging(client, admin_headers):
    facets = client.get("/api/v1/audit/facets", headers=admin_headers).json()
    assert "actions" in facets and "users" in facets
    first = client.get("/api/v1/audit/?limit=2", headers=admin_headers).json()
    if len(first) == 2:
        older = client.get(f"/api/v1/audit/?limit=2&before_id={first[-1]['id']}", headers=admin_headers).json()
        assert all(r["id"] < first[-1]["id"] for r in older)
