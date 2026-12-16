"""Clinical discussion: one real-time channel per facility.

Staff see and post only in their own facility's channel. Administrators can
read every channel and post into a channel they choose, and can remove any
message (moderation). Every inbound event is validated; a bad event returns an
error to that client and never closes the socket.
"""

import base64
import json
import logging
import re
import time
from collections import defaultdict, deque
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from jose import JWTError, jwt
from sqlmodel import Session, select

from app.db import engine, get_session
from app.models import ChatMessage, User
from app.services.audit import log_action
from app.services.auth import ALGORITHM, SECRET_KEY, is_verified_clinician, require_clinical_user

router = APIRouter(prefix="/chat", tags=["Chat"])
log = logging.getLogger(__name__)

# Bound payloads before they reach the database. Base64 expands bytes by ~4/3.
MAX_TEXT_CHARS = 5_000
MAX_AUDIO_CHARS = 7_000_000  # ~5 MB of audio
MAX_FILE_CHARS = 4_000_000   # ~3 MB document
MAX_HISTORY_MESSAGES = 200
RATE_COUNT, RATE_WINDOW = 15, 10.0  # at most 15 messages per 10 seconds
REACTIONS = {"👍", "✅", "🙏", "❤️", "⚠️", "🔥", "👏", "😮"}  # the app's quick reactions
DELETED_TEXT = "This message was deleted"


class ChatError(ValueError):
    """Validation problem reported back to the sender only."""


class ConnectionManager:
    """Open sockets per user. A user may be connected from several devices."""

    def __init__(self):
        self.sockets: dict[int, list[WebSocket]] = defaultdict(list)
        self.info: dict[int, dict] = {}

    async def connect(self, websocket: WebSocket, user: User):
        await websocket.accept()
        self.sockets[user.id].append(websocket)
        self.info[user.id] = {"name": user.full_name, "role": user.role, "hospital": user.hospital}
        await self.broadcast_presence()

    def disconnect(self, user_id: int, websocket: WebSocket):
        socks = self.sockets.get(user_id, [])
        if websocket in socks:
            socks.remove(websocket)
        if not socks:
            self.sockets.pop(user_id, None)
            self.info.pop(user_id, None)

    def update(self, user: User):
        if user.id in self.info:
            self.info[user.id] = {"name": user.full_name, "role": user.role, "hospital": user.hospital}

    async def _send(self, uid: int, payload: dict):
        for ws in list(self.sockets.get(uid, [])):
            try:
                await ws.send_text(json.dumps(payload))
            except Exception:
                self.disconnect(uid, ws)

    async def broadcast_presence(self):
        # Each facility sees only its own colleagues; administrators see everyone.
        for uid, me in list(self.info.items()):
            visible = [
                {"id": oid, "name": o["name"], "role": o["role"], "hospital": o["hospital"]}
                for oid, o in self.info.items()
                if me["role"] == "admin" or o["hospital"] == me["hospital"]
            ]
            await self._send(uid, {"type": "presence", "online": visible})

    async def broadcast(self, payload: dict, hospital: str):
        """Send to everyone in ``hospital`` plus administrators."""
        for uid, info in list(self.info.items()):
            if info["role"] == "admin" or info["hospital"] == hospital:
                await self._send(uid, payload)

    async def broadcast_to(self, user_ids: list[int], payload: dict):
        for uid in user_ids:
            await self._send(uid, payload)


manager = ConnectionManager()
_recent: dict[int, deque] = defaultdict(deque)


def _visible(msg: ChatMessage, user: User) -> bool:
    """The clinical channel is per facility; administrators moderate all."""
    return user.role == "admin" or msg.sender_hospital == user.hospital


def _present(m: ChatMessage, reply_context: Optional[dict] = None) -> dict:
    deleted = bool(m.is_deleted)
    return {
        "type": "message",
        "id": m.id,
        "sender_id": m.sender_id,
        "sender_name": m.sender_name,
        "sender_role": m.sender_role,
        "sender_hospital": m.sender_hospital,
        "message": DELETED_TEXT if deleted else m.message,
        "audio_data": None if deleted else m.audio_data,
        "file_data": None if deleted else m.file_data,
        "file_name": None if deleted else m.file_name,
        "reply_to_id": m.reply_to_id,
        "reply_context": reply_context,
        "created_at": m.created_at,
        "reactions": m.reactions or [],
        "read_by": m.read_by or [],
        "is_edited": m.is_edited,
        "is_deleted": deleted,
    }


def _int(value: Any, field: str) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ChatError(f"Invalid {field}.")
    if number < 1:
        raise ChatError(f"Invalid {field}.")
    return number


def _clean_file(file_data: str, file_name: str) -> tuple[str, str]:
    raw = file_data.split(",", 1)[1] if file_data.startswith("data:") else file_data
    try:
        head = base64.b64decode(raw[:16] + "=" * (-len(raw[:16]) % 4), validate=False)
    except Exception:
        raise ChatError("The attachment could not be read.")
    if not head.startswith(b"%PDF"):
        raise ChatError("Only PDF documents can be shared.")
    name = re.sub(r"[^A-Za-z0-9 ._-]", "_", (file_name or "document.pdf").replace("\\", "/").split("/")[-1]).strip(" .")[:100]
    if not name.lower().endswith(".pdf"):
        name = (name or "document") + ".pdf"
    return raw, name


