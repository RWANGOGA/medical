"""Patient identity, lab linking loopholes and first-isolate recompute."""
from datetime import date, timedelta

LAB = "/api/v1/lab/results"


def _patient(client, headers, **kw):
    body = {"name": f"Identity {kw.pop('tag', 'x')}", "age": 30, "sex": "female", "diagnosis": "UTI",
            "hospital": "Test Hospital", **kw}
    res = client.post("/api/v1/patients/", json=body, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_dob_drives_age_and_sex_is_normalised(client, auth_headers):
    p = _patient(client, auth_headers, tag="dob", date_of_birth="1990-06-15", age=1)
    assert p["sex"] == "Female"
    assert p["age"] >= 36 and p["date_of_birth"] == "1990-06-15"


def test_identity_validation(client, auth_headers):
    base = {"name": "Bad Data", "age": 30, "sex": "F", "diagnosis": "x"}
    for extra in ({"date_of_birth": "2099-01-01"}, {"date_of_birth": "1990-02-31"}, {"sex": "Q"},
                  {"date_of_birth": "2000-01-01", "admission_date": "1999-01-01"}):
        assert client.post("/api/v1/patients/", json={**base, **extra}, headers=auth_headers).status_code == 422


def test_duplicate_check_uses_hospital_number(client, auth_headers):
    _patient(client, auth_headers, tag="hn", hospital_number="IP-77821")
    res = client.post("/api/v1/patients/check-duplicate", headers=auth_headers,
                      json={"name": "Completely Different", "hospital_number": "IP-77821"}).json()
    assert res["risk_level"] == "high"


def test_lab_uses_patient_age_at_collection_and_admission_origin(client, auth_headers):
    admitted = (date.today() - timedelta(days=10)).isoformat()
    p = _patient(client, auth_headers, tag="adm", date_of_birth="2000-01-01", admission_date=admitted, ward="ICU")
    collected = (date.today() - timedelta(days=2)).isoformat()
    r = client.post(LAB, headers=auth_headers, json={
        "patient_id": p["id"], "organism_id": "kpneumo", "specimen": "Blood", "collection_date": collected,
        "susceptibility": {"Meropenem": "R"}, "age": 99, "sex": "M",
    }).json()
    assert r["sex"] == "Female" and r["age"] != 99
    assert r["infection_origin"] == "hospital-onset"
    assert r["unit"] == "ICU"


def test_lab_number_cannot_be_entered_twice(client, auth_headers):
    p = _patient(client, auth_headers, tag="labno")
    body = {"patient_id": p["id"], "organism_id": "ecoli", "specimen": "Urine", "susceptibility": {"Ceftriaxone": "S"}, "lab_number": "MIC-2026-0042"}
    assert client.post(LAB, json=body, headers=auth_headers).status_code == 200
    assert client.post(LAB, json=body, headers=auth_headers).status_code == 409


def test_backdated_isolate_and_delete_recompute_first_isolate(client, auth_headers):
    p = _patient(client, auth_headers, tag="recompute")
    base = {"patient_id": p["id"], "organism_id": "saureus", "specimen": "Wound swab", "susceptibility": {"Cefoxitin": "R"}}
    later = client.post(LAB, json={**base, "collection_date": "2026-03-10"}, headers=auth_headers).json()
    earlier = client.post(LAB, json={**base, "collection_date": "2026-03-01"}, headers=auth_headers).json()
    assert earlier["is_first_isolate"] is True
    rows = {r["id"]: r for r in client.get(LAB, headers=auth_headers, params={"limit": 200}).json()}
    assert rows[later["id"]]["is_first_isolate"] is False  # back-dated isolate became the first

    assert client.delete(f"{LAB}/{earlier['id']}", headers=auth_headers).status_code == 200
    rows = {r["id"]: r for r in client.get(LAB, headers=auth_headers, params={"limit": 200}).json()}
    assert rows[later["id"]]["is_first_isolate"] is True


def test_patient_search_is_scoped_and_finds_hospital_number(client, auth_headers):
    from sqlmodel import Session
    import app.db as app_db
    from app.models import Patient

    with Session(app_db.engine) as s:
        s.add(Patient(name="Hidden Elsewhere", age=40, sex="Male", hospital="Other Facility", diagnosis="x", entered_by="someone"))
        s.commit()
    _patient(client, auth_headers, tag="searchable", hospital_number="IP-SEARCH-1")
    found = client.post("/api/v1/search/patients", json={"query": "Hidden Elsewhere"}, headers=auth_headers).json()
    assert found["patients"] == []
    found = client.post("/api/v1/search/patients", json={"query": "IP-SEARCH-1"}, headers=auth_headers).json()
    assert len(found["patients"]) == 1
