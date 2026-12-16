"""Treatment guidance shown on the Guidelines screen.

Every regimen below was checked against the Uganda Clinical Guidelines 2023
(Ministry of Health, Kampala), with the section and printed page numbers so a
clinician can open the source. Text is quoted as closely as practical; do not
paraphrase a dose. When the UCG is silent (for example hospital-acquired
pneumonia), nothing is invented here: the entry says so and points to the
local antibiogram and the decision-support module.

Update this file whenever a new UCG edition is published.
"""

UCG = "Uganda Clinical Guidelines 2023"

GUIDELINES: list[dict] = [
    {
        "id": "ucg-pneumonia-adult",
        "title": "Pneumonia in children over 5 years and adults",
        "syndrome": "respiratory",
        "source": UCG,
        "year": 2023,
        "section": "5.2.9.3",
        "pages": "361-362",
        "summary": "Amoxicillin for non-severe pneumonia; benzylpenicillin for severe pneumonia, moving to ceftriaxone if there is no improvement after 48 hours.",
        "regimens": [
            {
                "setting": "Non-severe (outpatient)",
                "first_line": ["Amoxicillin 500 mg-1 g every 8 hours for 5 days (children: 40 mg/kg every 12 hours for 5 days)"],
                "alternatives": [
                    "Penicillin allergy or poor response after 48 hours: doxycycline 100 mg every 12 hours for 7-10 days",
                    "or erythromycin 500 mg every 6 hours for 5 days",
                ],
            },
            {
                "setting": "Severe (admitted)",
                "first_line": ["Benzylpenicillin 2 MU IV or IM every 4-6 hours"],
                "alternatives": [
                    "Not better in 48 hours: ceftriaxone 1 g IV or IM every 24 hours",
                    "S. aureus suspected: cloxacillin 500 mg IV every 6 hours",
                    "If other options are not available: chloramphenicol 1 g IV every 6 hours for 7 days",
                ],
            },
        ],
        "notes": ["Review at 48 hours and narrow therapy when a culture result is available."],
        "tags": ["pneumonia", "CAP", "chest", "amoxicillin", "benzylpenicillin", "ceftriaxone"],
    },
    {
        "id": "ucg-hap",
        "title": "Hospital-acquired pneumonia",
        "syndrome": "respiratory",
        "source": UCG,
        "year": 2023,
        "section": "5.2.9.3-5.2.9.4",
        "pages": "356, 363-364",
        "summary": "The UCG gives no separate empirical regimen. Gram-negative organisms are more common; choose therapy from the local antibiogram and culture.",
        "regimens": [
            {
                "setting": "Organism-specific (when identified)",
                "first_line": ["Klebsiella pneumonia: gentamicin 5-7 mg/kg IV daily in divided doses"],
                "alternatives": [],
            },
        ],
        "notes": [
            "Send sputum or blood culture before starting antibiotics.",
            "Use the Resistance screen (empiric checker) and Decision support for the hospital's own susceptibility data.",
        ],
        "tags": ["HAP", "nosocomial", "pneumonia", "Klebsiella", "gentamicin"],
    },
    {
        "id": "ucg-cystitis",
        "title": "Acute cystitis (adults)",
        "syndrome": "urinary",
        "source": UCG,
        "year": 2023,
        "section": "7.2.1",
        "pages": "456-457",
        "summary": "Nitrofurantoin first line, ciprofloxacin second line, for non-pregnant adults.",
        "regimens": [
            {
                "setting": "Non-pregnant adults",
                "first_line": ["Nitrofurantoin 100 mg every 6 hours for 5-7 days, taken after meals"],
                "alternatives": ["Second line: ciprofloxacin 500 mg every 12 hours for 7 days"],
            },
        ],
        "notes": ["Urinary tract infection in pregnancy: see UCG section 16.2.6."],
        "tags": ["UTI", "cystitis", "urine", "nitrofurantoin", "ciprofloxacin"],
    },
    {
        "id": "ucg-pyelonephritis",
        "title": "Acute pyelonephritis",
        "syndrome": "urinary",
        "source": UCG,
        "year": 2023,
        "section": "7.2.2",
        "pages": "458-460",
        "summary": "Oral ciprofloxacin for adult outpatients; ceftriaxone IV for severe disease or no response in 48 hours, then oral step-down to complete 10 days.",
        "regimens": [
            {
                "setting": "Outpatient (adults only)",
                "first_line": ["Ciprofloxacin 500 mg every 12 hours for 10-14 days"],
                "alternatives": [],
            },
            {
                "setting": "Severe, or no response within 48 hours",
                "first_line": ["Ceftriaxone 1 g IV once a day"],
                "alternatives": [
                    "After response, step down to ciprofloxacin 750 mg every 12 hours (adults) or cefixime 200 mg every 12 hours to complete 10 days",
                    "Gentamicin 5-7 mg/kg IV in one or divided doses, with or without ampicillin 2 g IV every 6 hours",
                ],
            },
        ],
        "notes": ["Pregnancy is a risk factor; see UCG section 16.2.6 for treatment in pregnancy."],
        "tags": ["UTI", "pyelonephritis", "kidney", "ciprofloxacin", "ceftriaxone", "gentamicin"],
    },
    {
        "id": "ucg-typhoid",
        "title": "Typhoid fever (enteric fever)",
        "syndrome": "systemic",
        "source": UCG,
        "year": 2023,
        "section": "2.1.9",
        "pages": "124-125",
        "summary": "Ciprofloxacin first line; ceftriaxone for severe or resistant disease and in pregnancy. Confirm with culture and sensitivity.",
        "regimens": [
            {
                "setting": "Adults",
                "first_line": ["Ciprofloxacin 500 mg every 12 hours for 10-14 days"],
                "alternatives": [
                    "Chloramphenicol 500 mg every 6 hours for 10 days",
                    "Severe or resistant forms, or pregnancy: ceftriaxone 1 g IV every 12 hours for 10-14 days",
                    "Alternative in pregnancy: amoxicillin 1 g every 8 hours for 10 days",
                ],
            },
        ],
        "notes": ["Do culture and sensitivity to confirm the right treatment."],
        "tags": ["typhoid", "enteric", "Salmonella", "ciprofloxacin", "ceftriaxone"],
    },
    {
        "id": "ucg-septicaemia",
        "title": "Septicaemia (adults, unknown focus)",
        "syndrome": "systemic",
        "source": UCG,
        "year": 2023,
        "section": "2.1.7",
        "pages": "115-118",
        "summary": "Take a blood culture first, then gentamicin plus cloxacillin or chloramphenicol. In septic shock, give early, adequate broad-spectrum antibiotics.",
        "regimens": [
            {
                "setting": "Unknown focus of infection",
                "first_line": [
                    "Gentamicin 7 mg/kg IV every 24 hours (or 1.5-2 mg/kg IV or IM every 8 hours)",
                    "plus cloxacillin 2 g IV every 4-6 hours",
                ],
                "alternatives": ["In place of cloxacillin: chloramphenicol 750 mg IV every 6 hours"],
            },
        ],
        "notes": [
            "Take a blood sample for culture before starting treatment.",
            "Septic shock (2.1.7.2): early and adequate broad-spectrum antibiotics; the UCG names no specific regimen.",
        ],
        "tags": ["sepsis", "septicaemia", "septic shock", "bacteraemia", "gentamicin", "cloxacillin"],
    },
    {
        "id": "ucg-malaria",
        "title": "Malaria: test before treating",
        "syndrome": "systemic",
        "source": UCG,
        "year": 2023,
        "section": "2.5",
        "pages": "about 170-180",
        "summary": "Confirm suspected malaria with an RDT or blood slide. A negative test with danger signs is still treated as severe malaria, with a broad-spectrum antibiotic added.",
        "regimens": [
            {
                "setting": "Negative RDT and blood slide, with signs of severe malaria",
                "first_line": ["Treat as severe malaria with artesunate and add a broad-spectrum antibiotic", "Repeat the RDT after 12-24 hours"],
                "alternatives": [],
            },
            {
                "setting": "Negative tests, no danger signs",
                "first_line": ["Treat symptoms (antipyretics); no antimalarial"],
                "alternatives": [],
            },
        ],
        "notes": ["Ask the patient to return if symptoms worsen or fever lasts two days. Look for a bacterial cause of fever."],
        "tags": ["malaria", "RDT", "fever", "artesunate"],
    },
]

GUIDELINE_IDS = {g["id"] for g in GUIDELINES}


def legacy_summary() -> list[dict]:
    """Shape used by the old /dashboard/guidelines-public endpoint."""
    return [
        {"id": g["id"], "title": g["title"], "source": g["source"], "year": g["year"], "summary": g["summary"]}
        for g in GUIDELINES
    ]
