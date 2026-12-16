from typing import Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlmodel import Session, select
from collections import defaultdict

from app.db import get_session
from app.models import Antibiotic, Patient, Organism, LabResult, User
from app.services.antibiogram import aggregate, first_isolates, modal_value, organism_name, organism_names
from app.services.indicators import indicator_summary, organism_resistance, resistance_trends, surveillance_alerts
from app.services.auth import get_current_user, get_optional_user
from app.services.surveillance import quality_indicators
from app.services.stratification import stratify

PUBLIC_MIN_CELL = 5

router = APIRouter(prefix="/dashboard", tags=["Surveillance Dashboard"])


class AntibiogramData(BaseModel):
    organisms: list[str]
    drugs: list[str]
    grid: list[list[str]]


class AwReSummary(BaseModel):
    cat: str
    count: int


@router.get("/hospitals", response_model=list[str])
def get_hospitals(
    filter_by_doctor: bool = Query(False, description="Filter hospitals to only the current user's hospital"),
    session: Session = Depends(get_session),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """Distinct hospitals for the multi-hospital filter.

    Hospital names are public surveillance metadata, so the list works without
    signing in. Asking for only the caller's hospital requires a token.
    """
    if filter_by_doctor:
        return [current_user.hospital] if current_user and current_user.hospital else []

    hospitals = set()
    for p in session.exec(select(Patient)).all():
        if p.hospital:
            hospitals.add(p.hospital)
    for lr in session.exec(select(LabResult)).all():
        if lr.hospital:
            hospitals.add(lr.hospital)
    return sorted(hospitals)


@router.get("/doctor-hospital", response_model=dict)
def get_doctor_hospital(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Get the current doctor's hospital."""
    return {"hospital": current_user.hospital or ""}


@router.get("/aware", response_model=list[AwReSummary])
def get_aware(session: Session = Depends(get_session)):
    antibiotics = session.exec(select(Antibiotic)).all()
    counts = defaultdict(int)
    for abx in antibiotics:
        counts[abx.aware_category] += 1
    return [
        AwReSummary(cat="Access", count=counts.get("Access", 0)),
        AwReSummary(cat="Watch", count=counts.get("Watch", 0)),
        AwReSummary(cat="Reserve", count=counts.get("Reserve", 0)),
    ]


def _scoped_labs(session: Session, hospital: Optional[str]) -> list[LabResult]:
    labs = session.exec(select(LabResult)).all()
    if hospital:
        labs = [l for l in labs if l.hospital == hospital]
    return labs


@router.get("/public-stats")
def public_stats(session: Session = Depends(get_session)):
    """Headline numbers for the landing page. Counts only, nothing identifying."""
    from app.data.guidelines import GUIDELINES

    labs = session.exec(select(LabResult)).all()
    first = first_isolates(labs)
    facilities = {l.hospital for l in labs if l.hospital}
    return {
        "first_isolates": len(first),
        "facilities_reporting": len(facilities),
        "organisms": len({l.organism_id for l in first}),
        "antibiotics": len(session.exec(select(Antibiotic)).all()),
        "guidelines": len(GUIDELINES),
    }


@router.get("/alerts")
def get_alerts(hospital: Optional[str] = Query(None), session: Session = Depends(get_session)):
    """Resistance alerts computed from first isolates (aggregate counts only)."""
    return surveillance_alerts(_scoped_labs(session, hospital))


@router.get("/indicators")
def get_indicators(hospital: Optional[str] = Query(None), session: Session = Depends(get_session)):
    """Headline GLASS-style indicators with numerators and denominators."""
    return indicator_summary(_scoped_labs(session, hospital))


@router.get("/trends")
def get_trends(hospital: Optional[str] = Query(None), session: Session = Depends(get_session)):
    """Yearly indicator values from lab isolates; ``None`` where nothing was tested."""
    return resistance_trends(_scoped_labs(session, hospital))


@router.get("/organism-resistance")
def get_organism_resistance(hospital: Optional[str] = Query(None), session: Session = Depends(get_session)):
    """Local %R per organism from first isolates, with isolate counts."""
    names = organism_names(session)
    stats = organism_resistance(_scoped_labs(session, hospital))
    rows = [
        {"id": oid, "name": organism_name(oid, names), **values}
        for oid, values in stats.items()
    ]
    return sorted(rows, key=lambda r: (-(r["pct_r"] or 0), r["name"]))


@router.get("/antibiogram", response_model=AntibiogramData)
def get_antibiogram(
    hospital: Optional[str] = Query(None),
    include_duplicates: bool = Query(False, description="Include repeat isolates (not recommended)"),
    session: Session = Depends(get_session),
):
    """Live antibiogram aggregated from lab results.

    Only the first isolate of each patient/pathogen/specimen episode is counted
    by default (WHO GLASS). The organism and drug panels are derived from the
    data so new priority pathogens appear without a code change.
    """
    lab_results = session.exec(select(LabResult)).all()
    if hospital:
        lab_results = [l for l in lab_results if l.hospital == hospital]
    if not include_duplicates:
        lab_results = first_isolates(lab_results)

    organisms, drugs, values = aggregate(lab_results, organism_names(session))
    grid = [
        [modal_value(values[organism][drug]) for drug in drugs]
        for organism in organisms
    ]
    return AntibiogramData(organisms=organisms, drugs=drugs, grid=grid)


@router.get("/surveillance-quality")
def get_surveillance_quality(
    hospital: Optional[str] = Query(None),
    session: Session = Depends(get_session),
):
    """GLASS/WHONET-style data-quality indicators (counts only, no patient data)."""
    lab_results = session.exec(select(LabResult)).all()
    if hospital:
        lab_results = [l for l in lab_results if l.hospital == hospital]
    return quality_indicators(lab_results)


# --- PUBLIC ENDPOINTS ---

@router.get("/organisms-public", response_model=list)
def get_organisms_public(session: Session = Depends(get_session)):
    """Organism reference data plus local resistance from recorded isolates.

    ``resistance_rate`` is a published global estimate kept as reference;
    ``local`` is computed from this deployment's lab results.
    """
    local = organism_resistance(session.exec(select(LabResult)).all())
    out = []
    for organism in session.exec(select(Organism)).all():
        row = organism.model_dump()
        row["local"] = local.get(organism.id, {"isolates": 0, "tests": 0, "resistant": 0, "pct_r": None})
        out.append(row)
    return out


@router.get("/antibiotics-public", response_model=list)
def get_antibiotics_public(session: Session = Depends(get_session)):
    return session.exec(select(Antibiotic)).all()


@router.get("/guidelines-public", response_model=list)
def get_guidelines_public():
    """Kept for older app builds; the catalogue now lives in /guidelines."""
    from app.data.guidelines import legacy_summary
    return legacy_summary()


@router.get("/mechanisms")
def get_mechanisms():
    return {
        "esbl": {"name": "Extended-Spectrum Beta-Lactamase (ESBL)", "molecular": "Plasmid-encoded enzymes (e.g., CTX-M, TEM, SHV variants) hydrolyze the beta-lactam ring of penicillins, cephalosporins, and monobactams.", "significance": "Renders 3rd-generation cephalosporins unreliable even when routine susceptibility appears borderline.", "affected": ["Ceftriaxone", "Cefotaxime", "Ceftazidime", "Aztreonam"], "stillEffective": ["Meropenem", "Ertapenem", "Piperacillin-tazobactam (variable)"], "detection": "Double-disc synergy test; automated MIC systems with ESBL confirmatory panel.", "alternatives": "Carbapenems remain first-line for serious ESBL infections."},
        "carbapenemase": {"name": "Carbapenemase Production (KPC / NDM / OXA-48)", "molecular": "Enzymes that hydrolyze carbapenems in addition to penicillins and cephalosporins; often plasmid-borne and transferable.", "significance": "Defines carbapenem-resistant Enterobacterales (CRE) — associated with high mortality and limited oral options.", "affected": ["Meropenem", "Imipenem", "Ertapenem"], "stillEffective": ["Ceftazidime-avibactam (KPC/OXA-48)", "Colistin", "Tigecycline (non-urinary)"], "detection": "Modified carbapenem inactivation method (mCIM); PCR for blaKPC/blaNDM/blaOXA-48.", "alternatives": "Novel beta-lactam/beta-lactamase inhibitor combinations guided by enzyme type; ID consult recommended."},
        "fq-target": {"name": "Fluoroquinolone Target Modification", "molecular": "Point mutations in gyrA/parC (topoisomerase genes) reduce quinolone binding affinity.", "significance": "Common cause of ciprofloxacin/levofloxacin treatment failure in E. coli UTI.", "affected": ["Ciprofloxacin", "Levofloxacin"], "stillEffective": ["Nitrofurantoin (uncomplicated UTI)", "Beta-lactams if susceptible", "Carbapenems"], "detection": "Standard disc diffusion / MIC testing.", "alternatives": "Avoid empiric fluoroquinolones where local resistance exceeds ~20%."},
        "mrsa": {"name": "Methicillin Resistance (mecA-mediated)", "molecular": "mecA gene encodes altered penicillin-binding protein PBP2a with low affinity for beta-lactams.", "significance": "Confers resistance to all beta-lactams except newer anti-MRSA cephalosporins (ceftaroline).", "affected": ["Oxacillin", "Cefazolin", "All penicillins"], "stillEffective": ["Vancomycin", "Linezolid", "Ceftaroline", "Clindamycin (if D-test negative)"], "detection": "Cefoxitin disc screen; PCR for mecA/mecC.", "alternatives": "Vancomycin remains first-line for invasive MRSA disease."},
        "efflux": {"name": "Efflux Pump Overexpression", "molecular": "Upregulated multidrug efflux systems (e.g., MexAB-OprM in Pseudomonas) actively export antibiotics before they reach their target.", "significance": "Contributes to intrinsic and acquired multidrug resistance, often across unrelated drug classes.", "affected": ["Fluoroquinolones", "Beta-lactams", "Tetracyclines"], "stillEffective": ["Colistin", "Combination therapy guided by susceptibility"], "detection": "Phenotypic testing with efflux pump inhibitors (research setting); inferred from resistance pattern.", "alternatives": "Combination regimens; avoid monotherapy in high-risk infection."},
        "ampc": {"name": "AmpC Beta-Lactamase (chromosomal/inducible)", "molecular": "Chromosomally encoded cephalosporinase, inducible or stably derepressed, hydrolyzes cephalosporins and cephamycins.", "significance": "Can cause treatment failure during therapy even if initial susceptibility testing looks favorable.", "affected": ["Ceftriaxone", "Cefoxitin", "Piperacillin-tazobactam (variable)"], "stillEffective": ["Cefepime", "Carbapenems"], "detection": "AmpC disc test; genotypic confirmation in reference labs.", "alternatives": "Cefepime or carbapenem preferred over 3rd-gen cephalosporins for serious infection."},
        "porin": {"name": "Porin Mutation / Loss", "molecular": "Loss or downregulation of outer-membrane porin channels reduces antibiotic entry into the periplasmic space.", "significance": "Often combines with beta-lactamase production to produce high-level carbapenem resistance.", "affected": ["Carbapenems", "Cephalosporins"], "stillEffective": ["Agents not dependent on porin entry; guided by full susceptibility panel"], "detection": "Inferred from resistance phenotype plus molecular beta-lactamase testing.", "alternatives": "Combination therapy; specialist input required."},
        "biofilm": {"name": "Biofilm Formation", "molecular": "Bacterial communities encased in a self-produced extracellular matrix, reducing antibiotic penetration and immune clearance.", "significance": "Major driver of device-associated and chronic wound infection relapse.", "affected": ["Most classes at standard concentration"], "stillEffective": ["High-dose regimens; rifampin-based combinations for device infection"], "detection": "Clinical suspicion with prosthetic material; specialized biofilm assays in research labs.", "alternatives": "Source control (device removal) is often essential alongside antibiotics."},
    }


@router.get("/antibiogram-stats")
def get_antibiogram_stats(
    hospital: Optional[str] = Query(None),
    include_duplicates: bool = Query(False, description="Include repeat isolates (not recommended)"),
    session: Session = Depends(get_session),
):
    """Detailed antibiogram: S/I/R counts, isolate numbers and %S per cell.

    Repeat isolates are excluded by default so one persistent infection cannot
    dominate a susceptibility percentage.
    """
    lab_results = session.exec(select(LabResult)).all()
    if hospital:
        lab_results = [l for l in lab_results if l.hospital == hospital]
    if not include_duplicates:
        lab_results = first_isolates(lab_results)

    organisms, drugs, values = aggregate(lab_results, organism_names(session))
    cells = {
        organism: {
            drug: {"s": 0, "i": 0, "r": 0, "n": 0, "pct_s": 0.0}
            for drug in drugs
        }
        for organism in organisms
    }
    for organism in organisms:
        for drug in drugs:
            entries = values[organism][drug]
            cell = cells[organism][drug]
            for entry in entries:
                cell[entry.lower()] += 1
            cell["n"] = len(entries)
            cell["pct_s"] = (
                round(100 * cell["s"] / cell["n"]) if cell["n"] else 0.0
            )
    return {"organisms": organisms, "drugs": drugs, "cells": cells}


@router.get("/antibiogram-stratified")
def get_antibiogram_stratified(
    hospital: Optional[str] = Query(None),
    include_duplicates: bool = Query(False, description="Include repeat isolates (not recommended)"),
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_user),
):
    """Antibiograms split by age, sex, ward and infection origin.

    Grouped percentages let a clinician see, for example, whether a high
    carbapenem resistance rate is driven by the ICU rather than the whole
    facility. Small groups are flagged per CLSI M39 and WHO guidance.
    """
    lab_results = session.exec(select(LabResult)).all()
    if hospital:
        lab_results = [l for l in lab_results if l.hospital == hospital]
    if not include_duplicates:
        lab_results = first_isolates(lab_results)
    data = stratify(lab_results, organism_names(session))
    if viewer is None:
        # Public view: a ward x age x sex cell with one or two isolates can
        # point to an identifiable patient, so hide wards and very small cells.
        data["dimensions"].pop("unit", None)
        for dim in data["dimensions"].values():
            for group in dim["groups"]:
                group["cells"] = [c for c in group.get("cells", []) if c.get("n", 0) >= PUBLIC_MIN_CELL]
        data["public_min_cell"] = PUBLIC_MIN_CELL
    return data