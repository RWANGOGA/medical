"""AI clinical assistant, grounded in this hospital's own data.

Every answer is generated with three pieces of context the model would not
otherwise have: the hospital's current antibiogram (first isolates, with
isolate counts), the Uganda Clinical Guidelines 2023 regimens held in the app,
and the WHO AWaRe group of each antibiotic in the formulary. Patient
identifiers are removed before anything is sent to the model provider.
"""

import logging
import os
import re
import threading
import time
from collections import defaultdict, deque
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.data.guidelines import GUIDELINES
from app.db import get_session
from app.models import Antibiotic, LabResult, User
from app.services.antibiogram import aggregate, first_isolates, organism_names
from app.services.auth import get_current_user
from app.services.indicators import indicator_summary

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/assistant", tags=["AI Clinical Assistant"])

MAX_MESSAGES = 20          # accepted from the client
SENT_MESSAGES = 12         # kept for the model (most recent)
MAX_MESSAGE_CHARS = 4000
MAX_TOTAL_CHARS = 16000
RATE_COUNT, RATE_WINDOW = 30, 60 * 60
_calls: dict[int, deque] = defaultdict(deque)
_lock = threading.Lock()

UNAVAILABLE = (
    "The clinical assistant is currently unavailable. Please explore the organism, antibiotic, "
    "and resistance reference data across the app, and try again later."
)


class ChatMessage(BaseModel):
    # Only these roles: a client-supplied "system" message could override the instructions.
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=MAX_MESSAGES)


class ChatResponse(BaseModel):
    reply: str
    sources: list[str] = Field(default_factory=list)
    redacted: bool = False


SYSTEM_PROMPT = """You are the clinical assistant inside AMR, an antimicrobial stewardship app used in Ugandan hospitals.

You help doctors, nurses, pharmacists, laboratory staff and students with resistance mechanisms, antibiotic choice, dosing and drug safety.

Rules:
- Base local statements on the HOSPITAL DATA below. When you cite a local percentage, give the number of isolates, and say when it is fewer than 30 (too few to rely on).
- For empirical treatment, start from the UGANDA CLINICAL GUIDELINES regimens below and say so. Do not invent a national recommendation that is not listed.
- Prefer WHO Access antibiotics; explain why when a Watch or Reserve drug is needed.
- Always flag safety issues: pregnancy, penicillin allergy cross-reactivity, kidney or liver dose changes, interactions.
- Explain the reasoning, briefly. Write for a phone screen: short paragraphs and lines starting with "- ".
- Plain text only. No Markdown: no asterisks, no #, no tables, no code blocks.
- Never ask for or repeat patient names, ID numbers or phone numbers.
- End clinical advice with a short reminder to confirm against the patient, the culture result and the full guideline.
- If a question is unrelated to clinical care or antimicrobial use, say briefly that you can only help with those topics.
"""

# Patient identifiers that must not leave the system: Ugandan NIN, phone
# numbers, facility patient numbers and dates of birth written as dates.
REDACTIONS = [
    (re.compile(r"\b(C[MF])[A-Z0-9]{12}\b", re.I), "[ID removed]"),
    (re.compile(r"(?:\+?256|\b0)7\d{2}[\s-]?\d{3}[\s-]?\d{3}\b"), "[phone removed]"),
    (re.compile(r"\b(?:IP|OP|MRN|HN)[-\s]?\d{2,4}[-/]?\d{2,7}\b", re.I), "[number removed]"),
    (re.compile(r"\b(?:19|20)\d{2}-\d{2}-\d{2}\b"), "[date removed]"),
]


def redact(text: str) -> tuple[str, bool]:
    changed = False
    for pattern, repl in REDACTIONS:
        text, n = pattern.subn(repl, text)
        changed = changed or n > 0
    return text, changed


def _check_rate(user_id: int) -> None:
    now = time.monotonic()
    with _lock:
        q = _calls[user_id]
        while q and now - q[0] > RATE_WINDOW:
            q.popleft()
        if len(q) >= RATE_COUNT:
            raise HTTPException(status_code=429, detail="You have reached the assistant limit for this hour. Try again later.")
        q.append(now)


