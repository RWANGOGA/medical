"""Patient identity helpers shared by patient registration and lab entry."""

from datetime import date, timedelta
from typing import Optional

SEXES = {"male": "Male", "m": "Male", "female": "Female", "f": "Female", "other": "Other", "unknown": "Unknown", "": "Unknown"}


def normalise_sex(value: Optional[str]) -> str:
    """One spelling everywhere so stratification groups never split."""
    key = (value or "").strip().lower()
    if key not in SEXES:
        raise ValueError("sex must be Male, Female, Other or Unknown")
    return SEXES[key]


def parse_past_date(value: str, field: str, *, earliest: int = 1900) -> Optional[date]:
    """ISO date that is not in the future (one day of slack for time zones)."""
    if not value:
        return None
    try:
        parsed = date.fromisoformat(value[:10])
    except ValueError:
        raise ValueError(f"{field} must be YYYY-MM-DD")
    if parsed > date.today() + timedelta(days=1):
        raise ValueError(f"{field} cannot be in the future")
    if parsed.year < earliest:
        raise ValueError(f"{field} is too far in the past")
    return parsed


def age_on(dob: Optional[date], on: date) -> Optional[int]:
    if not dob:
        return None
    years = on.year - dob.year - ((on.month, on.day) < (dob.month, dob.day))
    return max(years, 0)


def patient_age_on(patient, on: date) -> Optional[int]:
    """Exact age from date of birth when known; otherwise the recorded age."""
    try:
        dob = date.fromisoformat((patient.date_of_birth or "")[:10]) if patient.date_of_birth else None
    except ValueError:
        dob = None
    exact = age_on(dob, on)
    return exact if exact is not None else patient.age


def origin_from_admission(patient, collected: date) -> Optional[str]:
    """WHO GLASS: specimen taken > 2 calendar days after admission = hospital-onset."""
    try:
        admitted = date.fromisoformat((patient.admission_date or "")[:10])
    except ValueError:
        return None
    return "hospital-onset" if (collected - admitted).days > 2 else "community"
