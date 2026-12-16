# AMR — Antimicrobial Resistance surveillance & stewardship for Uganda

[![Deploy Web](https://github.com/RWANGOGA/medical/actions/workflows/deploy-web.yml/badge.svg)](https://github.com/RWANGOGA/medical/actions/workflows/deploy-web.yml)
[![Build APK](https://github.com/RWANGOGA/medical/actions/workflows/build-apk.yml/badge.svg)](https://github.com/RWANGOGA/medical/actions/workflows/build-apk.yml)
[![Deploy API](https://github.com/RWANGOGA/medical/actions/workflows/deploy-api.yml/badge.svg)](https://github.com/RWANGOGA/medical/actions/workflows/deploy-api.yml)

**AMR** helps Ugandan hospitals track antimicrobial resistance and use antibiotics
well. Clinicians record patients, cultures and antibiotic courses; the app turns
those records into a facility antibiogram, resistance alerts, antibiotic
consumption (WHO DDD / AWaRe) and stewardship reports. It runs on the web, as an
installable PWA and as an Android app, and keeps working offline.

| | |
|---|---|
| 🌐 Web app | https://rwangoga.github.io/medical/ |
| 📱 Android APK | https://github.com/RWANGOGA/medical/releases/download/apk-latest/medical.apk |
| 🔌 API | https://medical-sbit.onrender.com/api/v1 (OpenAPI docs at `/docs`) |
| 📄 Project report (IEEE) | [`docs/report/AMR_report.pdf`](docs/report/AMR_report.pdf) |

![Clinician home](docs/report/figures/doctor_home.png)

---

## Contents

1. [Features](#features)
2. [Who can do what](#who-can-do-what)
3. [Main workflows](#main-workflows)
4. [How the numbers are calculated](#how-the-numbers-are-calculated)
5. [Architecture](#architecture)
6. [Data model](#data-model)
7. [Local development](#local-development)
8. [Testing](#testing)
9. [Deployment](#deployment)
10. [Upgrading an existing deployment](#upgrading-an-existing-deployment)
11. [Security and privacy](#security-and-privacy)
12. [Repository layout](#repository-layout)

---

## Features

**Clinical**
- **Patient record** — identity (date of birth or estimated age, NIN, hospital
  number), admission (ward, admission date, diagnosis), clinical factors (weight,
  allergies with explicit "no known allergies", pregnancy, kidney and liver
  function, immunocompromised), cultures and antibiotic courses on one screen.
- **Antibiotic courses** — days of therapy, AWaRe group, the 48–72 h stewardship
  review (continue / narrow / IV→oral / escalate / stop), stop reason and outcome,
  discharge / transfer / death, and a warning when the patient is on a drug the
  latest isolate is resistant to.
- **Lab results** — organism-specific AST panels (WHO GLASS / CLSI first-tier
  agents, including cefoxitin for MRSA), live CRE / ESBL / MRSA / VRE flags, lab
  accession numbers, automatic infection-origin classification.
- **Decision support** — a 4-step wizard (patient & organism → patient factors →
  culture S/I/R buttons → recommendation with AWaRe group, dose, renal adjustment,
  duration, monitoring and the matching UCG 2023 guideline). Choosing a patient fills
  everything from the record. First-line, alternative and reserve options from Uganda
  Clinical Guidelines 2023 and WHO AWaRe, filled in from the patient record and
  latest culture. Resistance mechanisms are respected: a carbapenemase producer
  excludes every beta-lactam, and ESBL bloodstream infection is not offered
  piperacillin-tazobactam in place of a carbapenem (MERINO trial).
- **Clinical discussion** — real-time channel per facility for verified staff: replies,
  reactions, read receipts, edits, voice notes, PDFs, live translation. Auto-reconnect;
  admins pick any facility channel and can remove messages (logged); replies never cross
  channels; deleting removes attachments; PDFs are checked and file names sanitised.
- **Clinical assistant** — AI assistant (Groq) grounded in the facility's own antibiogram,
  the UCG 2023 regimens in the app and WHO AWaRe groups, with sources shown. Sign-in
  required, rate-limited, conversation cleared on user change, and national ID, phone,
  patient numbers and dates are removed before text reaches the AI provider.

**Surveillance**
- **Resistance** — antibiogram (% susceptible with *n*, CLSI M39 small-sample flag),
  headline indicators (3GC-resistant *E. coli*, MRSA, CRE) with denominators,
  yearly trends, per-organism resistance, empiric "90 % rule" checker,
  stratification by age, sex, ward and infection origin, WHO GLASS data quality.
- **Consumption** — DDD and days of therapy per 100 patient-days, AWaRe balance
  against the WHO ≥ 60 % Access target, Reserve use, ward and drug breakdowns.
  Courses on patient records are counted automatically.
- **Stewardship report** — for a chosen period (drop-down), in five tabs: Summary
  (headline numbers and key findings), Resistance (indicators, antibiogram, alerts only
  when ≥ 10 first isolates are ≥ 50 % resistant), Consumption (DDD/DOT per 100
  patient-days, AWaRe balance, top drugs), Stewardship (courses reviewed at 48–72 h,
  indication documented, reviews overdue, courses > 7 days, Reserve courses) and Data
  quality. The screen and the CSV come from one server function; print and CSV on web.
- **Resistance dashboard** — indicators on top, then tabs: antibiogram, empiric checker
  (an agent is "reliable" only at ≥ 90 % susceptible in ≥ 30 isolates), organisms &
  trend, breakdown by age/sex/ward/origin, data quality.

**Administration (control centre)**
- **Staff & approvals** — tabs with counts; approve/reject; change role and facility;
  suspend with a reason; reactivate; delete. Only approved, active accounts can be made
  admin; nobody changes their own role.
- **Facilities** — every facility name with staff, patients, lab results, antibiotic
  entries and missing patient-days; rename or merge misspelt duplicates (moves all
  records, adds up duplicate patient-days).
- **Treatment protocols** — the first-choice / alternative / Reserve order decision
  support uses per organism, editable by the stewardship team.
- **Activity log** — every change (patients, results, staff, facilities, protocols)
  filtered by action, person and period, with paging.

**Reference**
- **Guidelines** — Uganda Clinical Guidelines 2023 regimens, each with its section and
  page number so it can be checked in the source; searchable and filterable by
  infection type; resistance-mechanism reference. Optional AI explanation for
  signed-in users, generated only from the guideline text and labelled as AI.
- **Search** — one box for patients (server-side: name, NIN, hospital number,
  diagnosis), organisms (also short names like MRSA, E. coli, typhoid) and antibiotics
  (generic, class, ATC code, Uganda brand names).
- **Publications** — admin-curated library with search, category tabs, type and sort
  drop-downs, paging, reader counts; admins add, edit, unpublish and delete.

**Platform** — offline-first (cached reads, queued writes), English / Luganda /
Swahili, light and dark themes, PWA install and Android APK, role-based navigation.

## Who can do what

| Role | How they get access | Can use |
|---|---|---|
| Public | — | Home, resistance, consumption, guidelines, search |
| Student | Self-registers, approved automatically | The above plus decision support and publications |
| Doctor / nurse / pharmacist | Self-registers with a licence number, **pending** until an admin approves | Patients, lab results, courses, consumption entry, reports, discussion, activity log |
| Laboratory | As above | Lab results first; patients and reports |
| Administrator | Provisioned by an existing admin | Everything, across all facilities, plus **Staff & approvals** |

Unverified clinical accounts see a "waiting for approval" home and cannot open
patient data. Administrators approve on **Staff & approvals** after checking the
practising licence (UMDPC, UNMC, PSU or AHPC).

## Main workflows

Long forms are **step-by-step flows inside the content area**: the sidebar (desktop)
or bottom bar (phone) never changes, only the step does. A progress bar lets you go
back to any completed step and nothing typed is lost.

| Flow | Steps |
|---|---|
| Register patient | Check existing records → Identity → Admission → Clinical → Review |
| Enter lab result | Patient (find or register inline, with duplicate check) → Specimen → Organism → Susceptibility → Review |
| Record antibiotic use | Antibiotic → Course → Ward & reason → Review (dropdowns for drug, route, duration, unit, frequency, ward, indication) |

| Lab result flow | Record-use dropdown |
|---|---|
| ![Lab result step](docs/report/figures/c_lab_results.png) | ![Dropdown](docs/report/figures/record_use_dropdown.png) |

## How the numbers are calculated

All indicators are computed from records in this deployment; nothing is estimated
or extrapolated, and every figure shows its denominator.

- **First-isolate rule (WHO GLASS)** — only the first isolate per patient, organism
  and specimen type within 365 days counts. The flag is recomputed for the patient
  and organism whenever a result is added, back-dated or deleted.
- **Indicators** — 3GC-resistant *E. coli* (ceftriaxone / cefotaxime / ceftazidime R);
  MRSA (*S. aureus* cefoxitin / oxacillin R); CRE (Enterobacterales carbapenem R).
- **Antibiogram** — % susceptible = S / (S + I + R) among first isolates; cells with
  fewer than 30 isolates are flagged (CLSI M39).
- **Infection origin** — specimen collected more than 2 days after the admission
  date = hospital-onset, otherwise community (editable).
- **DDD** — WHO ATC/DDD values including the 2019 alterations, route-specific where
  WHO gives different oral and parenteral DDDs (amoxicillin, amoxicillin-clavulanate,
  ampicillin, ciprofloxacin, clindamycin). Without a dose, 1 DDD per day is assumed
  (GLASS fallback). Colistin (DDD in million units) always uses the fallback.
- **Rates** — DDD and DOT per 100 patient-days use only facilities that reported
  patient-days for that month. Courses crossing a month boundary are split by day.
- **Patient courses as consumption** — dose and frequency are parsed from the
  course ("2 g", "8 hourly"); weight-based or unclear doses use the fallback.

## Architecture

```
Expo app (web · PWA · Android) ──HTTPS/JSON──▶ FastAPI ──SQLModel──▶ PostgreSQL (Neon)
   │  React Query + AsyncStorage cache          │  routers → services          │
   │  offline write queue                        │  JWT auth, role checks       │
   └─ WebSocket (clinical discussion) ──────────▶│  audit log                    │
                                                 └─ Groq LLM (assistant, optional)
```

| Layer | Technology |
|---|---|
| Frontend | Expo SDK 57, React Native 0.86, Expo Router, React Query, AsyncStorage |
| Backend | FastAPI, SQLModel / SQLAlchemy, Pydantic v2, python-jose (JWT), passlib/bcrypt |
| Database | PostgreSQL on Neon (SQLite for tests and local fallback) |
| CI/CD | GitHub Actions: Pages web export, Gradle APK build, Render deploy hook |

## Data model

Main tables (`backend/app/models.py`):

| Table | Holds |
|---|---|
| `user` | accounts, role, hospital, `approval_status`, `license_number` |
| `patient` | identity, admission, clinical factors, `antibiotic_timeline` (courses and reviews, JSON), `status` |
| `labresult` | organism, specimen, S/I/R panel, `lab_number`, first-isolate flags, age/sex/ward at collection, infection origin |
| `antibioticuse` | consumption episodes entered directly (pharmacy / ward stock) |
| `hospitalactivity` | monthly patient-days per facility |
| `organism`, `antibiotic`, `treatmentprotocol` | reference data (AWaRe, ATC/DDD) |
| `chatmessage`, `auditlog`, `publication` | discussion, accountability, library |

## Local development

### Backend

```bash
cd backend
cp ../.env.example .env            # set DATABASE_URL and JWT_SECRET
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8010
```

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (SQLite used if unset) |
| `JWT_SECRET` | required when `ENVIRONMENT=production` |
| `CORS_ORIGINS` | comma-separated browser origins |
| `GROQ_API_KEY` | optional, enables the clinical assistant and translation |
| `SEED_DEMO_USERS`, `SEED_DOCTOR_PASSWORD`, `SEED_ADMIN_PASSWORD` | optional demo accounts (never in production) |

### App

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=http://localhost:8010/api/v1 npx expo start --web
```

## Testing

```bash
cd backend && python -m pytest -q          # 171 tests
cd mobile  && npx tsc --noEmit && npx jest  # type-check + unit tests
```

Backend tests cover authentication and approval, hospital scoping, the care record
and 48–72 h review, lab–patient linking rules, first-isolate recompute, indicators,
antibiogram and stratification, consumption maths (route DDDs, month split,
denominators, course parsing) and input validation.

## Deployment

- **Web** — `deploy-web.yml` runs `expo export --platform web` and publishes to GitHub
  Pages on every push to `main` touching `mobile/**`.
- **Android** — `build-apk.yml` runs `expo prebuild` + Gradle and publishes
  `medical.apk` to the `apk-latest` release.
- **API** — `deploy-api.yml` calls the Render deploy hook on pushes touching `backend/**`.

## Upgrading an existing deployment

New columns are added automatically at start-up (`backend/app/db.py`, additive and
idempotent), so no manual SQL is needed:

| Table | Column | Purpose |
|---|---|---|
| `patient` | `ward`, `status`, `outcome_note` | care episode and outcome |
| `patient` | `date_of_birth` | exact age at any date (age kept as fallback) |
| `patient` | `hospital_number` | facility patient / IP number, used in duplicate checks |
| `patient` | `admission_date` | classifies isolates as hospital-onset (> 2 days) |
| `labresult` | `lab_number` | lab accession number, unique per hospital |
| `user` | `approval_status`, `license_number` | clinical account verification |

Existing accounts keep `approval_status=approved`; only new self-registrations start
as `pending`.

## General administrator

The general (owner) administrator is created or promoted at start-up from the server
environment, so the password is never in the repository. Set these on the API host
(Render → Environment):

| Variable | Value |
|---|---|
| `OWNER_ADMIN_USERNAME` | the admin username |
| `OWNER_ADMIN_EMAIL` | the admin email |
| `OWNER_ADMIN_PASSWORD` | at least 8 characters (used only when the account is first created) |
| `OWNER_ADMIN_NAME` | display name (optional) |
| `OWNER_ADMIN_RESET_PASSWORD` | `true` once to reset the password from the variable, then remove |

Other administrators cannot demote, suspend or delete this account. Sign in with the
username or the email.

## Security and privacy

- Patient and lab data are scoped to the user's hospital (plus patients they
  registered); administrators see the network. Patient search follows the same rule.
- Lab results link to a patient **only** by explicit patient ID — never by matching
  names — and take name, sex, age and hospital from the patient record.
- Clinical discussion history, presence and broadcasts are per hospital.
- Every create / update / delete is written to the activity log.
- Public surveillance hides wards and groups of fewer than 5 isolates in the breakdown.
- Publication links must be `http(s)`; uploads are type- and size-checked; drafts are
  hidden from readers.
- The AI guideline explanation needs sign-in, accepts only catalogue ids and is
  rate-limited; CSV exports neutralise spreadsheet formulas.
- `.env` files are git-ignored; rotate the Neon password if it is ever exposed.

## Repository layout

```
medical/
├── backend/
│   ├── app/
│   │   ├── routers/      # auth, patients, care (courses/reviews), lab, amc, dashboard, reports, chat, admin …
│   │   ├── services/     # indicators, antibiogram, surveillance, stratification, amc, identity, auth, audit
│   │   ├── data/         # WHO ATC/DDD reference, global AMR reference
│   │   ├── models.py  db.py  seed.py  main.py
│   └── tests/            # pytest suite
├── mobile/
│   ├── src/app/          # routes (Expo Router)
│   ├── src/components/   # shell (sidebar/bottom bar), ui kit, wizard, select
│   ├── src/features/     # home screens, patient form, surveillance widgets, consumption
│   ├── src/constants/    # navigation, AST panels, Uganda reference data, branding
│   └── src/services/     # API client and offline queue
├── docs/report/          # IEEE project report (LaTeX + PDF + figures)
└── .github/workflows/    # web, APK and API pipelines
```

## Licence

Internal project — all rights reserved.