def build_context(session: Session, user: User) -> tuple[str, list[str]]:
    """Compact, de-identified context: antibiogram, indicators, guidelines, AWaRe."""
    labs = session.exec(select(LabResult)).all()
    scope = "all facilities"
    if user.role != "admin" and user.hospital:
        labs = [l for l in labs if l.hospital == user.hospital]
        scope = user.hospital
    first = first_isolates(labs)
    sources: list[str] = []
    lines = [f"HOSPITAL DATA ({scope}): {len(first)} first isolates recorded."]
    if first:
        organisms, drugs, values = aggregate(first, organism_names(session))
        ranked = sorted(organisms, key=lambda o: -max((len(values[o][d]) for d in drugs), default=0))[:8]
        for org in ranked:
            cells = []
            for d in drugs:
                vals = values[org][d]
                if vals:
                    pct = round(100 * vals.count("S") / len(vals))
                    cells.append(f"{d} {pct}% S (n={len(vals)}{', too few' if len(vals) < 30 else ''})")
            if cells:
                lines.append(f"- {org}: " + "; ".join(cells[:10]))
        for ind in indicator_summary(labs).values():
            if ind["tested"]:
                lines.append(f"- {ind['label']}: {ind['pct']}% ({ind['resistant']}/{ind['tested']})")
        sources.append(f"Local antibiogram, {scope} ({len(first)} first isolates)")
    else:
        lines.append("- No culture results yet: say that local resistance is unknown.")

    lines.append("\nUGANDA CLINICAL GUIDELINES 2023 (as held in the app):")
    for g in GUIDELINES:
        first_line = "; ".join(f"{r['setting']}: {', '.join(r['first_line'])}" for r in g["regimens"])
        lines.append(f"- {g['title']} (section {g['section']}): {first_line}")
    sources.append("Uganda Clinical Guidelines 2023 (regimens in this app)")

    groups: dict[str, list[str]] = defaultdict(list)
    for a in session.exec(select(Antibiotic)).all():
        groups[a.aware_category].append(a.generic_name)
    lines.append("\nWHO AWaRe GROUPS IN THE FORMULARY:")
    for cat in ("Access", "Watch", "Reserve"):
        if groups.get(cat):
            lines.append(f"- {cat}: {', '.join(sorted(groups[cat]))}")
    sources.append("WHO AWaRe classification")
    return "\n".join(lines), sources


@router.post("/chat", response_model=ChatResponse)
def chat(
    payload: ChatRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    if (current_user.approval_status or "approved") == "pending":
        raise HTTPException(status_code=403, detail="The assistant opens once your account is verified.")

    # Keep the latest turns, starting with the user, ending with the user.
    msgs = list(payload.messages)[-SENT_MESSAGES:]
    while msgs and msgs[0].role != "user":
        msgs.pop(0)
    if not msgs or msgs[-1].role != "user":
        raise HTTPException(status_code=422, detail="The last message must be your question.")
    if sum(len(m.content) for m in msgs) > MAX_TOTAL_CHARS:
        raise HTTPException(status_code=422, detail="The conversation is too long. Start a new one.")

    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        return ChatResponse(reply=UNAVAILABLE)
    _check_rate(current_user.id)

    redacted_any = False
    clean = []
    for m in msgs:
        text, changed = redact(m.content)
        redacted_any = redacted_any or changed
        clean.append({"role": m.role, "content": text})

    context, sources = build_context(session, current_user)
    try:
        from groq import Groq

        completion = Groq(api_key=api_key).chat.completions.create(
            model=os.getenv("GROQ_MODEL", "openai/gpt-oss-20b"),
            temperature=0.3,
            max_completion_tokens=1500,
            messages=[{"role": "system", "content": SYSTEM_PROMPT + "\n" + context}] + clean,
        )
        reply = (completion.choices[0].message.content or "").strip()
    except Exception:
        # Never surface provider errors (which can include request metadata) to clients.
        logger.exception("Groq assistant request failed")
        raise HTTPException(status_code=502, detail="The clinical assistant is temporarily unavailable. Please try again.")
    return ChatResponse(reply=reply or UNAVAILABLE, sources=sources, redacted=redacted_any)
