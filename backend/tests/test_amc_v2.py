"""Consumption: route-aware DDD, month allocation, courses as a source."""
from datetime import date

from app.models import Antibiotic, AntibioticUse, HospitalActivity, Patient
from app.services.amc import parse_daily_dose_mg, summarise

BASE = "/api/v1/amc"
DRUGS = [
    Antibiotic(id="amoxi", generic_name="Amoxicillin", aware_category="Access", ddd_value_mg=1000.0),
    Antibiotic(id="cipro", generic_name="Ciprofloxacin", aware_category="Watch", ddd_value_mg=1000.0),
    Antibiotic(id="ceftri", generic_name="Ceftriaxone", aware_category="Watch", ddd_value_mg=2000.0),
]


def use(**kw):
    base = dict(antibiotic_id="amoxi", hospital="H1", start_date="2026-01-30", duration_days=4, daily_dose_mg=None, route="")
    base.update(kw)
    return AntibioticUse(**base)


def test_route_specific_who_ddd_including_2019_update():
    # Amoxicillin oral 1.5 g/day for 2 days = 2 DDD (old table said 3)
    s = summarise([use(daily_dose_mg=1500, duration_days=2, route="PO", start_date="2026-01-05")], [], DRUGS, today=date(2026, 3, 1))
    assert s["total_ddd"] == 2.0
    # Ciprofloxacin IV 800 mg/day = 1 DDD/day; oral 1000 mg = 1 DDD/day
    s = summarise([use(antibiotic_id="cipro", daily_dose_mg=800, duration_days=3, route="IV", start_date="2026-01-05")], [], DRUGS, today=date(2026, 3, 1))
    assert s["total_ddd"] == 3.0


def test_episode_is_split_across_months():
    s = summarise([use()], [], DRUGS, today=date(2026, 3, 1))  # 30 Jan - 2 Feb
    months = {r["month"]: r["ddd"] for r in s["by_month"]}
    assert months == {"2026-01": 2.0, "2026-02": 2.0}
    s = summarise([use()], [], DRUGS, from_month="2026-02", to_month="2026-02", today=date(2026, 3, 1))
    assert s["total_ddd"] == 2.0 and s["episodes"] == 1


def test_rate_uses_only_reporting_facilities():
    uses = [use(start_date="2026-02-01", duration_days=10), use(hospital="H2", start_date="2026-02-01", duration_days=10)]
    act = [HospitalActivity(hospital="H1", period="2026-02", patient_days=1000)]
    s = summarise(uses, act, DRUGS, today=date(2026, 3, 1))
    feb = next(r for r in s["by_month"] if r["month"] == "2026-02")
    assert feb["ddd"] == 20.0
    assert feb["ddd_per_100_patient_days"] == 1.0  # 10 DDD from H1 only / 1000 * 100
    assert feb["dot_per_100_patient_days"] == 1.0


def test_patient_courses_count_as_consumption():
    p = Patient(name="X", age=30, sex="F", hospital="H1", ward="Medical", antibiotic_timeline=[
        {"id": "a", "drug": "Ceftriaxone", "dose": "2 g", "frequency": "once daily", "route": "IV",
         "start_date": "2026-02-01T08:00:00+00:00", "end_date": "2026-02-05T08:00:00+00:00", "status": "stopped"},
        {"date": "2024", "drug": "Ceftriaxone", "outcome": "fail"},  # legacy entry ignored
    ])
    s = summarise([], [], DRUGS, patients=[p], today=date(2026, 3, 1))
    assert s["total_ddd"] == 5.0 and s["sources"]["course"]["episodes"] == 1
    assert s["estimated_episodes"] == 0
    assert s["by_unit"][0]["unit"] == "Medical"


def test_dose_parsing():
    assert parse_daily_dose_mg("500 mg", "TDS") == 1500
    assert parse_daily_dose_mg("1g", "12 hourly") == 2000
    assert parse_daily_dose_mg("2 g", "twice daily") == 4000
    assert parse_daily_dose_mg("15 mg/kg", "OD") is None
    assert parse_daily_dose_mg("2 g", "") is None


def test_validation_and_delete(client, auth_headers):
    bad = [
        {"antibiotic_id": "amoxi", "start_date": "2026-02-31", "duration_days": 3},
        {"antibiotic_id": "amoxi", "start_date": "2099-01-01", "duration_days": 3},
        {"antibiotic_id": "amoxi", "start_date": "2026-01-01", "duration_days": 400},
        {"antibiotic_id": "amoxi", "start_date": "2026-01-01", "duration_days": 3, "daily_dose_mg": 5_000_000},
    ]
    for payload in bad:
        assert client.post(f"{BASE}/use", json=payload, headers=auth_headers).status_code == 422
    assert client.post(f"{BASE}/activity", headers=auth_headers,
                       json={"hospital": "Test Hospital", "period": "2099-01", "patient_days": 10}).status_code == 422

    created = client.post(f"{BASE}/use", headers=auth_headers,
                          json={"antibiotic_id": "amoxi", "start_date": "2026-01-01", "duration_days": 3}).json()
    rows = client.get(f"{BASE}/use", headers=auth_headers).json()
    row = next(r for r in rows if r["id"] == created["id"])
    assert row["antibiotic_name"] == "Amoxicillin" and row["can_delete"] is True
    assert client.delete(f"{BASE}/use/{created['id']}", headers=auth_headers).status_code == 200
    assert client.delete(f"{BASE}/use/{created['id']}", headers=auth_headers).status_code == 404
