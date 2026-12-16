from app.models import LabResult
from app.services.indicators import (
    indicator_summary,
    organism_resistance,
    resistance_trends,
    surveillance_alerts,
)


def lab(org, susc, date="2025-03-01", first=True):
    return LabResult(organism_id=org, susceptibility=susc, collection_date=date, is_first_isolate=first)


def test_indicators_use_real_isolates_not_estimates():
    labs = [
        lab("ecoli", {"Ceftriaxone": "R"}),
        lab("ecoli", {"Ceftriaxone": "S"}),
        lab("ecoli", {"Ceftriaxone": "R"}, first=False),  # repeat isolate ignored
        lab("saureus", {"Cefoxitin": "R"}),
        lab("kpneumo", {"Meropenem": "R"}),
        lab("pseudo", {"Meropenem": "R"}),  # not Enterobacterales
    ]
    s = indicator_summary(labs)
    assert s["esbl_ecoli"] == {"label": s["esbl_ecoli"]["label"], "pct": 50, "resistant": 1, "tested": 2}
    assert s["mrsa"]["pct"] == 100 and s["mrsa"]["tested"] == 1
    assert s["cre"]["tested"] == 1 and s["cre"]["resistant"] == 1


def test_no_data_is_none_not_zero():
    s = indicator_summary([lab("ecoli", {"Ampicillin": "R"})])
    assert s["esbl_ecoli"]["pct"] is None
    assert surveillance_alerts([]) == []


def test_trends_by_year_with_denominators():
    rows = resistance_trends([
        lab("ecoli", {"Ceftriaxone": "R"}, "2024-01-02"),
        lab("ecoli", {"Ceftriaxone": "S"}, "2025-01-02"),
    ])
    assert [r["year"] for r in rows] == ["2024", "2025"]
    assert rows[0]["esbl_ecoli"] == 100 and rows[0]["esbl_ecoli_n"] == 1
    assert rows[1]["esbl_ecoli"] == 0 and rows[1]["mrsa"] is None


def test_organism_resistance_and_alerts():
    labs = [lab("kpneumo", {"Meropenem": "R", "Amikacin": "S"})]
    assert organism_resistance(labs)["kpneumo"]["pct_r"] == 50
    assert surveillance_alerts(labs)[0]["indicator"] == "cre"


def test_endpoints(client):
    assert client.get("/api/v1/dashboard/trends").status_code == 200
    assert client.get("/api/v1/dashboard/indicators").status_code == 200
    assert client.get("/api/v1/dashboard/organism-resistance").status_code == 200
    orgs = client.get("/api/v1/dashboard/organisms-public").json()
    assert "local" in orgs[0]
