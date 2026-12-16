"""Treatment guidelines and their optional AI explanation.

The catalogue is served from ``app.data.guidelines`` (checked against the
Uganda Clinical Guidelines 2023). The AI explanation is only ever generated
for a catalogue entry: the client sends an id, never free text, so the paid
model cannot be used as a general-purpose chatbot and cannot be steered into
contradicting the guideline. Results are cached per guideline and each user
is rate limited.
"""

import json
import logging
import os
import threading
import time
from collections import defaultdict, deque
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.data.guidelines import GUIDELINES
from app.models import User
from app.services.auth import get_current_user

router = APIRouter(prefix="/guidelines", tags=["Clinical Guidelines"])
log = logging.getLogger(__name__)

AI_NOTICE = (
    "AI-generated explanation of the guideline above. It may contain errors. "
    "The Uganda Clinical Guidelines regimen shown on this card takes precedence."
)
RATE_LIMIT = 15          # explanations per user
RATE_WINDOW = 60 * 60    # per hour
_cache: dict[str, dict] = {}
_calls: dict[int, deque] = defaultdict(deque)
_lock = threading.Lock()


class Section(BaseModel):
    heading: str
    body: str
    bullets: Optional[List[str]] = None


class ExpandedGuideline(BaseModel):
    clinical_context: Section
    diagnostic_approach: Section
    first_line_therapy: Section
    alternatives: Section
    monitoring: Section
    escalation_criteria: Section
    evidence_base: Section
    key_references: List[str]
    ai_generated: bool = True
    notice: str = AI_NOTICE


class ExpandRequest(BaseModel):
    id: str


SYSTEM_PROMPT = """You explain antibiotic treatment guidance to clinicians in Uganda.

You are given one guideline from the Uganda Clinical Guidelines 2023, with its exact regimens.
Rules:
- Never change, add or contradict a drug, dose, route, frequency or duration given in the guideline.
- When you mention therapy, repeat the guideline regimen exactly. Do not introduce other antibiotics as first-line.
- You may explain the clinical context, diagnosis, monitoring, when to escalate and stewardship points (culture before antibiotics, review at 48-72 hours, de-escalation).
- If something is not covered by the guideline, say so instead of inventing it.
- Formal clinical English. No emojis.

Return ONLY JSON with this shape:
{"clinical_context": {"heading": "...", "body": "...", "bullets": [...] or null},
 "diagnostic_approach": {...}, "first_line_therapy": {...}, "alternatives": {...},
 "monitoring": {...}, "escalation_criteria": {...}, "evidence_base": {...},
 "key_references": ["Uganda Clinical Guidelines 2023, section ..."]}
"""


def _find(guideline_id: str) -> dict:
    for g in GUIDELINES:
        if g["id"] == guideline_id:
            return g
    raise HTTPException(status_code=404, detail="Guideline not found.")


@router.get("")
@router.get("/")
def list_guidelines():
    """Public catalogue of verified guideline entries."""
    return GUIDELINES


@router.get("/{guideline_id}")
def get_guideline(guideline_id: str):
    return _find(guideline_id)


def _check_rate(user_id: int) -> None:
    now = time.monotonic()
    with _lock:
        calls = _calls[user_id]
        while calls and now - calls[0] > RATE_WINDOW:
            calls.popleft()
        if len(calls) >= RATE_LIMIT:
            raise HTTPException(status_code=429, detail="Too many explanations requested. Try again later.")
        calls.append(now)


def _prompt(g: dict) -> str:
    lines = [f"Guideline: {g['title']}", f"Source: {g['source']}, section {g['section']}, pages {g['pages']}", ""]
    for r in g["regimens"]:
        lines.append(f"Setting: {r['setting']}")
        lines += [f"  First line: {x}" for x in r["first_line"]]
        lines += [f"  Alternative: {x}" for x in r["alternatives"]]
    lines += [f"Note: {n}" for n in g.get("notes", [])]
    return "\n".join(lines)


@router.post("/expand", response_model=ExpandedGuideline)
def expand_guideline(payload: ExpandRequest, current_user: User = Depends(get_current_user)):
    guideline = _find(payload.id)
    if guideline["id"] in _cache:
        return _cache[guideline["id"]]

    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="The AI explanation is not available on this server.")
    _check_rate(current_user.id)

    try:
        from groq import Groq

        completion = Groq(api_key=api_key).chat.completions.create(
            model=os.getenv("GROQ_MODEL", "openai/gpt-oss-20b"),
            temperature=0.2,
            max_completion_tokens=3000,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": _prompt(guideline)},
            ],
        )
        result = ExpandedGuideline(**json.loads(completion.choices[0].message.content)).model_dump()
    except HTTPException:
        raise
    except Exception:  # model, network or schema failure: log, don't leak internals
        log.exception("Guideline explanation failed for %s", guideline["id"])
        raise HTTPException(status_code=502, detail="The AI explanation could not be generated. Try again later.")

    result["ai_generated"] = True
    result["notice"] = AI_NOTICE
    _cache[guideline["id"]] = result
    return result
