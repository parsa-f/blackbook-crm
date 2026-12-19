import asyncio
import mimetypes
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from . import models
from .auth import require_auth
from .database import get_db
from .realtime import realtime_manager

UPLOAD_ROOT = Path("/app/uploads")
TEAM_CHAT_UPLOAD_ROOT = UPLOAD_ROOT / "team_chat"
TEAM_CHAT_UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)

MAX_TEAM_CHAT_FILE_BYTES = 50 * 1024 * 1024  # 50 MB per file

BLOCKED_EXTENSIONS = {
    ".html",
    ".htm",
    ".xhtml",
    ".svg",
    ".svgz",
    ".js",
    ".mjs",
    ".cjs",
    ".php",
    ".phtml",
    ".jsp",
    ".asp",
    ".aspx",
    ".exe",
    ".dll",
    ".msi",
    ".bat",
    ".cmd",
    ".sh",
    ".bash",
    ".ps1",
    ".vbs",
    ".scr",
    ".com",
}

INLINE_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif"}
DM_ROOM_RE = re.compile(r"^dm:(\d+):(\d+)$")

router = APIRouter(prefix="/team-chat", tags=["team-chat"], dependencies=[Depends(require_auth)])


class EditMessagePayload(BaseModel):
    body: str


class MarkReadPayload(BaseModel):
    last_read_message_id: int | None = None


def _user_display_name(user: models.User | None) -> str:
    if not user:
        return "همکار"
    full = (user.full_name or "").strip()
    return full if full else (user.username or f"کاربر #{user.id}")


def make_dm_room_key(uid_a: int, uid_b: int) -> str:
    low, high = (uid_a, uid_b) if uid_a <= uid_b else (uid_b, uid_a)
    return f"dm:{low}:{high}"


def parse_dm_room_for_user(room_key: str, user_id: int) -> tuple[str, int] | None:
    """Fast non-DB parser used by WebSocket typing handler."""
    cleaned = (room_key or "").strip().lower()
    m = DM_ROOM_RE.fullmatch(cleaned)
    if not m:
        return None
    u1, u2 = int(m.group(1)), int(m.group(2))
    if u1 == u2 or u1 < 1 or u2 < 1:
        return None
    if user_id not in (u1, u2):
        return None
    peer_id = u2 if user_id == u1 else u1
    return make_dm_room_key(u1, u2), peer_id


def parse_and_authorize_room(
    room_key: str,
    current_user: models.User,
    db: Session,
) -> tuple[str, int, list[int]]:
    """
    Validates private DM room_key ('dm:{low}:{high}') and verifies current_user membership.
    Returns (normalized_room_key, peer_user_id, [u1, u2]).
    """
    cleaned = (room_key or "").strip().lower()
    m = DM_ROOM_RE.fullmatch(cleaned)
    if not m:
        raise HTTPException(status_code=400, detail="شناسه گفتگوی خصوصی نامعتبر است.")

    u1, u2 = int(m.group(1)), int(m.group(2))
    if u1 == u2 or u1 < 1 or u2 < 1:
        raise HTTPException(status_code=400, detail="شناسه گفتگوی خصوصی نامعتبر است.")

    normalized = make_dm_room_key(u1, u2)
    if current_user.id not in (u1, u2):
        raise HTTPException(status_code=403, detail="شما به این گفتگوی خصوصی دسترسی ندارید.")

    peer_id = u2 if current_user.id == u1 else u1
    peer = db.query(models.User).filter(models.User.id == peer_id).first()
    if not peer:
        raise HTTPException(status_code=404, detail="کاربر مورد نظر یافت نشد.")

    return normalized, peer_id, [u1, u2]


def _detect_attachment_kind(ext: str, mime: str) -> str:
    ext_l = (ext or "").lower()
    mime_l = (mime or "").lower()
    if ext_l in INLINE_IMAGE_EXTS or (mime_l.startswith("image/") and ext_l not in BLOCKED_EXTENSIONS):
        return "image"
    if ext_l == ".pdf" or mime_l == "application/pdf":
        return "pdf"
    if ext_l in {".xlsx", ".xls", ".csv", ".ods"} or "spreadsheet" in mime_l or "excel" in mime_l:
        return "excel"
    if ext_l in {".doc", ".docx", ".odt", ".rtf", ".txt", ".md"}:
        return "doc"
    if ext_l in {".zip", ".rar", ".7z", ".tar", ".gz"}:
        return "archive"
    if ext_l in {".mp3", ".ogg", ".wav", ".m4a", ".aac", ".opus"} or mime_l.startswith("audio/"):
        return "audio"
    if ext_l in {".mp4", ".mov", ".webm", ".mkv", ".avi"} or mime_l.startswith("video/"):
        return "video"
    return "file"