def _clean_audio(audio: str) -> str:
    if audio.startswith("data:"):
        if not re.match(r"^data:audio/[a-z0-9.+-]+;base64,", audio):
            raise ChatError("Voice notes must be audio.")
        return audio
    if not re.fullmatch(r"[A-Za-z0-9+/=\s]+", audio[:200]):
        raise ChatError("Voice notes must be audio.")
    return f"data:audio/mp4;base64,{audio}"


def _channel_for(user: User, data: dict, session: Session) -> str:
    """Staff always post to their own facility; administrators choose one."""
    if user.role != "admin":
        return user.hospital
    channel = (data.get("channel") or "").strip()
    if not channel:
        raise ChatError("Choose which facility channel to post in.")
    if channel not in _channels(session):
        raise ChatError("Unknown facility channel.")
    return channel


def _channels(session: Session) -> set[str]:
    staff = session.exec(select(User.hospital).where(User.role != "admin")).all()
    posted = session.exec(select(ChatMessage.sender_hospital)).all()
    return {h for h in [*staff, *posted] if h}


def _rate_ok(user_id: int) -> bool:
    now = time.monotonic()
    q = _recent[user_id]
    while q and now - q[0] > RATE_WINDOW:
        q.popleft()
    if len(q) >= RATE_COUNT:
        return False
    q.append(now)
    return True


@router.get("/channels")
def list_channels(session: Session = Depends(get_session), current_user: User = Depends(require_clinical_user)):
    """Channels the caller can read: their facility, or every facility for administrators."""
    if current_user.role != "admin":
        return [current_user.hospital] if current_user.hospital else []
    return sorted(_channels(session))


@router.get("/messages", response_model=list)
def get_messages(
    channel: Optional[str] = Query(None, max_length=120),
    before_id: Optional[int] = Query(None, ge=1),
    session: Session = Depends(get_session),
    current_user: User = Depends(require_clinical_user),
):
    # Bounded, chronological window: attachments are stored inline as base64,
    # so unbounded history would exhaust mobile memory and bandwidth.
    stmt = select(ChatMessage)
    if current_user.role != "admin":
        stmt = stmt.where(ChatMessage.sender_hospital == current_user.hospital)
    elif channel:
        stmt = stmt.where(ChatMessage.sender_hospital == channel)
    if before_id:
        stmt = stmt.where(ChatMessage.id < before_id)
    rows = list(reversed(session.exec(stmt.order_by(ChatMessage.id.desc()).limit(MAX_HISTORY_MESSAGES)).all()))
    by_id = {m.id: m for m in rows}
    out = []
    for m in rows:
        ctx = None
        original = by_id.get(m.reply_to_id) if m.reply_to_id else None
        if original:
            ctx = {"id": original.id, "sender_name": original.sender_name, "message": DELETED_TEXT if original.is_deleted else original.message}
        out.append(_present(m, ctx))
    return out


@router.websocket("/ws")
async def chat_websocket(websocket: WebSocket, token: str = Query(...)):
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload.get("sub"))
    except (JWTError, ValueError, TypeError):
        await websocket.close(code=1008)
        return

    with Session(engine) as session:
        user = session.get(User, user_id)
        if not user or not user.is_active or not is_verified_clinician(user):
            await websocket.close(code=1008)
            return

        await manager.connect(websocket, user)
        try:
            while True:
                data = await websocket.receive_json()
                # Re-read the account on every event: a suspension, role change
                # or facility change takes effect immediately, not at reconnect.
                session.expire_all()
                user = session.get(User, user_id)
                if not user or not user.is_active or not is_verified_clinician(user):
                    await websocket.send_json({"type": "error", "message": "Your access to the discussion has ended."})
                    await websocket.close(code=1008)
                    break
                manager.update(user)
                if not isinstance(data, dict):
                    continue
                handler = HANDLERS.get(data.get("type"))
                if not handler:
                    continue
                try:
                    await handler(data, user, session)
                except ChatError as exc:
                    await websocket.send_json({"type": "error", "message": str(exc)})
                except Exception:
                    session.rollback()
                    log.exception("chat event failed")
                    await websocket.send_json({"type": "error", "message": "That action could not be completed."})
        except WebSocketDisconnect:
            pass
        finally:
            manager.disconnect(user_id, websocket)
            await manager.broadcast_presence()


