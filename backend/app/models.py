from typing import List, Optional
from sqlmodel import Field, SQLModel
from sqlalchemy import Column, JSON
from datetime import datetime, timezone

# --- ORGANISM MODEL ---
class Organism(SQLModel, table=True):
    id: str = Field(primary_key=True)
    name: str = Field(index=True)
    type: str 
    gram: str 
    morphology: str = ""
    diseases: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    virulence_factors: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    risk_factors: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    clinical_importance: str = ""
    resistance_rate: int = 0

# --- ANTIBIOTIC MODEL ---
class Antibiotic(SQLModel, table=True):
    id: str = Field(primary_key=True)
    generic_name: str = Field(index=True)
    brand_names: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    drug_class: str = ""
    aware_category: str = "Access" 
    mechanism_of_action: str = ""
    spectrum: str = ""
    dosing_adult: str = ""
    dosing_pediatric: str = ""
    pregnancy_considerations: str = ""
    renal_adjustment: str = ""
    hepatic_adjustment: str = ""
    interactions: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    adverse_effects: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    tags: List[str] = Field(default_factory=list, sa_column=Column(JSON))

    # WHO ATC/DDD reference used by GLASS-AMC consumption reporting.
    atc_code: str = ""
    ddd_value_mg: Optional[float] = None
    ddd_route: str = ""

# --- ANTIMICROBIAL CONSUMPTION (GLASS-AMC) ---
class AntibioticUse(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    antibiotic_id: str = Field(foreign_key="antibiotic.id", index=True)
    patient_id: Optional[int] = Field(default=None, foreign_key="patient.id", index=True)
    hospital: str = Field(default="", index=True)
    unit: str = Field(default="", index=True)
    start_date: str = ""       # YYYY-MM-DD
    end_date: str = ""
    duration_days: int = 0
    daily_dose_mg: Optional[float] = None
    route: str = ""
    indication: str = ""
    estimated_ddd: bool = False   # True when dose is unknown and 1 DDD/day is assumed
    entered_by: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class HospitalActivity(SQLModel, table=True):
    """Monthly denominator for DDD per 100 patient-days (GLASS-AMC)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    hospital: str = Field(index=True)
    period: str = Field(index=True)   # YYYY-MM
    patient_days: int = 0
    admissions: int = 0
    population: int = 0               # catchment population, when known
    entered_by: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# --- TREATMENT PROTOCOL MODEL ---
class TreatmentProtocol(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    organism_id: str = Field(foreign_key="organism.id", index=True)
    first_line: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    second_line: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    reserve: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    duration: str = ""
    monitoring: List[str] = Field(default_factory=list, sa_column=Column(JSON))

# --- PATIENT MODEL ---
class Patient(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    national_id: str = Field(default="", index=True)
    hospital: str = Field(default="", index=True)
    age: int
    sex: str
    weight_kg: Optional[float] = None
    pregnancy_status: str = "Not pregnant"
    allergies: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    renal_function: str = "Normal"
    liver_function: str = "Normal"
    immunocompromised: bool = False
    diagnosis: str = ""
    infection_site: str = ""
    culture_results: str = ""
    antibiotic_timeline: List[dict] = Field(default_factory=list, sa_column=Column(JSON))
    entered_by: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    # Care episode: ward/unit, admission status and how the episode ended.
    ward: str = ""
    status: str = "admitted"  # admitted | discharged | transferred | died
    outcome_note: str = ""
    # True identity and admission details (age goes stale; DOB does not).
    date_of_birth: str = ""      # YYYY-MM-DD, optional
    hospital_number: str = Field(default="", index=True)  # facility patient / IP number
    admission_date: str = ""     # YYYY-MM-DD; drives hospital-onset classification

# --- USER MODEL (AUTH) ---
class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    username: str = Field(unique=True, index=True)
    email: str = Field(unique=True, index=True)
    hashed_password: str
    full_name: str
    role: str = "student"  
    hospital: str = ""
    specialization: str = ""
    is_active: bool = True
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    # Clinical roles are verified by an administrator before they can enter
    # patient data or join the clinical discussion.
    approval_status: str = "approved"  # pending | approved | rejected
    license_number: str = ""

# --- AUDIT LOG MODEL ---
class AuditLog(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int
    username: str
    action: str          
    patient_id: Optional[int] = None
    details: str = ""
    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class LabResult(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    patient_name: str = ""
    patient_id: Optional[int] = Field(default=None, foreign_key="patient.id", index=True)
    organism_id: str = Field(foreign_key="organism.id", index=True)
    specimen: str = ""
    hospital: str = ""
    collection_date: str = ""
    susceptibility: dict = Field(default_factory=dict, sa_column=Column(JSON))
    entered_by: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    # WHO GLASS surveillance metadata. patient_key is a normalised identity
    # used only for duplicate detection; it is never returned to clients as a
    # patient identifier. Existing rows default to "first isolate" so historic
    # antibiograms are not emptied by the upgrade.
    patient_key: str = Field(default="", index=True)
    is_first_isolate: bool = True
    duplicate_of: Optional[int] = None
    infection_origin: str = "unknown"
    ast_standard: str = ""

    # GLASS / EARS-Net stratification. Age and sex are copied from the linked
    # patient when available; unit is the ward or service where the specimen
    # was taken. They are stored on the isolate so historic results remain
    # stratifiable even if a patient record is later edited or deleted.
    age: Optional[int] = None
    sex: str = ""
    unit: str = ""
    # Laboratory accession number; unique per hospital so a report is not
    # entered twice.
    lab_number: str = Field(default="", index=True)


class ChatMessage(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    sender_id: int
    sender_name: str
    sender_role: str = "doctor"
    sender_hospital: str = ""
    message: str
    reply_to_id: Optional[int] = Field(default=None, foreign_key="chatmessage.id")
    audio_data: Optional[str] = None  # base64 encoded audio
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    file_data: Optional[str] = None   # base64 PDF
    file_name: Optional[str] = None
    reactions: List[dict] = Field(default_factory=list, sa_column=Column(JSON))
    is_deleted: bool = False
    is_edited: bool = False
    read_by: List[int] = Field(default_factory=list, sa_column=Column(JSON))


# --- PUBLICATION MODEL ---
class Publication(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    title: str = Field(index=True)
    description: str = ""
    content_type: str = "article"  # article, video, paper, url, podcast
    content_url: str = ""
    file_data: Optional[str] = None  # base64 for uploaded files
    file_name: Optional[str] = None
    file_size: Optional[int] = None
    thumbnail_url: str = ""
    tags: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    category: str = ""  # amr, stewardship, guidelines, research, case_study
    author_id: int = Field(foreign_key="user.id")
    author_name: str = ""
    is_published: bool = True
    view_count: int = 0
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# --- PUBLICATION VIEW TRACKING ---
class PublicationView(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    publication_id: int = Field(foreign_key="publication.id")
    user_id: int = Field(foreign_key="user.id")
    viewed_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# --- DOCTOR PROFILE EXTENSION ---
class DoctorProfile(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", unique=True)
    license_number: str = ""
    years_experience: int = 0
    bio: str = ""
    profile_image: Optional[str] = None
    is_verified: bool = False
    is_suspended: bool = False
    suspension_reason: str = ""
    last_active: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())