def _delete_attachment_from_disk(attachment_path: str | None) -> None:
    if not attachment_path or not attachment_path.startswith("/uploads/team_chat/"):
        return
    try:
        rel = attachment_path.removeprefix("/uploads/")
        target = (UPLOAD_ROOT / rel).resolve()
        if target.is_relative_to(TEAM_CHAT_UPLOAD_ROOT.resolve()) and target.exists() and target.is_file():
            target.unlink(missing_ok=True)
    except Exception:
        pass


def _serialize_message(
    msg: models.TeamChatMessage,
    *,
    users_by_id: dict[int, models.User],
    reply_map: dict[int, models.TeamChatMessage],
    receipts_for_room: list[models.TeamChatReadReceipt],
) -> dict[str, Any]:
    reply_preview = None
    if msg.reply_to_id and msg.reply_to_id in reply_map:
        r = reply_map[msg.reply_to_id]
        reply_preview = {
            "id": r.id,
            "sender_id": r.sender_id,
            "sender_name": r.sender_name,
            "body": (r.body or "")[:180],
            "attachment_name": r.attachment_name,
            "attachment_kind": r.attachment_kind,
        }

    read_by_ids: list[int] = []
    read_by_names: list[str] = []
    for rc in receipts_for_room:
        if rc.user_id == msg.sender_id:
            continue
        if rc.last_read_message_id and rc.last_read_message_id >= msg.id:
            read_by_ids.append(int(rc.user_id))
            u = users_by_id.get(int(rc.user_id))
            read_by_names.append(_user_display_name(u))

    has_attachment = bool(msg.attachment_path and msg.attachment_name)
    return {
        "id": msg.id,
        "room_key": msg.room_key,
        "sender_id": msg.sender_id,
        "sender_name": msg.sender_name,
        "recipient_id": msg.recipient_id,
        "body": msg.body or "",
        "reply_to_id": msg.reply_to_id,
        "reply_to": reply_preview,
        "has_attachment": has_attachment,
        "attachment_name": msg.attachment_name,
        "attachment_mime": msg.attachment_mime,
        "attachment_size": msg.attachment_size,
        "attachment_kind": msg.attachment_kind,
        "attachment_url": f"/team-chat/attachments/{msg.id}" if has_attachment else None,
        "attachment_download_url": f"/team-chat/attachments/{msg.id}?download=1" if has_attachment else None,
        "is_edited": bool(msg.is_edited),
        "edited_at": msg.edited_at.isoformat() if msg.edited_at else None,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
        "read_by_ids": read_by_ids,
        "read_by_names": read_by_names,
        "read_by_count": len(read_by_ids),
        "is_read_by_other": len(read_by_ids) > 0,
    }


async def _emit_dm_event(
    participant_ids: list[int],
    event_type: str,
    payload: dict[str, Any],
    *,
    origin_client_id: str | None = None,
) -> None:
    await realtime_manager.send_to_users(
        participant_ids,
        event_type,
        payload,
        origin_client_id=origin_client_id,
    )


def _accessible_dm_room_keys(current_user: models.User, db: Session) -> list[str]:
    active_users = db.query(models.User.id).filter(models.User.is_active == True).all()  # noqa: E712
    keys = []
    for (uid,) in active_users:
        if uid != current_user.id:
            keys.append(make_dm_room_key(current_user.id, uid))
    return keys