async def handle_send(data: dict, user: User, session: Session):
    message_text = (data.get("message") or "").strip() if isinstance(data.get("message"), (str, type(None))) else ""
    audio_data = data.get("audio") or None
    file_data = data.get("file_data") or None
    reply_to_id = data.get("reply_to_id")

    if not message_text and not audio_data and not file_data:
        return
    if not _rate_ok(user.id):
        raise ChatError("You are sending messages too quickly. Wait a few seconds.")
    if len(message_text) > MAX_TEXT_CHARS:
        raise ChatError(f"Message is too long (limit {MAX_TEXT_CHARS} characters).")
    file_name = None
    if audio_data:
        if not isinstance(audio_data, str) or len(audio_data) > MAX_AUDIO_CHARS:
            raise ChatError("Voice message is too large (limit about 5 MB).")
        audio_data = _clean_audio(audio_data)
    if file_data:
        if not isinstance(file_data, str) or len(file_data) > MAX_FILE_CHARS:
            raise ChatError("Attachment is too large (limit about 3 MB).")
        file_data, file_name = _clean_file(file_data, str(data.get("file_name") or ""))

    channel = _channel_for(user, data, session)

    reply_context = None
    if reply_to_id:
        original = session.get(ChatMessage, _int(reply_to_id, "reply"))
        # Replies stay inside one channel: quoting another facility's message would leak it.
        if not original or original.sender_hospital != channel or not _visible(original, user):
            raise ChatError("You can only reply to a message in this channel.")
        reply_context = {"id": original.id, "sender_name": original.sender_name, "message": DELETED_TEXT if original.is_deleted else original.message}
        reply_to_id = original.id

    msg = ChatMessage(
        sender_id=user.id,
        sender_name=user.full_name,
        sender_role=user.role,
        sender_hospital=channel,
        message=message_text,
        audio_data=audio_data,
        file_data=file_data,
        file_name=file_name,
        reply_to_id=reply_to_id or None,
    )
    session.add(msg)
    session.commit()
    session.refresh(msg)
    await manager.broadcast(_present(msg, reply_context), hospital=channel)


def _get_visible(session: Session, data: dict, user: User) -> ChatMessage:
    msg = session.get(ChatMessage, _int(data.get("id"), "message"))
    if not msg or not _visible(msg, user):
        raise ChatError("Message not found.")
    return msg


async def handle_reaction(data: dict, user: User, session: Session):
    emoji = data.get("emoji")
    if emoji not in REACTIONS:
        raise ChatError("Unsupported reaction.")
    msg = _get_visible(session, data, user)
    if msg.is_deleted:
        return
    current = list(msg.reactions or [])
    mine = any(r.get("user_id") == user.id and r.get("emoji") == emoji for r in current)
    reactions = [r for r in current if not (r.get("user_id") == user.id and r.get("emoji") == emoji)]
    if not mine:
        reactions.append({"emoji": emoji, "user_id": user.id, "user_name": user.full_name})
    msg.reactions = reactions
    session.add(msg)
    session.commit()
    await manager.broadcast({"type": "reaction", "id": msg.id, "reactions": reactions}, hospital=msg.sender_hospital)


async def handle_read(data: dict, user: User, session: Session):
    msg = _get_visible(session, data, user)
    read_by = list(msg.read_by or [])
    if user.id in read_by or user.id == msg.sender_id:
        return
    read_by.append(user.id)
    msg.read_by = read_by
    session.add(msg)
    session.commit()
    await manager.broadcast_to([msg.sender_id], {"type": "read", "id": msg.id, "read_by": read_by, "reader_name": user.full_name})


async def handle_edit(data: dict, user: User, session: Session):
    new_message = (data.get("message") or "").strip() if isinstance(data.get("message"), str) else ""
    if not new_message:
        raise ChatError("A message cannot be empty.")
    if len(new_message) > MAX_TEXT_CHARS:
        raise ChatError(f"Message is too long (limit {MAX_TEXT_CHARS} characters).")
    msg = _get_visible(session, data, user)
    if msg.sender_id != user.id:
        raise ChatError("You can only edit your own messages.")
    if msg.is_deleted:
        raise ChatError("A deleted message cannot be edited.")
    msg.message = new_message
    msg.is_edited = True
    session.add(msg)
    session.commit()
    await manager.broadcast({"type": "edit", "id": msg.id, "message": new_message, "is_edited": True}, hospital=msg.sender_hospital)


async def handle_delete(data: dict, user: User, session: Session):
    msg = _get_visible(session, data, user)
    if msg.sender_id != user.id and user.role != "admin":
        raise ChatError("You can only delete your own messages.")
    if msg.is_deleted:
        return
    # Remove the content, attachments included, not just the text.
    msg.is_deleted = True
    msg.message = DELETED_TEXT
    msg.audio_data = None
    msg.file_data = None
    msg.file_name = None
    msg.reactions = []
    session.add(msg)
    if msg.sender_id != user.id:
        log_action(session, "CHAT_MESSAGE_REMOVED", details=f"message {msg.id} by {msg.sender_name} in {msg.sender_hospital}")
    session.commit()
    await manager.broadcast({"type": "delete", "id": msg.id}, hospital=msg.sender_hospital)


HANDLERS = {
    "send": handle_send,
    "reaction": handle_reaction,
    "read": handle_read,
    "edit": handle_edit,
    "delete": handle_delete,
}
