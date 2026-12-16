from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Form
from sqlmodel import Session, select
from pydantic import BaseModel, Field, field_validator
from urllib.parse import urlparse
import os
from typing import Optional, List
from datetime import datetime, timezone
import base64

from app.db import get_session
from app.models import Publication, PublicationView, User
from app.services.auth import get_current_user
from app.routers.admin import require_admin

router = APIRouter(prefix="/publications", tags=["Publications"])


CATEGORIES = {"amr", "stewardship", "guidelines", "research", "case_study"}
CONTENT_TYPES = {"article", "paper", "url", "video", "podcast"}
ALLOWED_UPLOADS = {
    ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".mp4": "video/mp4", ".mp3": "audio/mpeg",
}
MAX_UPLOAD = 20 * 1024 * 1024


def _clean_url(value: str) -> str:
    """Only plain web links. A javascript: or data: link would run script in
    the reader's browser when the card is opened."""
    value = (value or "").strip()
    if not value:
        return ""
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or any(c in value for c in " <>\"\n\r"):
        raise ValueError("Links must be a full http:// or https:// address.")
    return value


def _clean_tags(tags: list[str]) -> list[str]:
    out: list[str] = []
    for t in tags:
        t = " ".join(str(t).split())[:30]
        if t and t.lower() not in {x.lower() for x in out}:
            out.append(t)
    return out[:10]


class PublicationCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=2000)
    content_type: str = "url"
    content_url: str = Field(default="", max_length=500)
    tags: List[str] = Field(default_factory=list, max_length=20)
    category: str = "guidelines"

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 3:
            raise ValueError("Enter a title.")
        return v

    @field_validator("content_url")
    @classmethod
    def _url(cls, v: str) -> str:
        return _clean_url(v)

    @field_validator("category")
    @classmethod
    def _category(cls, v: str) -> str:
        if v not in CATEGORIES:
            raise ValueError(f"Category must be one of {', '.join(sorted(CATEGORIES))}.")
        return v

    @field_validator("content_type")
    @classmethod
    def _type(cls, v: str) -> str:
        if v not in CONTENT_TYPES:
            raise ValueError(f"Type must be one of {', '.join(sorted(CONTENT_TYPES))}.")
        return v

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        return _clean_tags(v)


class PublicationUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    content_type: Optional[str] = None
    content_url: Optional[str] = Field(default=None, max_length=500)
    tags: Optional[List[str]] = Field(default=None, max_length=20)
    category: Optional[str] = None
    is_published: Optional[bool] = None

    @field_validator("content_url")
    @classmethod
    def _url(cls, v):
        return None if v is None else _clean_url(v)

    @field_validator("category")
    @classmethod
    def _category(cls, v):
        if v is not None and v not in CATEGORIES:
            raise ValueError("Unknown category.")
        return v

    @field_validator("content_type")
    @classmethod
    def _type(cls, v):
        if v is not None and v not in CONTENT_TYPES:
            raise ValueError("Unknown type.")
        return v

    @field_validator("tags")
    @classmethod
    def _tags(cls, v):
        return None if v is None else _clean_tags(v)


def _present(p: Publication) -> dict:
    return {
        "id": p.id,
        "title": p.title,
        "description": p.description,
        "content_type": p.content_type,
        "content_url": p.content_url,
        "thumbnail_url": p.thumbnail_url,
        "tags": p.tags or [],
        "category": p.category,
        "author_name": p.author_name,
        "view_count": p.view_count,
        "is_published": p.is_published,
        "created_at": p.created_at,
        "updated_at": p.updated_at,
        "has_file": p.file_data is not None,
        "file_name": p.file_name,
    }


# --- Admin: Create Publication ---