@router.get("/bootstrap")
def get_team_chat_bootstrap(
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    online_ids = set(realtime_manager.get_online_user_ids())
    users = (
        db.query(models.User)
        .filter(models.User.is_active == True)  # noqa: E712
        .order_by(models.User.id.asc())
        .all()
    )
    users_by_id = {u.id: u for u in users}

    colleagues = []
    room_defs: list[dict[str, Any]] = []

    for u in users:
        display = _user_display_name(u)
        is_online = u.id in online_ids
        colleagues.append(
            {
                "id": u.id,
                "username": u.username,
                "full_name": u.full_name,
                "display_name": display,
                "job_title": u.job_title,
                "role": u.role,
                "is_online": is_online,
                "is_me": u.id == current_user.id,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
            }
        )
        if u.id != current_user.id:
            room_defs.append(
                {
                    "room_key": make_dm_room_key(current_user.id, u.id),
                    "kind": "dm",
                    "title": display,
                    "subtitle": u.job_title or ("مدیر سیستم" if u.role == "admin" else "همکار فروش"),
                    "peer_user_id": u.id,
                    "peer_username": u.username,
                    "is_online": is_online,
                }
            )

    room_keys = [r["room_key"] for r in room_defs]
    my_read_map: dict[str, int] = {}
    room_receipts_map: dict[str, list[models.TeamChatReadReceipt]] = {}
    latest_msgs_by_room: dict[str, models.TeamChatMessage] = {}

    if room_keys:
        all_receipts = (
            db.query(models.TeamChatReadReceipt)
            .filter(models.TeamChatReadReceipt.room_key.in_(room_keys))
            .all()
        )
        for rc in all_receipts:
            room_receipts_map.setdefault(rc.room_key, []).append(rc)
            if rc.user_id == current_user.id and rc.last_read_message_id:
                my_read_map[rc.room_key] = int(rc.last_read_message_id)

        latest_id_rows = (
            db.query(
                models.TeamChatMessage.room_key,
                func.max(models.TeamChatMessage.id).label("max_id"),
            )
            .filter(models.TeamChatMessage.room_key.in_(room_keys))
            .group_by(models.TeamChatMessage.room_key)
            .all()
        )
        max_ids = [int(r.max_id) for r in latest_id_rows if r.max_id]
        if max_ids:
            for m in db.query(models.TeamChatMessage).filter(models.TeamChatMessage.id.in_(max_ids)).all():
                latest_msgs_by_room[m.room_key] = m

    total_unread = 0
    enriched_rooms = []
    for rd in room_defs:
        rk = rd["room_key"]
        my_last_read = my_read_map.get(rk, 0)
        unread_q = db.query(func.count(models.TeamChatMessage.id)).filter(
            models.TeamChatMessage.room_key == rk,
            models.TeamChatMessage.sender_id != current_user.id,
        )
        if my_last_read > 0:
            unread_q = unread_q.filter(models.TeamChatMessage.id > my_last_read)
        unread_count = int(unread_q.scalar() or 0)
        total_unread += unread_count

        last_msg = latest_msgs_by_room.get(rk)
        last_msg_payload = None
        if last_msg:
            last_msg_payload = _serialize_message(
                last_msg,
                users_by_id=users_by_id,
                reply_map={},
                receipts_for_room=room_receipts_map.get(rk, []),
            )

        peer_last_read_id = 0
        if rd["peer_user_id"]:
            for rc in room_receipts_map.get(rk, []):
                if rc.user_id == rd["peer_user_id"] and rc.last_read_message_id:
                    peer_last_read_id = int(rc.last_read_message_id)
                    break

        enriched_rooms.append(
            {
                **rd,
                "unread_count": unread_count,
                "my_last_read_id": my_last_read,
                "peer_last_read_id": peer_last_read_id,
                "last_message": last_msg_payload,
            }
        )

    enriched_rooms.sort(
        key=lambda r: (
            0 if r["unread_count"] > 0 else 1,
            0 if r["last_message"] else 1,
            -(r["last_message"]["id"] if r["last_message"] else 0),
            0 if r["is_online"] else 1,
            r["title"],
        )
    )

    return {
        "me": {
            "id": current_user.id,
            "username": current_user.username,
            "display_name": _user_display_name(current_user),
            "role": current_user.role,
        },
        "online_user_ids": sorted(online_ids),
        "colleagues": colleagues,
        "rooms": enriched_rooms,
        "total_unread": total_unread,
    }


@router.get("/rooms/{room_key}/messages")
def list_room_messages(
    room_key: str,
    before_id: int | None = Query(None),
    limit: int = Query(60, ge=1, le=200),
    search: str = Query(""),
    only_files: bool = Query(False),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    norm_key, _, _ = parse_and_authorize_room(room_key, current_user, db)

    q = db.query(models.TeamChatMessage).filter(models.TeamChatMessage.room_key == norm_key)
    if before_id and before_id > 0:
        q = q.filter(models.TeamChatMessage.id < before_id)
    if only_files:
        q = q.filter(models.TeamChatMessage.attachment_path.isnot(None))
    cleaned_search = (search or "").strip()
    if cleaned_search:
        like_pat = f"%{cleaned_search}%"
        q = q.filter(
            (models.TeamChatMessage.body.ilike(like_pat))
            | (models.TeamChatMessage.attachment_name.ilike(like_pat))
            | (models.TeamChatMessage.sender_name.ilike(like_pat))
        )

    rows = q.order_by(models.TeamChatMessage.id.desc()).limit(limit + 1).all()
    has_more = len(rows) > limit
    rows = rows[:limit]
    rows.reverse()

    reply_ids = {m.reply_to_id for m in rows if m.reply_to_id}
    reply_map: dict[int, models.TeamChatMessage] = {}
    if reply_ids:
        for rm in db.query(models.TeamChatMessage).filter(models.TeamChatMessage.id.in_(reply_ids)).all():
            reply_map[rm.id] = rm

    receipts = (
        db.query(models.TeamChatReadReceipt)
        .filter(models.TeamChatReadReceipt.room_key == norm_key)
        .all()
    )
    users = db.query(models.User).all()
    users_by_id = {u.id: u for u in users}

    serialized = [
        _serialize_message(
            m,
            users_by_id=users_by_id,
            reply_map=reply_map,
            receipts_for_room=receipts,
        )
        for m in rows
    ]

    return {
        "room_key": norm_key,
        "messages": serialized,
        "has_more": has_more,
    }


@router.post("/rooms/{room_key}/messages")
async def send_room_message(
    room_key: str,
    request: Request,
    body: str = Form(""),
    reply_to_id: int | None = Form(None),
    client_temp_id: str | None = Form(None),
    file: UploadFile | None = File(None),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    norm_key, recipient_id, participant_ids = parse_and_authorize_room(room_key, current_user, db)

    clean_body = (body or "").strip()
    if len(clean_body) > 10000:
        raise HTTPException(status_code=400, detail="متن پیام نباید بیش از ۱۰ هزار کاراکتر باشد.")

    has_file = file is not None and bool((file.filename or "").strip())
    if not clean_body and not has_file:
        raise HTTPException(status_code=400, detail="متن پیام یا فایل پیوست نمی‌تواند هر دو خالی باشند.")

    if reply_to_id:
        reply_target = (
            db.query(models.TeamChatMessage)
            .filter(
                models.TeamChatMessage.id == reply_to_id,
                models.TeamChatMessage.room_key == norm_key,
            )
            .first()
        )
        if not reply_target:
            reply_to_id = None

    attachment_path = None
    attachment_name = None
    attachment_mime = None
    attachment_size = None
    attachment_kind = None
    saved_disk_path: Path | None = None

    if has_file and file is not None:
        raw_name = Path(file.filename or "file").name.strip()[:220]
        if not raw_name:
            raw_name = "file"
        ext = Path(raw_name).suffix.lower()[:16]
        if ext in BLOCKED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"ارسال فایل با پسوند {ext} به دلایل امنیتی مجاز نیست.",
            )
        safe_ext = ext if re.fullmatch(r"\.[a-z0-9]{1,12}", ext) else ""
        stored_name = f"{uuid.uuid4().hex}{safe_ext}"
        dest_path = (TEAM_CHAT_UPLOAD_ROOT / stored_name).resolve()
        if not dest_path.is_relative_to(TEAM_CHAT_UPLOAD_ROOT.resolve()):
            raise HTTPException(status_code=400, detail="مسیر ذخیره فایل نامعتبر است.")

        total_bytes = 0
        try:
            with dest_path.open("wb") as out_f:
                while True:
                    chunk = await file.read(1024 * 1024)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if total_bytes > MAX_TEAM_CHAT_FILE_BYTES:
                        raise HTTPException(
                            status_code=413,
                            detail="حجم هر فایل حداکثر ۵۰ مگابایت مجاز است.",
                        )
                    out_f.write(chunk)
            saved_disk_path = dest_path
        except HTTPException:
            dest_path.unlink(missing_ok=True)
            raise
        except Exception:
            dest_path.unlink(missing_ok=True)
            raise HTTPException(status_code=500, detail="خطا در ذخیره فایل روی سرور.")

        guessed_mime = (file.content_type or "").strip()
        if not guessed_mime or guessed_mime == "application/octet-stream":
            guessed_mime = mimetypes.guess_type(raw_name)[0] or "application/octet-stream"

        attachment_path = f"/uploads/team_chat/{stored_name}"
        attachment_name = raw_name
        attachment_mime = guessed_mime[:120]
        attachment_size = total_bytes
        attachment_kind = _detect_attachment_kind(safe_ext, attachment_mime)

    try:
        msg = models.TeamChatMessage(
            room_key=norm_key,
            sender_id=current_user.id,
            sender_name=_user_display_name(current_user),
            recipient_id=recipient_id,
            body=clean_body,
            reply_to_id=reply_to_id,
            attachment_path=attachment_path,
            attachment_name=attachment_name,
            attachment_mime=attachment_mime,
            attachment_size=attachment_size,
            attachment_kind=attachment_kind,
        )
        db.add(msg)
        db.flush()

        # Advance sender's own read receipt
        receipt = (
            db.query(models.TeamChatReadReceipt)
            .filter(
                models.TeamChatReadReceipt.room_key == norm_key,
                models.TeamChatReadReceipt.user_id == current_user.id,
            )
            .first()
        )
        if receipt:
            if not receipt.last_read_message_id or msg.id > receipt.last_read_message_id:
                receipt.last_read_message_id = msg.id
        else:
            db.add(
                models.TeamChatReadReceipt(
                    room_key=norm_key,
                    user_id=current_user.id,
                    last_read_message_id=msg.id,
                )
            )
        db.commit()
        db.refresh(msg)
    except Exception:
        db.rollback()
        if saved_disk_path:
            saved_disk_path.unlink(missing_ok=True)
        raise

    reply_map: dict[int, models.TeamChatMessage] = {}
    if msg.reply_to_id:
        rm = db.query(models.TeamChatMessage).filter(models.TeamChatMessage.id == msg.reply_to_id).first()
        if rm:
            reply_map[rm.id] = rm

    receipts = (
        db.query(models.TeamChatReadReceipt)
        .filter(models.TeamChatReadReceipt.room_key == norm_key)
        .all()
    )
    users_by_id = {u.id: u for u in db.query(models.User).all()}
    serialized = _serialize_message(
        msg,
        users_by_id=users_by_id,
        reply_map=reply_map,
        receipts_for_room=receipts,
    )
    if client_temp_id:
        serialized["client_temp_id"] = client_temp_id[:80]

    origin_client_id = (request.headers.get("x-client-id") or "").strip()[:80]
    asyncio.create_task(
        _emit_dm_event(
            participant_ids,
            "team_chat_message",
            {
                "room_key": norm_key,
                "message": serialized,
            },
            origin_client_id=origin_client_id,
        )
    )

    return serialized


@router.patch("/messages/{message_id}")
async def edit_team_chat_message(
    message_id: int,
    payload: EditMessagePayload,
    request: Request,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    msg = db.query(models.TeamChatMessage).filter(models.TeamChatMessage.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="پیام یافت نشد.")

    norm_key, _, participant_ids = parse_and_authorize_room(msg.room_key, current_user, db)
    if msg.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="فقط فرستنده پیام می‌تواند آن را ویرایش کند.")

    new_body = (payload.body or "").strip()
    if not new_body and not msg.attachment_path:
        raise HTTPException(status_code=400, detail="متن پیام نمی‌تواند خالی باشد.")
    if len(new_body) > 10000:
        raise HTTPException(status_code=400, detail="متن پیام بیش از حد طولانی است.")

    msg.body = new_body
    msg.is_edited = True
    msg.edited_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(msg)

    reply_map: dict[int, models.TeamChatMessage] = {}
    if msg.reply_to_id:
        rm = db.query(models.TeamChatMessage).filter(models.TeamChatMessage.id == msg.reply_to_id).first()
        if rm:
            reply_map[rm.id] = rm
    receipts = (
        db.query(models.TeamChatReadReceipt)
        .filter(models.TeamChatReadReceipt.room_key == norm_key)
        .all()
    )
    users_by_id = {u.id: u for u in db.query(models.User).all()}
    serialized = _serialize_message(
        msg,
        users_by_id=users_by_id,
        reply_map=reply_map,
        receipts_for_room=receipts,
    )

    origin_client_id = (request.headers.get("x-client-id") or "").strip()[:80]
    asyncio.create_task(
        _emit_dm_event(
            participant_ids,
            "team_chat_edited",
            {
                "room_key": norm_key,
                "message": serialized,
            },
            origin_client_id=origin_client_id,
        )
    )
    return serialized


@router.delete("/messages/{message_id}")
async def delete_team_chat_message(
    message_id: int,
    request: Request,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    msg = db.query(models.TeamChatMessage).filter(models.TeamChatMessage.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="پیام یافت نشد.")

    norm_key, _, participant_ids = parse_and_authorize_room(msg.room_key, current_user, db)
    if msg.sender_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="شما مجاز به حذف این پیام نیستید.")

    att_path = msg.attachment_path
    msg_id = msg.id
    db.delete(msg)
    db.commit()
    _delete_attachment_from_disk(att_path)

    origin_client_id = (request.headers.get("x-client-id") or "").strip()[:80]
    asyncio.create_task(
        _emit_dm_event(
            participant_ids,
            "team_chat_deleted",
            {
                "room_key": norm_key,
                "message_id": msg_id,
            },
            origin_client_id=origin_client_id,
        )
    )
    return {"ok": True, "deleted_id": msg_id, "room_key": norm_key}


@router.post("/rooms/{room_key}/read")
async def mark_room_read(
    room_key: str,
    payload: MarkReadPayload,
    request: Request,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    norm_key, _, participant_ids = parse_and_authorize_room(room_key, current_user, db)

    target_id = payload.last_read_message_id
    if not target_id:
        max_id = (
            db.query(func.max(models.TeamChatMessage.id))
            .filter(models.TeamChatMessage.room_key == norm_key)
            .scalar()
        )
        target_id = int(max_id) if max_id else 0

    if not target_id or target_id <= 0:
        return {"ok": True, "room_key": norm_key, "last_read_message_id": 0}

    receipt = (
        db.query(models.TeamChatReadReceipt)
        .filter(
            models.TeamChatReadReceipt.room_key == norm_key,
            models.TeamChatReadReceipt.user_id == current_user.id,
        )
        .first()
    )
    changed = False
    if receipt:
        if not receipt.last_read_message_id or target_id > receipt.last_read_message_id:
            receipt.last_read_message_id = target_id
            changed = True
    else:
        db.add(
            models.TeamChatReadReceipt(
                room_key=norm_key,
                user_id=current_user.id,
                last_read_message_id=target_id,
            )
        )
        changed = True

    if changed:
        db.commit()
        origin_client_id = (request.headers.get("x-client-id") or "").strip()[:80]
        asyncio.create_task(
            _emit_dm_event(
                participant_ids,
                "team_chat_read",
                {
                    "room_key": norm_key,
                    "reader_id": current_user.id,
                    "reader_name": _user_display_name(current_user),
                    "last_read_message_id": target_id,
                },
                origin_client_id=origin_client_id,
            )
        )

    return {"ok": True, "room_key": norm_key, "last_read_message_id": target_id}


@router.get("/files")
def list_team_chat_files(
    room_key: str = Query(""),
    kind: str = Query("all"),
    search: str = Query(""),
    limit: int = Query(120, ge=1, le=300),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    if room_key.strip():
        norm_key, _, _ = parse_and_authorize_room(room_key, current_user, db)
        allowed_keys = [norm_key]
    else:
        allowed_keys = _accessible_dm_room_keys(current_user, db)

    if not allowed_keys:
        return {"files": [], "count": 0, "total_bytes": 0}

    q = db.query(models.TeamChatMessage).filter(
        models.TeamChatMessage.room_key.in_(allowed_keys),
        models.TeamChatMessage.attachment_path.isnot(None),
    )
    if kind and kind != "all":
        q = q.filter(models.TeamChatMessage.attachment_kind == kind)
    cleaned_search = (search or "").strip()
    if cleaned_search:
        like_pat = f"%{cleaned_search}%"
        q = q.filter(
            (models.TeamChatMessage.attachment_name.ilike(like_pat))
            | (models.TeamChatMessage.body.ilike(like_pat))
            | (models.TeamChatMessage.sender_name.ilike(like_pat))
        )

    rows = q.order_by(models.TeamChatMessage.id.desc()).limit(limit).all()
    users_by_id = {u.id: u for u in db.query(models.User).all()}

    items = []
    total_bytes = 0
    for m in rows:
        total_bytes += int(m.attachment_size or 0)
        room_title = "همکار"
        match = DM_ROOM_RE.fullmatch(m.room_key or "")
        if match:
            u1, u2 = int(match.group(1)), int(match.group(2))
            peer_id = u2 if current_user.id == u1 else u1
            room_title = _user_display_name(users_by_id.get(peer_id))
        items.append(
            {
                "id": m.id,
                "room_key": m.room_key,
                "room_title": room_title,
                "sender_id": m.sender_id,
                "sender_name": m.sender_name,
                "body": m.body or "",
                "attachment_name": m.attachment_name,
                "attachment_mime": m.attachment_mime,
                "attachment_size": m.attachment_size,
                "attachment_kind": m.attachment_kind,
                "attachment_url": f"/team-chat/attachments/{m.id}",
                "attachment_download_url": f"/team-chat/attachments/{m.id}?download=1",
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
        )

    return {
        "files": items,
        "count": len(items),
        "total_bytes": total_bytes,
    }


@router.delete("/rooms/{room_key}/clear")
async def clear_room_history(
    room_key: str,
    request: Request,
    only_files: bool = Query(False),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    norm_key, _, participant_ids = parse_and_authorize_room(room_key, current_user, db)

    q = db.query(models.TeamChatMessage).filter(models.TeamChatMessage.room_key == norm_key)
    if only_files:
        q = q.filter(models.TeamChatMessage.attachment_path.isnot(None))
    rows = q.all()

    deleted_count = 0
    for m in rows:
        _delete_attachment_from_disk(m.attachment_path)
        if only_files and (m.body or "").strip():
            m.attachment_path = None
            m.attachment_name = None
            m.attachment_mime = None
            m.attachment_size = None
            m.attachment_kind = None
        else:
            db.delete(m)
        deleted_count += 1

    db.commit()

    origin_client_id = (request.headers.get("x-client-id") or "").strip()[:80]
    asyncio.create_task(
        _emit_dm_event(
            participant_ids,
            "team_chat_cleared",
            {
                "room_key": norm_key,
                "only_files": only_files,
                "cleared_by": _user_display_name(current_user),
            },
            origin_client_id=origin_client_id,
        )
    )

    return {
        "ok": True,
        "room_key": norm_key,
        "only_files": only_files,
        "deleted_count": deleted_count,
    }


@router.get("/attachments/{message_id}")
def get_team_chat_attachment(
    message_id: int,
    download: bool = Query(False),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    msg = db.query(models.TeamChatMessage).filter(models.TeamChatMessage.id == message_id).first()
    if not msg or not msg.attachment_path:
        raise HTTPException(status_code=404, detail="فایل مورد نظر یافت نشد.")

    parse_and_authorize_room(msg.room_key, current_user, db)

    rel = msg.attachment_path.removeprefix("/uploads/")
    target = (UPLOAD_ROOT / rel).resolve()
    if not target.is_relative_to(TEAM_CHAT_UPLOAD_ROOT.resolve()) or not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="فایل روی سرور موجود نیست.")

    is_safe_inline_image = (
        not download
        and msg.attachment_kind == "image"
        and target.suffix.lower() in INLINE_IMAGE_EXTS
    )
    media_type = msg.attachment_mime or "application/octet-stream"
    orig_name = (msg.attachment_name or target.name).replace('"', "").replace("\r", "").replace("\n", "")
    ascii_fallback = re.sub(r"[^A-Za-z0-9._-]", "_", orig_name) or target.name
    encoded_name = quote(orig_name)
    disposition_type = "inline" if is_safe_inline_image else "attachment"

    headers = {
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": f"{disposition_type}; filename=\"{ascii_fallback}\"; filename*=UTF-8''{encoded_name}",
        "Cache-Control": "private, max-age=86400",
    }
    return FileResponse(target, media_type=media_type, headers=headers)
