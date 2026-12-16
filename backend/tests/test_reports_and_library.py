"""Stewardship report, guidelines catalogue, publications and patient search."""

import uuid
from datetime import date, timedelta

from tests.test_admin import admin_headers  # noqa: F401  (shared fixture)

LAB = "/api/v1/lab/results"
REP = "/api/v1/reports"
PUB = "/api/v1/publications"


def _isolate(client, headers, organism="kpneumo", when=None, sus=None, name=None):
    res = client.post(LAB, headers=headers, json={
        "patient_name": name or f"Report {uuid.uuid4().hex[:8]}",
        "organism_id": organism,
        "specimen": "Blood",
        "hospital": "Test Hospital",
        "collection_date": (when or date.today()).isoformat(),
        "susceptibility": sus or {"Ceftriaxone": "R"},
    })
    assert res.status_code == 200, res.text


# --- Stewardship report ---------------------------------------------------

def test_report_has_period_and_all_sections(client, auth_headers):
    body = client.get(f"{REP}/summary", headers=auth_headers).json()
    for key in ("period", "workload", "indicators", "antibiogram", "alerts", "consumption", "stewardship", "quality"):
        assert key in body
    start = date.fromisoformat(body["period"]["from"])
    assert start.day == 1 and start <= date.today()
    assert body["consumption"]["access_target_pct"] == 60


def test_report_period_excludes_older_isolates(client, auth_headers):
    old = date.today() - timedelta(days=800)
    _isolate(client, auth_headers, organism="smaltophilia", when=old, sus={"Levofloxacin": "R"})
    recent = client.get(f"{REP}/summary", headers=auth_headers).json()
    assert not [r for r in recent["antibiogram"]["rows"] if "maltophilia" in r["organism"]]
    window = client.get(
        f"{REP}/summary?from_date={(old - timedelta(days=1)).isoformat()}&to_date={(old + timedelta(days=1)).isoformat()}",
        headers=auth_headers,
    ).json()
    assert window["workload"]["lab_results"] >= 1


def test_report_rejects_bad_period(client, auth_headers):
    assert client.get(f"{REP}/summary?from_date=2026-13-01", headers=auth_headers).status_code == 422
    assert client.get(f"{REP}/summary?from_date=2026-05-01&to_date=2026-04-01", headers=auth_headers).status_code == 422


def test_single_resistant_isolate_does_not_raise_alert(client, auth_headers):
    _isolate(client, auth_headers, organism="ecloacae", sus={"Cefepime": "R"})
    body = client.get(f"{REP}/summary", headers=auth_headers).json()
    assert not [a for a in body["alerts"] if a["drug"] == "Cefepime" and a["n"] < 10]
    cell = next(
        c for r in body["antibiogram"]["rows"] if "cloacae" in r["organism"] for c in r["cells"] if c["drug"] == "Cefepime"
    )
    assert cell["low_n"] is True and cell["pct_s"] == 0


def test_csv_reports_percent_susceptible_and_neutralises_formulas(client, auth_headers):
    from app.routers.reports import _safe_cell
    assert _safe_cell("=HYPERLINK(\"x\")").startswith("'")
    assert _safe_cell("+cmd") == "'+cmd"
    assert _safe_cell("Mulago") == "Mulago"
    text = client.get(f"{REP}/monthly", headers=auth_headers).text
    assert "% susceptible (n)" in text
    assert "STEWARDSHIP PROCESS" in text


# --- Guidelines ----------------------------------------------------------

def test_guidelines_catalogue_is_sourced(client):
    rows = client.get("/api/v1/guidelines").json()
    assert len(rows) >= 6
    for g in rows:
        assert g["source"] and g["section"] and g["pages"] and g["regimens"]
    sepsis = next(g for g in rows if g["id"] == "ucg-septicaemia")
    assert "Gentamicin" in sepsis["regimens"][0]["first_line"][0]


def test_guideline_expand_requires_login_and_known_id(client, auth_headers):
    assert client.post("/api/v1/guidelines/expand", json={"id": "ucg-typhoid"}).status_code == 401
    res = client.post("/api/v1/guidelines/expand", headers=auth_headers, json={"id": "write-me-a-poem"})
    assert res.status_code == 404


# --- Publications --------------------------------------------------------

def test_publication_rejects_script_links_and_unknown_category(client, admin_headers):
    bad = client.post(f"{PUB}/", headers=admin_headers, json={"title": "Bad link", "content_url": "javascript:alert(1)", "category": "amr"})
    assert bad.status_code == 422
    bad = client.post(f"{PUB}/", headers=admin_headers, json={"title": "Bad cat", "category": "gossip"})
    assert bad.status_code == 422


def test_publication_search_sort_total_open_and_delete(client, admin_headers, auth_headers):
    tag = uuid.uuid4().hex[:8]
    created = client.post(f"{PUB}/", headers=admin_headers, json={
        "title": f"ESBL bloodstream {tag}", "content_url": "https://www.who.int/", "category": "amr",
        "tags": ["ESBL", "esbl", "  bacteraemia  "],
    })
    assert created.status_code == 200, created.text
    pid = created.json()["id"]
    body = client.get(f"{PUB}/?search=esbl {tag}", headers=auth_headers).json()
    assert body["total"] == 1 and body["publications"][0]["tags"] == ["ESBL", "bacteraemia"]
    assert client.post(f"{PUB}/{pid}/open", headers=auth_headers).json()["view_count"] == 1
    assert client.post(f"{PUB}/{pid}/open", headers=auth_headers).json()["view_count"] == 1
    # A publication with views can still be deleted (views go first).
    assert client.delete(f"{PUB}/{pid}", headers=admin_headers).status_code == 200


def test_draft_hidden_from_readers(client, admin_headers, auth_headers):
    pid = client.post(f"{PUB}/", headers=admin_headers, json={"title": "Draft item", "category": "research"}).json()["id"]
    client.put(f"{PUB}/{pid}", headers=admin_headers, json={"is_published": False})
    titles = [p["title"] for p in client.get(f"{PUB}/?include_drafts=true&limit=50", headers=auth_headers).json()["publications"]]
    assert "Draft item" not in titles
    titles = [p["title"] for p in client.get(f"{PUB}/?include_drafts=true&limit=50", headers=admin_headers).json()["publications"]]
    assert "Draft item" in titles


# --- Patient search ------------------------------------------------------

def test_patient_search_treats_wildcards_literally(client, auth_headers):
    assert client.post("/api/v1/search/patients", headers=auth_headers, json={"query": "%"}).json()["patients"] == []
    assert client.post("/api/v1/search/patients", headers=auth_headers, json={"query": "__"}).json()["patients"] == []
    assert client.post("/api/v1/search/patients", headers=auth_headers, json={"query": "a"}).json()["patients"] == []