@router.post("/", response_model=dict)
def create_publication(
    payload: PublicationCreate,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Create a new publication (admin only)."""
    publication = Publication(
        title=payload.title,
        description=payload.description,
        content_type=payload.content_type,
        content_url=payload.content_url,
        tags=payload.tags,
        category=payload.category,
        author_id=admin.id,
        author_name=admin.full_name,
        is_published=True,
    )
    session.add(publication)
    session.commit()
    session.refresh(publication)
    
    return {
        "id": publication.id,
        "title": publication.title,
        "created_at": publication.created_at,
    }


# --- Admin: Upload Publication File ---

@router.post("/{publication_id}/upload")
def upload_publication_file(
    publication_id: int,
    file: UploadFile = File(...),
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Upload a file (video, PDF, image) for a publication."""
    publication = session.get(Publication, publication_id)
    if not publication:
        raise HTTPException(status_code=404, detail="Publication not found")
    
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_UPLOADS:
        raise HTTPException(status_code=415, detail="Upload a PDF, image (PNG/JPG), MP4 or MP3 file.")
    # Read in chunks so an oversized upload is rejected without being held in memory.
    chunks, file_size = [], 0
    while True:
        chunk = file.file.read(1024 * 1024)
        if not chunk:
            break
        file_size += len(chunk)
        if file_size > MAX_UPLOAD:
            raise HTTPException(status_code=413, detail="File too large. Maximum size is 20 MB.")
        chunks.append(chunk)
    file_content = b"".join(chunks)

    file_base64 = base64.b64encode(file_content).decode("utf-8")
    
    publication.file_data = file_base64
    publication.file_name = file.filename
    publication.file_size = file_size
    
    session.add(publication)
    session.commit()
    
    return {"status": "uploaded", "file_name": file.filename, "file_size": file_size}


# --- Admin: Update Publication ---

@router.put("/{publication_id}")
def update_publication(
    publication_id: int,
    payload: PublicationUpdate,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Update a publication (admin only)."""
    publication = session.get(Publication, publication_id)
    if not publication:
        raise HTTPException(status_code=404, detail="Publication not found")
    
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(publication, field, value)
    
    publication.updated_at = datetime.now(timezone.utc).isoformat()
    session.add(publication)
    session.commit()
    session.refresh(publication)
    
    return {"status": "updated", "publication_id": publication_id}


# --- Admin: Delete Publication ---

@router.delete("/{publication_id}")
def delete_publication(
    publication_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Delete a publication (admin only)."""
    publication = session.get(Publication, publication_id)
    if not publication:
        raise HTTPException(status_code=404, detail="Publication not found")
    
    for view in session.exec(select(PublicationView).where(PublicationView.publication_id == publication_id)).all():
        session.delete(view)
    session.delete(publication)
    session.commit()

    return {"status": "deleted", "publication_id": publication_id}


# --- Admin: List All Publications ---

@router.get("/admin/list")
def admin_list_publications(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """List all publications including drafts (admin only)."""
    publications = session.exec(
        select(Publication).order_by(Publication.id.desc()).offset((page - 1) * limit).limit(limit)
    ).all()
    
    return {
        "publications": [
            {
                "id": p.id,
                "title": p.title,
                "description": p.description,
                "content_type": p.content_type,
                "category": p.category,
                "author_name": p.author_name,
                "is_published": p.is_published,
                "view_count": p.view_count,
                "created_at": p.created_at,
            }
            for p in publications
        ],
        "page": page,
        "limit": limit,
    }


# --- Signed-in users: List Publications ---

@router.get("/")
def list_publications(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
    category: Optional[str] = None,
    content_type: Optional[str] = None,
    search: Optional[str] = Query(None, max_length=100),
    sort: str = Query("newest", pattern="^(newest|oldest|popular|title)$"),
    include_drafts: bool = False,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Published items for readers; administrators may also ask for drafts.

    Filtering is done in Python: the table is small, and JSON tag matching is
    not portable between SQLite and PostgreSQL (the old ``tags.contains``
    query failed on PostgreSQL).
    """
    rows = session.exec(select(Publication)).all()
    if not (include_drafts and current_user.role == "admin"):
        rows = [p for p in rows if p.is_published]
    if category:
        rows = [p for p in rows if p.category == category]
    if content_type:
        rows = [p for p in rows if p.content_type == content_type]
    if search and search.strip():
        terms = search.lower().split()
        def hay(p: Publication) -> str:
            return " ".join([p.title or "", p.description or "", p.author_name or "", " ".join(p.tags or [])]).lower()
        rows = [p for p in rows if all(t in hay(p) for t in terms)]

    if sort == "popular":
        rows.sort(key=lambda p: (-(p.view_count or 0), -(p.id or 0)))
    elif sort == "oldest":
        rows.sort(key=lambda p: p.id or 0)
    elif sort == "title":
        rows.sort(key=lambda p: (p.title or "").lower())
    else:
        rows.sort(key=lambda p: -(p.id or 0))

    counts: dict[str, int] = {}
    for p in rows:
        counts[p.category or "other"] = counts.get(p.category or "other", 0) + 1
    total = len(rows)
    page_rows = rows[(page - 1) * limit: page * limit]
    return {
        "publications": [_present(p) for p in page_rows],
        "page": page,
        "limit": limit,
        "total": total,
        "has_more": page * limit < total,
    }


@router.post("/{publication_id}/open")
def record_open(
    publication_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Count a reader opening an item (once per reader), without sending the file."""
    publication = session.get(Publication, publication_id)
    if not publication or not publication.is_published:
        raise HTTPException(status_code=404, detail="Publication not found")
    seen = session.exec(
        select(PublicationView).where(
            PublicationView.publication_id == publication_id,
            PublicationView.user_id == current_user.id,
        )
    ).first()
    if not seen:
        session.add(PublicationView(publication_id=publication_id, user_id=current_user.id))
        publication.view_count += 1
        session.add(publication)
        session.commit()
    return {"view_count": publication.view_count}


# --- Public: Get Single Publication ---

@router.get("/{publication_id}")
def get_publication(
    publication_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Get a single publication and track the view."""
    publication = session.get(Publication, publication_id)
    if not publication or not publication.is_published:
        raise HTTPException(status_code=404, detail="Publication not found")
    
    # Track view (one per user per publication)
    existing_view = session.exec(
        select(PublicationView).where(
            PublicationView.publication_id == publication_id,
            PublicationView.user_id == current_user.id,
        )
    ).first()
    
    if not existing_view:
        view = PublicationView(publication_id=publication_id, user_id=current_user.id)
        session.add(view)
        publication.view_count += 1
        session.add(publication)
        session.commit()
    
    return {
        "id": publication.id,
        "title": publication.title,
        "description": publication.description,
        "content_type": publication.content_type,
        "content_url": publication.content_url,
        "file_data": publication.file_data,
        "file_name": publication.file_name,
        "file_size": publication.file_size,
        "thumbnail_url": publication.thumbnail_url,
        "tags": publication.tags,
        "category": publication.category,
        "author_name": publication.author_name,
        "view_count": publication.view_count,
        "created_at": publication.created_at,
    }


# --- Public: Get Publication Categories ---

@router.get("/categories/list")
def list_categories(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Get all publication categories with counts."""
    categories = session.exec(
        select(Publication.category).where(Publication.is_published == True)
    ).all()
    
    category_counts = {}
    for cat in categories:
        if cat:
            category_counts[cat] = category_counts.get(cat, 0) + 1
    
    return {"categories": category_counts}


# --- Public: Get Publication File ---

@router.get("/{publication_id}/download")
def download_publication_file(
    publication_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Download publication file."""
    publication = session.get(Publication, publication_id)
    if not publication or not publication.file_data or (
        not publication.is_published and current_user.role != "admin"
    ):
        raise HTTPException(status_code=404, detail="File not found")
    
    return {
        "file_data": publication.file_data,
        "file_name": publication.file_name,
        "file_size": publication.file_size,
    }
