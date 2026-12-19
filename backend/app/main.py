import asyncio
import copy
import csv
import gzip
import hashlib
import hmac
import html
import io
import json
import math
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import time
import uuid
import zipfile
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import quote

import httpx
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from PIL import Image, ImageOps
from typing import Literal
from fastapi import FastAPI, APIRouter, BackgroundTasks, Body, Depends, HTTPException, Query, Request, UploadFile, File, Form, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import StreamingResponse, FileResponse, RedirectResponse, HTMLResponse
from starlette.background import BackgroundTask
from sqlalchemy import text, or_, and_, func, case, delete, insert
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from .database import engine, Base, SessionLocal, get_db, DATABASE_URL
from . import models, schemas
from .utils import (
    normalize_iran_phone,
    extract_iran_phones,
    is_meaningless_value,
    escape_like,
    TEHRAN_TZ,
    canonicalize_iran_phone,
    phone_lookup_variants,
    PERSIAN_ARABIC_TO_EN,
)
from .ai_parser import parse_smart_note
from . import google_sync
from . import catalog_seed_data
from . import catalog_web
from . import catalog_pdf_extractor
from .auth import (
    APP_SECRET_KEY,
    verify_user_login,
    create_access_token,
    decode_access_token,
    require_auth,
    require_admin,
    bootstrap_admin_user,
    get_client_ip,
    hash_password,
    verify_password,
    normalize_username,
    validate_password_strength,
    write_audit_log,
    assert_business_access,
    scope_business_query,
)
from .realtime import realtime_manager
from . import team_chat

SERVER_APP_VERSION = "2.12.2"
SERVER_APP_VERSION_CODE = 18
RELEASE_PUBLISH_TOKEN = os.getenv("RELEASE_PUBLISH_TOKEN", "").strip()

Image.MAX_IMAGE_PIXELS = 25_000_000
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_CATALOG_BYTES = 50 * 1024 * 1024
MAX_CATALOG_CHUNK_BYTES = 5 * 1024 * 1024
MAX_APK_BYTES = 120 * 1024 * 1024
MAX_WHATSAPP_JSON_BYTES = 50 * 1024 * 1024
MAX_TABULAR_BYTES = 15 * 1024 * 1024
MAX_TABULAR_ROWS = 20_000
SAFE_WEBP_FILENAME_RE = re.compile(r"^[a-f0-9]{32}\.webp$")
SAFE_SHARE_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
SAFE_UPLOAD_ID_RE = re.compile(r"^[a-f0-9]{32}$")
ALLOWED_CATALOG_EXTS = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

UPLOAD_ROOT = Path("/app/uploads")
UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
(UPLOAD_ROOT / "avatars").mkdir(parents=True, exist_ok=True)
(UPLOAD_ROOT / "attachments").mkdir(parents=True, exist_ok=True)
(UPLOAD_ROOT / "products").mkdir(parents=True, exist_ok=True)
(UPLOAD_ROOT / "catalogs").mkdir(parents=True, exist_ok=True)
CATALOG_CHUNK_TMP_ROOT = UPLOAD_ROOT / "catalogs_tmp"
CATALOG_CHUNK_TMP_ROOT.mkdir(parents=True, exist_ok=True)
RELEASE_UPLOAD_ROOT = UPLOAD_ROOT / "releases"
RELEASE_UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
APK_CHUNK_TMP_ROOT = UPLOAD_ROOT / "releases_tmp"
APK_CHUNK_TMP_ROOT.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as lock_conn:
        lock_conn.execute(text("SELECT pg_advisory_lock(78451239);"))
        try:
            with engine.begin() as conn:
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm;"))
            Base.metadata.create_all(bind=engine)
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title VARCHAR(120);"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(30);"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS vcard_format VARCHAR(200);"))
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS contact_suffix VARCHAR(20);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_owner_id ON businesses (owner_id);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL;"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS created_by_name VARCHAR(120);"))
                conn.execute(text("ALTER TABLE businesses ALTER COLUMN source TYPE VARCHAR(500);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lead_source VARCHAR(100);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_lead_source ON businesses (lead_source);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS contact_suffix VARCHAR(20);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_contact_suffix ON businesses (contact_suffix);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS stage VARCHAR(20) NOT NULL DEFAULT 'active';"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage ON businesses (stage);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_tier VARCHAR(32);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_tier ON businesses (wa_tier);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_first_msg_date TIMESTAMPTZ;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_first_msg_date ON businesses (wa_first_msg_date);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_last_msg_date TIMESTAMPTZ;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_last_msg_date ON businesses (wa_last_msg_date);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_last_customer_date TIMESTAMPTZ;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_last_customer_date ON businesses (wa_last_customer_date);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_last_out_msg_date TIMESTAMPTZ;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_last_out_msg_date ON businesses (wa_last_out_msg_date);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_last_payment_date TIMESTAMPTZ;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_last_payment_date ON businesses (wa_last_payment_date);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_classification VARCHAR(40);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_classification_manual BOOLEAN NOT NULL DEFAULT FALSE;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_classification ON businesses (wa_classification);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_days_inactive INTEGER;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_wa_days_inactive ON businesses (wa_days_inactive);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_last_sender VARCHAR(32);"))
                priority_col_exists = conn.execute(text(
                    "SELECT 1 FROM information_schema.columns "
                    "WHERE table_name = 'businesses' AND column_name = 'wa_priority_score'"
                )).scalar()
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_needs_reply BOOLEAN NOT NULL DEFAULT FALSE;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_wa_needs_reply ON businesses (stage, wa_needs_reply);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_priority_score INTEGER NOT NULL DEFAULT 0;"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_wa_priority_score ON businesses (stage, wa_priority_score DESC);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_msg_count INTEGER NOT NULL DEFAULT 0;"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS wa_last_preview TEXT;"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS customer_grade VARCHAR(20);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_customer_grade ON businesses (customer_grade);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS customer_role VARCHAR(32);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_customer_role ON businesses (customer_role);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_owner_id ON businesses (stage, owner_id);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_customer_grade ON businesses (stage, customer_grade);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_customer_role ON businesses (stage, customer_role);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_lead_source ON businesses (stage, lead_source);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_wa_classification ON businesses (stage, wa_classification);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_contact_suffix ON businesses (stage, contact_suffix);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_wa_first_msg_date ON businesses (stage, wa_first_msg_date);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_wa_last_msg_date ON businesses (stage, wa_last_msg_date);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_wa_last_customer_date ON businesses (stage, wa_last_customer_date);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_wa_last_out_msg_date ON businesses (stage, wa_last_out_msg_date);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_business_id_id ON whatsapp_messages (business_id, id);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_business_folders_folder_id ON business_folders (folder_id);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_business_folders_business_folder ON business_folders (business_id, folder_id);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS google_resource_name VARCHAR(128);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS google_etag VARCHAR(128);"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS google_created_by_crm BOOLEAN NOT NULL DEFAULT FALSE;"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS google_sync_status VARCHAR(24) NOT NULL DEFAULT 'none';"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_google_resource_name ON businesses (google_resource_name);"))
                conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS google_resource_name VARCHAR(128);"))
                conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS google_etag VARCHAR(128);"))
                conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS google_created_by_crm BOOLEAN NOT NULL DEFAULT FALSE;"))
                conn.execute(text("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS google_sync_status VARCHAR(24) NOT NULL DEFAULT 'none';"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_contacts_google_resource_name ON contacts (google_resource_name);"))
                conn.execute(text("ALTER TABLE interactions ADD COLUMN IF NOT EXISTS created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL;"))
                conn.execute(text("ALTER TABLE interactions ADD COLUMN IF NOT EXISTS created_by_name VARCHAR(120);"))
                conn.execute(text("ALTER TABLE interactions ADD COLUMN IF NOT EXISTS client_request_id VARCHAR(64);"))
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_interactions_biz_client_req ON interactions (business_id, client_request_id) WHERE client_request_id IS NOT NULL;"))
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS client_request_id VARCHAR(64);"))
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_businesses_client_req ON businesses (client_request_id) WHERE client_request_id IS NOT NULL;"))
                conn.execute(text("ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS wa_msg_uid VARCHAR(128);"))
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_messages_uid ON whatsapp_messages (wa_msg_uid) WHERE wa_msg_uid IS NOT NULL;"))
                conn.execute(text(
                    """
                    CREATE TABLE IF NOT EXISTS business_social_contacts (
                        id SERIAL PRIMARY KEY,
                        business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
                        platform VARCHAR(32) NOT NULL,
                        value VARCHAR(160) NOT NULL,
                        note VARCHAR(255),
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    );
                    """
                ))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_business_social_contacts_business_id ON business_social_contacts (business_id);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_business_social_contacts_value ON business_social_contacts (value);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_business_social_contacts_platform ON business_social_contacts (platform);"))
                preferred_col_exists = conn.execute(text(
                    "SELECT 1 FROM information_schema.columns "
                    "WHERE table_name = 'businesses' AND column_name = 'preferred_channel'"
                )).scalar()
                conn.execute(text("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS preferred_channel VARCHAR(32);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_preferred_channel ON businesses (preferred_channel);"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_businesses_stage_preferred_channel ON businesses (stage, preferred_channel);"))
                conn.execute(text("ALTER TABLE catalog_site_settings ADD COLUMN IF NOT EXISTS categories_json JSONB NOT NULL DEFAULT '[]'::jsonb;"))
                conn.execute(text("ALTER TABLE catalog_site_settings ADD COLUMN IF NOT EXISTS seed_revision INTEGER NOT NULL DEFAULT 0;"))
                conn.execute(text("ALTER TABLE catalog_links ADD COLUMN IF NOT EXISTS product_view_count INTEGER NOT NULL DEFAULT 0;"))
                conn.execute(text("ALTER TABLE catalog_links ADD COLUMN IF NOT EXISTS calc_count INTEGER NOT NULL DEFAULT 0;"))
                if not preferred_col_exists:
                    conn.execute(text(
                        "UPDATE businesses SET preferred_channel = 'whatsapp' "
                        "WHERE preferred_channel IS NULL AND (wa_msg_count > 0 OR stage = 'pool');"
                    ))
            with SessionLocal() as db:
                bootstrap_admin_user(db)
                seed_default_templates(db)
                seed_default_folders(db)
                _get_or_create_catalog_site_setting(db)
                primary_admin = (
                    db.query(models.User)
                    .filter(models.User.role == "admin")
                    .order_by(models.User.id.asc())
                    .first()
                )
                if primary_admin:
                    db.execute(
                        text(
                            "UPDATE businesses SET owner_id = COALESCE(created_by_id, :admin_id) "
                            "WHERE owner_id IS NULL AND (stage IS NULL OR stage = 'active')"
                        ),
                        {"admin_id": primary_admin.id},
                    )
                    db.commit()
                # Sync denormalized created_by_name on businesses & interactions with current users.full_name
                db.execute(
                    text(
                        "UPDATE businesses b "
                        "SET created_by_name = COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) "
                        "FROM users u "
                        "WHERE COALESCE(b.created_by_id, b.owner_id) = u.id "
                        "AND b.created_by_name IS DISTINCT FROM COALESCE(NULLIF(TRIM(u.full_name), ''), u.username)"
                    )
                )
                db.execute(
                    text(
                        "UPDATE interactions i "
                        "SET created_by_name = COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) "
                        "FROM users u "
                        "WHERE i.created_by_id = u.id "
                        "AND i.created_by_name IS DISTINCT FROM COALESCE(NULLIF(TRIM(u.full_name), ''), u.username)"
                    )
                )
                db.commit()
                if not priority_col_exists:
                    try:
                        recompute_whatsapp_metrics(db, pool_only=True)
                    except Exception:
                        db.rollback()
        finally:
            lock_conn.execute(text("SELECT pg_advisory_unlock(78451239);"))
    yield


enable_docs = os.getenv("ENABLE_DOCS", "false").lower() == "true"
app = FastAPI(
    title="BlackBook CRM API",
    lifespan=lifespan,
    docs_url="/docs" if enable_docs else None,
    redoc_url="/redoc" if enable_docs else None,
    openapi_url="/openapi.json" if enable_docs else None,
)

PUBLIC_CATALOG_DOMAIN = os.getenv("PUBLIC_CATALOG_DOMAIN", "example.com").strip().lower()
PUBLIC_CATALOG_WWW_DOMAIN = f"www.{PUBLIC_CATALOG_DOMAIN}" if not PUBLIC_CATALOG_DOMAIN.startswith("www.") else PUBLIC_CATALOG_DOMAIN
PUBLIC_CATALOG_ORIGIN = f"https://{PUBLIC_CATALOG_DOMAIN}"

allowed_origins_raw = os.getenv(
    "ALLOWED_ORIGINS",
    f"http://localhost:5173,http://127.0.0.1:5173,http://localhost:48291,http://127.0.0.1:48291,http://localhost,https://localhost,capacitor://localhost,https://crm.example.com,{PUBLIC_CATALOG_ORIGIN},https://{PUBLIC_CATALOG_WWW_DOMAIN}",
)
required_capacitor_origins = [
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    "https://crm.example.com",
    PUBLIC_CATALOG_ORIGIN,
    f"https://{PUBLIC_CATALOG_WWW_DOMAIN}",
]
allowed_origins = []
for origin in [o.strip() for o in allowed_origins_raw.split(",") if o.strip()] + required_capacitor_origins:
    if origin not in allowed_origins:
        allowed_origins.append(origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    p = request.url.path
    if p == "/c" or p.startswith(("/c/", "/p/", "/public/catalog")):
        response.headers.setdefault(
            "Content-Security-Policy",
            f"frame-ancestors 'self' https://crm.example.com {PUBLIC_CATALOG_ORIGIN} https://{PUBLIC_CATALOG_WWW_DOMAIN};",
        )
    else:
        response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(self), geolocation=()")
    if request.url.path.startswith(("/auth", "/users", "/audit-logs")):
        response.headers["Cache-Control"] = "no-store"
    return response


_BIZ_PATH_ID_RE = re.compile(r"^/(?:businesses|pool)/(\d+)(?:/|$)")
_REALTIME_SKIP_PREFIXES = (
    "/auth/",
    "/ws",
    "/team-chat/",
    "/smart-capture/parse",
    "/import/preview",
    "/internal/wa-sync/",
    "/admin/wa-live/",
)


def _classify_realtime_event(path: str) -> tuple[str, int | None]:
    biz_match = _BIZ_PATH_ID_RE.match(path)
    business_id = int(biz_match.group(1)) if biz_match else None
    if path.startswith("/admin/app-release"):
        return "app_release", None
    if path.startswith("/catalog-files"):
        return "catalogs", None
    if path.startswith("/templates"):
        return "templates", None
    if path.startswith("/tags"):
        return "tags", None
    if path.startswith("/folders"):
        return "folders", None
    if path.startswith("/pool"):
        return "pool", business_id
    if path.startswith("/phonebook"):
        return "phonebook", business_id
    if path.startswith("/businesses"):
        return "business", business_id
    return "crm", business_id


@app.middleware("http")
async def realtime_broadcast_middleware(request: Request, call_next):
    response = await call_next(request)
    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and 200 <= response.status_code < 300
        and realtime_manager.active_count > 0
    ):
        path = request.url.path or ""
        if not path.startswith(_REALTIME_SKIP_PREFIXES):
            is_chunk_part = (
                "/chunked/" in path and not path.endswith("/complete")
            ) or (
                "/admin/app-release/apk/" in path and not path.endswith("/complete")
            )
            if not is_chunk_part:
                entity, business_id = _classify_realtime_event(path)
                origin_client_id = (request.headers.get("x-client-id") or "").strip()[:80]
                event_type = "app_release" if entity == "app_release" else "crm_changed"
                asyncio.create_task(
                    realtime_manager.broadcast(
                        event_type,
                        {
                            "entity": entity,
                            "business_id": business_id,
                            "method": request.method,
                        },
                        origin_client_id=origin_client_id,
                    )
                )
    return response


protected = APIRouter(dependencies=[Depends(require_auth)])
admin_router = APIRouter(dependencies=[Depends(require_admin)])


def _serialize_user_profile(user: models.User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "full_name": user.full_name,
        "job_title": user.job_title,
        "phone": user.phone,
        "vcard_format": user.vcard_format or "{business_name} - {contact_name} ({city})",
        "contact_suffix": user.contact_suffix or "",
        "role": user.role,
        "is_active": user.is_active,
        "last_login_at": user.last_login_at,
    }


@app.post("/auth/login")
def login(payload: schemas.LoginRequest, request: Request, db: Session = Depends(get_db)):
    ip_address = get_client_ip(request)
    user = verify_user_login(db, payload.username, payload.password, ip_address)
    token = create_access_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "username": user.username,
        "user": _serialize_user_profile(user),
    }


def _propagate_user_display_name(db: Session, user: models.User) -> None:
    display_name = (user.full_name or "").strip() or user.username
    db.execute(
        text(
            "UPDATE businesses SET created_by_name = :name "
            "WHERE created_by_id = :uid OR (created_by_id IS NULL AND owner_id = :uid)"
        ),
        {"name": display_name, "uid": user.id},
    )
    db.execute(
        text(
            "UPDATE interactions SET created_by_name = :name "
            "WHERE created_by_id = :uid"
        ),
        {"name": display_name, "uid": user.id},
    )


@app.get("/auth/me")
def get_me(current_user: models.User = Depends(require_auth)):
    return _serialize_user_profile(current_user)


@app.patch("/auth/me")
def update_my_profile(
    payload: schemas.ProfileUpdateRequest,
    request: Request,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    data = payload.model_dump(exclude_unset=True)
    new_pw = data.pop("new_password", None)
    cur_pw = data.pop("current_password", None)

    name_changed = False
    if "full_name" in data:
        next_full_name = (data["full_name"] or "").strip()[:120] or None
        if next_full_name != current_user.full_name:
            current_user.full_name = next_full_name
            name_changed = True
    if "job_title" in data:
        current_user.job_title = (data["job_title"] or "").strip()[:120] or None
    if "phone" in data:
        raw_phone = (data["phone"] or "").strip()
        if raw_phone:
            norm = normalize_iran_phone(raw_phone)
            current_user.phone = norm or raw_phone[:30]
        else:
            current_user.phone = None
    if "vcard_format" in data:
        fmt = (data["vcard_format"] or "").strip()[:200]
        current_user.vcard_format = fmt or "{business_name} - {contact_name} ({city})"
    if "contact_suffix" in data:
        current_user.contact_suffix = (data["contact_suffix"] or "").strip()[:20] or None

    new_token = None
    if new_pw:
        if not cur_pw or not verify_password(cur_pw, current_user.password_hash):
            raise HTTPException(status_code=400, detail="رمز عبور فعلی اشتباه است.")
        validate_password_strength(new_pw, current_user.username)
        if verify_password(new_pw, current_user.password_hash):
            raise HTTPException(status_code=400, detail="رمز عبور جدید نباید با رمز فعلی یکسان باشد.")
        current_user.password_hash = hash_password(new_pw)
        current_user.token_version = (current_user.token_version or 1) + 1

    if name_changed:
        _propagate_user_display_name(db, current_user)

    db.commit()
    db.refresh(current_user)

    if new_pw:
        write_audit_log(
            db,
            action="password_changed",
            user=current_user,
            detail="تغییر رمز عبور از پروفایل کاربری",
            ip_address=get_client_ip(request),
        )
        new_token = create_access_token(current_user)

    resp = {"ok": True, "user": _serialize_user_profile(current_user)}
    if new_token:
        resp["access_token"] = new_token
    return resp


@app.post("/auth/change-password")
def change_my_password(
    payload: schemas.ChangePasswordRequest,
    request: Request,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="رمز عبور فعلی اشتباه است.")
    validate_password_strength(payload.new_password, current_user.username)
    if verify_password(payload.new_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="رمز عبور جدید نباید با رمز فعلی یکسان باشد.")

    current_user.password_hash = hash_password(payload.new_password)
    current_user.token_version = (current_user.token_version or 1) + 1
    db.commit()
    db.refresh(current_user)
    write_audit_log(
        db,
        action="password_changed",
        user=current_user,
        detail="تغییر رمز عبور توسط کاربر",
        ip_address=get_client_ip(request),
    )
    new_token = create_access_token(current_user)
    return {"ok": True, "access_token": new_token}


# ==================== ADMIN: USERS & SECURITY LOGS ====================

@admin_router.get("/users", response_model=list[schemas.UserOut])
def list_users(db: Session = Depends(get_db)):
    return db.query(models.User).order_by(models.User.role.asc(), models.User.id.asc()).all()


@admin_router.post("/users", response_model=schemas.UserOut, status_code=201)
def create_user(
    payload: schemas.UserCreate,
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    username = normalize_username(payload.username)
    validate_password_strength(payload.password, username)

    existing = db.query(models.User).filter(models.User.username == username).first()
    if existing:
        raise HTTPException(status_code=409, detail="این نام کاربری قبلاً ثبت شده است.")

    new_user = models.User(
        username=username,
        full_name=(payload.full_name or "").strip()[:120] or None,
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
        token_version=1,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    write_audit_log(
        db,
        action="user_created",
        user=admin_user,
        detail=f"ایجاد کاربر جدید: {new_user.username} ({new_user.role})",
        ip_address=get_client_ip(request),
    )
    return new_user


@admin_router.patch("/users/{user_id}", response_model=schemas.UserOut)
def update_user(
    user_id: int,
    payload: schemas.UserUpdate,
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد.")

    if target.id == admin_user.id:
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="نمی‌توانید حساب کاربری خودتان را غیرفعال کنید.")
        if payload.role and payload.role != "admin":
            raise HTTPException(status_code=400, detail="نمی‌توانید دسترسی ادمین خودتان را حذف کنید.")

    if (payload.is_active is False or (payload.role and payload.role != "admin")) and target.role == "admin":
        other_active_admins = (
            db.query(func.count(models.User.id))
            .filter(
                models.User.id != target.id,
                models.User.role == "admin",
                models.User.is_active.is_(True),
            )
            .scalar()
            or 0
        )
        if other_active_admins == 0:
            raise HTTPException(status_code=400, detail="سیستم باید حداقل یک ادمین فعال داشته باشد.")

    changes = []
    name_changed = False
    if payload.full_name is not None:
        next_full_name = payload.full_name.strip()[:120] or None
        if next_full_name != target.full_name:
            target.full_name = next_full_name
            name_changed = True
            changes.append("نام")
    if payload.role is not None and payload.role != target.role:
        target.role = payload.role
        target.token_version = (target.token_version or 1) + 1
        changes.append(f"نقش={payload.role}")
    if payload.is_active is not None and payload.is_active != target.is_active:
        target.is_active = payload.is_active
        if not payload.is_active:
            target.token_version = (target.token_version or 1) + 1
        changes.append(f"وضعیت={'فعال' if payload.is_active else 'غیرفعال'}")
    if payload.unlock:
        target.failed_login_attempts = 0
        target.locked_until = None
        changes.append("رفع قفل")

    if name_changed:
        _propagate_user_display_name(db, target)

    db.commit()
    db.refresh(target)
    if changes:
        write_audit_log(
            db,
            action="user_updated",
            user=admin_user,
            detail=f"ویرایش {target.username}: {', '.join(changes)}",
            ip_address=get_client_ip(request),
        )
    return target


@admin_router.post("/users/{user_id}/reset-password")
def reset_user_password(
    user_id: int,
    payload: schemas.UserPasswordReset,
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد.")
    validate_password_strength(payload.new_password, target.username)

    target.password_hash = hash_password(payload.new_password)
    target.token_version = (target.token_version or 1) + 1
    target.failed_login_attempts = 0
    target.locked_until = None
    db.commit()
    write_audit_log(
        db,
        action="user_password_reset",
        user=admin_user,
        detail=f"بازنشانی رمز عبور کاربر: {target.username}",
        ip_address=get_client_ip(request),
    )
    return {"ok": True}


@admin_router.delete("/users/{user_id}")
def delete_user(
    user_id: int,
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد.")
    if target.id == admin_user.id:
        raise HTTPException(status_code=400, detail="نمی‌توانید حساب کاربری خودتان را حذف کنید.")
    if target.role == "admin":
        other_active_admins = (
            db.query(func.count(models.User.id))
            .filter(
                models.User.id != target.id,
                models.User.role == "admin",
                models.User.is_active.is_(True),
            )
            .scalar()
            or 0
        )
        if other_active_admins == 0:
            raise HTTPException(status_code=400, detail="نمی‌توانید تنها ادمین سیستم را حذف کنید.")

    deleted_username = target.username
    db.delete(target)
    db.commit()
    write_audit_log(
        db,
        action="user_deleted",
        user=admin_user,
        detail=f"حذف کاربر: {deleted_username}",
        ip_address=get_client_ip(request),
    )
    return {"ok": True}


@admin_router.get("/audit-logs", response_model=list[schemas.AuditLogOut])
def list_audit_logs(limit: int = Query(100, ge=1, le=300), db: Session = Depends(get_db)):
    return (
        db.query(models.AuditLog)
        .order_by(models.AuditLog.created_at.desc(), models.AuditLog.id.desc())
        .limit(limit)
        .all()
    )


@protected.get("/uploads/{subfolder}/{filename}")
def serve_upload(
    subfolder: str,
    filename: str,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    if subfolder not in ("avatars", "attachments"):
        raise HTTPException(status_code=404, detail="فایل پیدا نشد.")
    safe_name = Path(filename).name
    if not SAFE_WEBP_FILENAME_RE.fullmatch(safe_name):
        raise HTTPException(status_code=404, detail="فایل پیدا نشد.")

    if current_user.role != "admin":
        rel_path = f"/uploads/{subfolder}/{safe_name}"
        if subfolder == "avatars":
            biz = db.query(models.Business).filter(models.Business.avatar_path == rel_path).first()
            assert_business_access(biz, current_user)
        else:
            att = (
                db.query(models.Attachment)
                .options(joinedload(models.Attachment.business))
                .filter(models.Attachment.file_path == rel_path)
                .first()
            )
            assert_business_access(att.business if att else None, current_user)

    target = (UPLOAD_ROOT / subfolder / safe_name).resolve()
    if not target.is_relative_to(UPLOAD_ROOT.resolve()) or not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="فایل پیدا نشد.")
    return FileResponse(target)


# ==================== HELPERS ====================

def save_image_as_webp(file_bytes: bytes, subfolder: str, max_size: int = 1600) -> str:
    if len(file_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="حجم تصویر نباید بیشتر از ۱۰ مگابایت باشد.")
    try:
        img = Image.open(io.BytesIO(file_bytes))
        img = ImageOps.exif_transpose(img)
    except Exception:
        raise HTTPException(status_code=400, detail="فایل ارسال‌شده یک تصویر معتبر نیست یا ابعاد آن بیش از حد مجاز است.")

    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGB")

    img.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
    # Strip all EXIF / XMP / PNG text / AI-generator metadata cleanly
    clean_img = Image.frombytes(img.mode, img.size, img.tobytes())

    filename = f"{uuid.uuid4().hex}.webp"
    dest_path = UPLOAD_ROOT / subfolder / filename
    clean_img.save(dest_path, format="WEBP", quality=85, method=4)
    return f"/uploads/{subfolder}/{filename}"


def _read_excel_sheet(ws) -> tuple[list[str], list[dict]]:
    raw_rows = list(ws.iter_rows(values_only=True))
    if not raw_rows:
        return [], []

    header_row = raw_rows[0]
    headers = []
    col_indices = []
    for idx, cell in enumerate(header_row):
        name = str(cell).strip() if cell is not None else ""
        if name:
            headers.append(name)
            col_indices.append(idx)

    rows = []
    for r in raw_rows[1:]:
        row_dict = {}
        has_val = False
        for h, idx in zip(headers, col_indices):
            val = r[idx] if idx < len(r) else None
            if val is not None:
                if isinstance(val, float) and val.is_integer():
                    val_str = str(int(val))
                else:
                    val_str = str(val).strip()
                if val_str:
                    row_dict[h] = val_str
                    has_val = True
                else:
                    row_dict[h] = ""
            else:
                row_dict[h] = ""
        if has_val:
            rows.append(row_dict)
    return headers, rows


def parse_tabular_file(
    filename: str, content: bytes, sheet_name: str | None = None
) -> tuple[list[str], list[dict], list[str], str]:
    """
    برمی‌گرداند: (headers, rows, available_sheets, selected_sheet)
    اگر sheet_name == '__ALL__' باشد، همه شیت‌های اکسل با هم ادغام می‌شوند.
    """
    if len(content) > MAX_TABULAR_BYTES:
        raise HTTPException(status_code=413, detail="حجم فایل اکسل/CSV نباید بیشتر از ۱۵ مگابایت باشد.")

    ext = (Path(filename or "").suffix or "").lower()

    if ext == ".csv":
        decoded = None
        for enc in ("utf-8-sig", "utf-8", "cp1256", "latin-1"):
            try:
                decoded = content.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if decoded is None:
            raise HTTPException(status_code=400, detail="امکان خواندن انکودینگ فایل CSV وجود ندارد.")

        reader = csv.DictReader(io.StringIO(decoded))
        headers = [h.strip() for h in (reader.fieldnames or []) if h and h.strip()]
        rows = []
        for raw_row in reader:
            cleaned = {
                (k.strip() if k else ""): (v.strip() if isinstance(v, str) else v)
                for k, v in raw_row.items()
                if k and k.strip()
            }
            if any(str(v).strip() for v in cleaned.values() if v is not None):
                rows.append(cleaned)
                if len(rows) > MAX_TABULAR_ROWS:
                    raise HTTPException(status_code=400, detail=f"تعداد ردیف‌ها نمی‌تواند بیشتر از {MAX_TABULAR_ROWS} باشد.")
        return headers, rows, ["CSV"], "CSV"

    if ext in (".xlsx", ".xlsm"):
        try:
            wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        except Exception:
            raise HTTPException(status_code=400, detail="فایل اکسل معتبر نیست یا خراب است.")

        sheet_names = list(wb.sheetnames)
        if not sheet_names:
            wb.close()
            return [], [], [], ""

        if sheet_name == "__ALL__":
            all_headers = []
            all_rows = []
            for sname in sheet_names:
                h_list, r_list = _read_excel_sheet(wb[sname])
                for h in h_list:
                    if h not in all_headers:
                        all_headers.append(h)
                for row in r_list:
                    row["__sheet__"] = sname
                    all_rows.append(row)
                    if len(all_rows) > MAX_TABULAR_ROWS:
                        wb.close()
                        raise HTTPException(status_code=400, detail=f"تعداد ردیف‌ها نمی‌تواند بیشتر از {MAX_TABULAR_ROWS} باشد.")
            wb.close()
            return all_headers, all_rows, sheet_names, "__ALL__"

        target_sheet = sheet_name if (sheet_name and sheet_name in sheet_names) else sheet_names[0]
        headers, rows = _read_excel_sheet(wb[target_sheet])
        wb.close()
        if len(rows) > MAX_TABULAR_ROWS:
            raise HTTPException(status_code=400, detail=f"تعداد ردیف‌ها نمی‌تواند بیشتر از {MAX_TABULAR_ROWS} باشد.")
        return headers, rows, sheet_names, target_sheet

    raise HTTPException(status_code=400, detail="فقط فایل‌های .xlsx و .csv پشتیبانی می‌شوند.")


def guess_column_mapping(headers: list[str]) -> dict[str, str]:
    rules = {
        "name": ["نام فروشگاه", "نام مجموعه", "نام شرکت", "فروشگاه", "شرکت", "کسب", "عنوان", "name", "title", "business", "company"],
        "phone": ["موبایل", "همراه", "واتساپ", "mobile", "whatsapp", "cell"],
        "secondary_phone": ["تلفن ثابت", "ثابت", "تلفن", "شماره", "تماس", "phone", "tel", "landline"],
        "contact_name": ["مدیر", "مسئول", "رابط", "contact", "manager", "owner"],
        "city": ["شهر", "استان", "city", "province"],
        "district": ["منطقه", "محله", "بازار", "خیابان", "district", "area"],
        "address": ["آدرس", "نشانی", "address", "location"],
        "source": ["منبع", "سورس", "source", "origin"],
    }
    suggested = {}
    used = set()
    for field, keywords in rules.items():
        for kw in keywords:
            matched = None
            for h in headers:
                if h in used:
                    continue
                h_low = h.lower()
                # ستون‌های لینک/آدرس اینترنتی نباید به عنوان «منبع» کوتاه مپ شوند
                if field == "source" and any(x in h_low for x in ("لینک", "link", "url", "سایت", "http")):
                    continue
                if kw in h_low:
                    matched = h
                    break
            if matched:
                suggested[field] = matched
                used.add(matched)
                break

    # اگر ستون موبایل نبود ولی تلفن/شماره در secondary_phone پیدا شد، جابجاش کن به phone
    if "phone" not in suggested and "secondary_phone" in suggested:
        suggested["phone"] = suggested.pop("secondary_phone")

    return suggested


DEFAULT_MESSAGE_TEMPLATES = [
    {
        "title": "ارسال کاتالوگ و معرفی",
        "category": "intro",
        "body": (
            "سلام {contact_name} عزیز، وقتتون بخیر.\n"
            "من {user_name} هستم. حسب صحبتی که داشتیم، کاتالوگ و معرفی محصولاتمون رو خدمتتون ارسال می‌کنم.\n"
            "خوشحال می‌شم اگر سوالی درباره همکاری با {business_name} داشتید در خدمتتون باشم."
        ),
    },
    {
        "title": "ارسال لیست قیمت",
        "category": "pricing",
        "body": (
            "سلام {contact_name} عزیز، وقت بخیر.\n"
            "لیست قیمت به‌روزرسانی‌شده محصولات رو جهت بررسی در مجموعه {business_name} براتون ارسال می‌کنم.\n"
            "برای استعلام موجودی و شرایط همکاری در خدمتتون هستم.\n"
            "{user_name}"
        ),
    },
    {
        "title": "پیگیری پس از تماس",
        "category": "followup",
        "body": (
            "سلام {contact_name} عزیز، خسته نباشید.\n"
            "پیرو تماس قبلی با {business_name} مزاحم شدم؛ خواستم ببینم فرصت شد موارد ارسالی رو بررسی بفرمایید؟\n"
            "منتظر خبرتون هستم.\n"
            "{user_name}"
        ),
    },
    {
        "title": "ارسال لوکیشن و اطلاعات تماس",
        "category": "info",
        "body": (
            "سلام {contact_name} عزیز.\n"
            "اطلاعات تماس و آدرس دفتر/انبار ما جهت هماهنگی‌های بعدی مجموعه {business_name} خدمتتون ارسال می‌شه.\n"
            "هر زمان امری بود در دسترس هستم.\n"
            "{user_name}"
        ),
    },
]


def seed_default_templates(db: Session) -> None:
    if db.query(models.MessageTemplate).count() > 0:
        return
    for item in DEFAULT_MESSAGE_TEMPLATES:
        db.add(
            models.MessageTemplate(
                title=item["title"],
                body=item["body"],
                category=item["category"],
                user_id=None,
            )
        )
    db.commit()


DEFAULT_FOLDERS = [
    ("فعال", "emerald", True),
    ("غیر فعال", "slate", True),
    ("استخری", "cyan", True),
    ("موتورخانه و گرمایش", "orange", True),
    ("پمپ آب خانگی و تحت فشار", "blue", True),
    ("موتور برق و ژنراتور", "amber", True),
]


def seed_default_folders(db: Session) -> None:
    existing_names = {f.name for f in db.query(models.Folder).all()}
    added = False
    for name, color, is_system in DEFAULT_FOLDERS:
        if name not in existing_names:
            db.add(models.Folder(name=name, color=color, is_system=is_system))
            added = True
    if added:
        db.commit()


def _tehran_day_bounds(now_utc: datetime | None = None) -> tuple[datetime, datetime]:
    now_teh = (now_utc or datetime.now(timezone.utc)).astimezone(TEHRAN_TZ)
    today_start_teh = now_teh.replace(hour=0, minute=0, second=0, microsecond=0)
    tomorrow_start_teh = today_start_teh + timedelta(days=1)
    return today_start_teh.astimezone(timezone.utc), tomorrow_start_teh.astimezone(timezone.utc)


def _classify_followup_bucket(
    dt: datetime | None,
    today_start_utc: datetime,
    tomorrow_start_utc: datetime,
) -> str | None:
    if dt is None:
        return None
    if dt < today_start_utc:
        return "overdue"
    if dt < tomorrow_start_utc:
        return "today"
    return "upcoming"


def _active_followup_subquery(db: Session, scoped_biz_ids_sq=None):
    """
    برگرداندن آخرین زمان پیگیری فعال (next_followup_at) به ازای هر مشتری.
    اگر آخرین تعامل کلی مشتری 'not_interested' و بدون زمان پیگیری باشد، از صف پیگیری حذف می‌شود.
    """
    followups_q = db.query(
        models.Interaction.business_id.label("business_id"),
        models.Interaction.next_followup_at.label("next_followup_at"),
        func.row_number()
        .over(
            partition_by=models.Interaction.business_id,
            order_by=(models.Interaction.created_at.desc(), models.Interaction.id.desc()),
        )
        .label("rn"),
    ).filter(models.Interaction.next_followup_at.isnot(None))
    if scoped_biz_ids_sq is not None:
        followups_q = followups_q.filter(models.Interaction.business_id.in_(scoped_biz_ids_sq))
    ranked_followups = followups_q.subquery()

    latest_q = db.query(
        models.Interaction.business_id.label("business_id"),
        models.Interaction.status.label("latest_status"),
        models.Interaction.next_followup_at.label("latest_followup"),
        func.row_number()
        .over(
            partition_by=models.Interaction.business_id,
            order_by=(models.Interaction.created_at.desc(), models.Interaction.id.desc()),
        )
        .label("rn"),
    )
    if scoped_biz_ids_sq is not None:
        latest_q = latest_q.filter(models.Interaction.business_id.in_(scoped_biz_ids_sq))
    ranked_latest = latest_q.subquery()

    return (
        db.query(
            ranked_followups.c.business_id.label("business_id"),
            ranked_followups.c.next_followup_at.label("next_followup_at"),
        )
        .join(
            ranked_latest,
            and_(
                ranked_latest.c.business_id == ranked_followups.c.business_id,
                ranked_latest.c.rn == 1,
            ),
        )
        .filter(
            ranked_followups.c.rn == 1,
            or_(
                ranked_latest.c.latest_status != "not_interested",
                ranked_latest.c.latest_followup.isnot(None),
            ),
        )
        .subquery()
    )


def _clean_social_value(raw: str | None) -> str:
    cleaned = str(raw or "").translate(PERSIAN_ARABIC_TO_EN).strip()
    if not cleaned:
        return ""
    if not re.search(r"[A-Za-z\u0600-\u06FF@]", cleaned):
        norm = normalize_iran_phone(cleaned)
        if norm:
            return norm
    return cleaned[:160]


def _extract_social_phone_variants(cleaned_value: str) -> list[str]:
    if not cleaned_value or re.search(r"[A-Za-z\u0600-\u06FF@]", cleaned_value):
        return []
    return phone_lookup_variants(cleaned_value)


def _find_duplicate_business_by_phone(
    db: Session,
    raw_phone: str | None,
    exclude_business_id: int | None = None,
) -> models.Business | None:
    variants = phone_lookup_variants(raw_phone)
    if not variants:
        return None

    biz_q = db.query(models.Business).filter(models.Business.phone_normalized.in_(variants))
    if exclude_business_id is not None:
        biz_q = biz_q.filter(models.Business.id != exclude_business_id)
    dup = biz_q.first()
    if dup:
        return dup

    social_q = (
        db.query(models.BusinessSocialContact)
        .options(joinedload(models.BusinessSocialContact.business))
        .filter(models.BusinessSocialContact.value.in_(variants))
    )
    if exclude_business_id is not None:
        social_q = social_q.filter(models.BusinessSocialContact.business_id != exclude_business_id)
    social_dup = social_q.first()
    return social_dup.business if social_dup else None


def _raise_duplicate_business_error(duplicate: models.Business, current_user: models.User) -> None:
    is_shared_vault = duplicate.stage in ("pool", "phonebook") and duplicate.owner_id is None
    if current_user.role == "admin" or duplicate.owner_id == current_user.id or is_shared_vault:
        stage_msg = (
            "این شماره قبلاً در بایگانی واتساپ ثبت شده است."
            if duplicate.stage == "pool"
            else "این شماره قبلاً در مخاطبین گوشی ثبت شده است."
            if duplicate.stage == "phonebook"
            else "این شماره قبلاً در بایگانی دائمی سیستم ثبت شده است."
            if duplicate.stage == "archived"
            else "این شماره قبلاً در سیستم ثبت شده است."
        )
        raise HTTPException(
            status_code=409,
            detail={
                "message": stage_msg,
                "existing_id": duplicate.id,
                "existing_name": duplicate.name,
                "stage": duplicate.stage,
                "is_other_owner": False,
            },
        )
    owner_label = duplicate.created_by_name or "همکار دیگر"
    raise HTTPException(
        status_code=409,
        detail={
            "message": f"این شماره قبلاً در CRM توسط «{owner_label}» ثبت شده است.",
            "is_other_owner": True,
            "owner_name": owner_label,
            "existing_name": duplicate.name,
            "stage": duplicate.stage,
        },
    )


CHAT_CHANNELS = {"whatsapp", "rubika", "eitaa", "telegram", "bale", "instagram"}


def _sync_business_social_contacts(
    db: Session,
    business_id: int,
    items: list[schemas.SocialContactCreate],
) -> str | None:
    db.query(models.BusinessSocialContact).filter(
        models.BusinessSocialContact.business_id == business_id
    ).delete(synchronize_session=False)

    seen_pairs: set[tuple[str, str]] = set()
    first_chat_platform: str | None = None
    for item in items:
        clean_val = _clean_social_value(item.value)
        if not clean_val:
            continue
        pair = (item.platform, clean_val.lower())
        if pair in seen_pairs:
            continue
        seen_pairs.add(pair)
        if first_chat_platform is None and item.platform in CHAT_CHANNELS:
            first_chat_platform = item.platform
        clean_note = (item.note or "").strip()[:250] or None
        db.add(
            models.BusinessSocialContact(
                business_id=business_id,
                platform=item.platform,
                value=clean_val,
                note=clean_note,
            )
        )
    return first_chat_platform


def _apply_search_filter(query, term: str | None):
    if not term or not term.strip():
        return query
    cleaned = term.strip()
    safe_term = escape_like(cleaned)
    phone_term = normalize_iran_phone(cleaned)
    filters = [
        models.Business.name.ilike(f"%{safe_term}%", escape="\\"),
        models.Business.city.ilike(f"%{safe_term}%", escape="\\"),
        models.Business.district.ilike(f"%{safe_term}%", escape="\\"),
    ]
    social_filters = [
        models.BusinessSocialContact.value.ilike(f"%{safe_term}%", escape="\\"),
        models.BusinessSocialContact.note.ilike(f"%{safe_term}%", escape="\\"),
    ]
    if phone_term:
        safe_phone = escape_like(phone_term)
        filters.append(models.Business.phone_normalized.ilike(f"%{safe_phone}%", escape="\\"))
        social_filters.append(models.BusinessSocialContact.value.ilike(f"%{safe_phone}%", escape="\\"))
    else:
        en_digits = cleaned.translate(PERSIAN_ARABIC_TO_EN)
        if en_digits.isdigit():
            filters.append(models.Business.phone_normalized.ilike(f"%{en_digits}%", escape="\\"))
            social_filters.append(models.BusinessSocialContact.value.ilike(f"%{en_digits}%", escape="\\"))
    filters.append(models.Business.social_contacts.any(or_(*social_filters)))
    return query.filter(or_(*filters))


def _apply_folder_filter(
    db: Session,
    query,
    folder_ids: str | list[int] | None,
    folder_match: str = "all",
    unassigned_only: bool = False,
):
    if unassigned_only:
        return query.filter(~models.Business.folders.any())
    parsed = (
        folder_ids
        if isinstance(folder_ids, list)
        else _parse_folder_ids_param(folder_ids)
    )
    if not parsed:
        return query
    if folder_match == "all" and len(parsed) > 1:
        folder_subq = (
            db.query(models.business_folders.c.business_id)
            .filter(models.business_folders.c.folder_id.in_(parsed))
            .group_by(models.business_folders.c.business_id)
            .having(func.count(func.distinct(models.business_folders.c.folder_id)) == len(parsed))
        )
        return query.filter(models.Business.id.in_(folder_subq))
    return query.filter(models.Business.folders.any(models.Folder.id.in_(parsed)))


def _apply_suffix_filter(query, suffix: str | None):
    if not suffix or not suffix.strip() or suffix.strip().lower() == "all":
        return query
    s_clean = suffix.strip()
    if s_clean == "has_suffix":
        return query.filter(models.Business.contact_suffix.isnot(None))
    return query.filter(func.upper(models.Business.contact_suffix) == s_clean.upper())


def _assign_business_folders(
    db: Session,
    business_ids: list[int],
    add_folder_ids: list[int] | None = None,
    remove_folder_ids: list[int] | None = None,
):
    if not business_ids:
        return
    add_ids = list(dict.fromkeys([fid for fid in (add_folder_ids or []) if fid]))
    remove_ids = list(dict.fromkeys([fid for fid in (remove_folder_ids or []) if fid]))
    if add_ids:
        valid_fids = [
            r[0] for r in db.query(models.Folder.id).filter(models.Folder.id.in_(add_ids)).all()
        ]
        if valid_fids:
            pairs = [
                {"business_id": bid, "folder_id": fid}
                for bid in business_ids
                for fid in valid_fids
            ]
            for i in range(0, len(pairs), 2000):
                db.execute(pg_insert(models.business_folders).values(pairs[i : i + 2000]).on_conflict_do_nothing())
    if remove_ids:
        db.execute(
            delete(models.business_folders).where(
                models.business_folders.c.business_id.in_(business_ids),
                models.business_folders.c.folder_id.in_(remove_ids),
            )
        )


def _apply_business_filters(
    db: Session,
    query,
    q: str | None = None,
    tag_ids: list[int] | None = None,
    folder_ids: str | list[int] | None = None,
    folder_match: str = "all",
    customer_grade: str | None = None,
    customer_role: str | None = None,
    preferred_channel: str | None = None,
    lead_source: str | None = None,
    suffix: str | None = None,
    due_followups: bool = False,
    uncontacted: bool = False,
    followup_bucket: str | None = None,
    active_followup_sq=None,
):
    query = _apply_search_filter(query, q)

    if tag_ids:
        subq = (
            db.query(models.business_tags.c.business_id)
            .filter(models.business_tags.c.tag_id.in_(tag_ids))
            .group_by(models.business_tags.c.business_id)
            .having(func.count(models.business_tags.c.tag_id) == len(set(tag_ids)))
        )
        query = query.filter(models.Business.id.in_(subq))

    query = _apply_folder_filter(db, query, folder_ids, folder_match=folder_match)

    if customer_grade and customer_grade.strip() and customer_grade.strip() != "all":
        if customer_grade.strip() == "none":
            query = query.filter(models.Business.customer_grade.is_(None))
        else:
            query = query.filter(models.Business.customer_grade == customer_grade.strip())

    if customer_role and customer_role.strip() and customer_role.strip() != "all":
        if customer_role.strip() == "none":
            query = query.filter(models.Business.customer_role.is_(None))
        else:
            query = query.filter(models.Business.customer_role == customer_role.strip())

    if preferred_channel and preferred_channel.strip() and preferred_channel.strip() != "all":
        if preferred_channel.strip() == "none":
            query = query.filter(models.Business.preferred_channel.is_(None))
        else:
            query = query.filter(models.Business.preferred_channel == preferred_channel.strip())

    if lead_source and lead_source.strip() and lead_source.strip() != "all":
        query = query.filter(models.Business.lead_source == lead_source.strip())

    query = _apply_suffix_filter(query, suffix)

    if followup_bucket or due_followups:
        sq = active_followup_sq if active_followup_sq is not None else _active_followup_subquery(db)
        today_start_utc, tomorrow_start_utc = _tehran_day_bounds()
        effective_bucket = followup_bucket or "my_day"

        if effective_bucket == "overdue":
            query = query.filter(sq.c.next_followup_at < today_start_utc)
        elif effective_bucket == "today":
            query = query.filter(
                sq.c.next_followup_at >= today_start_utc,
                sq.c.next_followup_at < tomorrow_start_utc,
            )
        elif effective_bucket == "upcoming":
            query = query.filter(sq.c.next_followup_at >= tomorrow_start_utc)
        elif effective_bucket == "my_day":
            query = query.filter(sq.c.next_followup_at < tomorrow_start_utc)

    if uncontacted:
        subq_contacted = db.query(models.Interaction.business_id).distinct()
        query = query.filter(~models.Business.id.in_(subq_contacted))

    return query


# ==================== HEALTH & STATS ====================

@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "version": SERVER_APP_VERSION,
        "version_code": SERVER_APP_VERSION_CODE,
        "ws_clients": realtime_manager.active_count,
    }


@app.websocket("/ws")
async def websocket_realtime(
    websocket: WebSocket,
    token: str = Query(""),
    client_id: str = Query(""),
):
    payload = decode_access_token(token)
    if not payload:
        await websocket.close(code=4401)
        return

    user_info = None
    db = SessionLocal()
    try:
        user = (
            db.query(models.User)
            .filter(
                models.User.id == int(payload["uid"]),
                models.User.username == str(payload["sub"]),
            )
            .first()
        )
        if user and user.is_active and user.token_version == int(payload["ver"]):
            user_info = (user.id, user.username, user.role)
    finally:
        db.close()

    if not user_info:
        await websocket.close(code=4401)
        return

    uid, uname, urole = user_info
    cid = (client_id or "").strip()[:80]
    conn = await realtime_manager.connect(
        websocket,
        user_id=uid,
        username=uname,
        role=urole,
        client_id=cid,
    )
    online_ids = realtime_manager.get_online_user_ids()
    asyncio.create_task(
        realtime_manager.broadcast(
            "team_chat_presence",
            {"online_user_ids": online_ids},
            origin_client_id=cid,
        )
    )
    try:
        await websocket.send_json(
            {
                "type": "connected",
                "server_version": SERVER_APP_VERSION,
                "server_version_code": SERVER_APP_VERSION_CODE,
                "online_clients": realtime_manager.active_count,
                "online_user_ids": online_ids,
                "ts": int(time.time() * 1000),
            }
        )
        while True:
            raw = await websocket.receive_text()
            if raw == "ping":
                await websocket.send_text("pong")
            else:
                try:
                    msg = json.loads(raw)
                    if isinstance(msg, dict):
                        msg_type = msg.get("type")
                        if msg_type == "ping":
                            await websocket.send_json({"type": "pong", "ts": int(time.time() * 1000)})
                        elif msg_type == "team_chat_typing":
                            parsed = team_chat.parse_dm_room_for_user(str(msg.get("room_key") or ""), uid)
                            if parsed:
                                norm_room, peer_id = parsed
                                asyncio.create_task(
                                    realtime_manager.send_to_users(
                                        [peer_id],
                                        "team_chat_typing",
                                        {
                                            "room_key": norm_room,
                                            "user_id": uid,
                                            "username": uname,
                                            "is_typing": bool(msg.get("is_typing", True)),
                                        },
                                        origin_client_id=cid,
                                    )
                                )
                except Exception:
                    pass
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await realtime_manager.disconnect(conn)
        asyncio.create_task(
            realtime_manager.broadcast(
                "team_chat_presence",
                {"online_user_ids": realtime_manager.get_online_user_ids()},
                origin_client_id=cid,
            )
        )


# ==================== APP VERSIONING & RELEASE UPDATES ====================


def _serialize_app_release(rel: models.AppRelease | None, request: Request | None = None) -> dict:
    has_apk = False
    apk_filename = None
    apk_file_size = None
    if rel and rel.apk_file_path and rel.apk_file_path.startswith("/uploads/releases/"):
        disk = (UPLOAD_ROOT / rel.apk_file_path.removeprefix("/uploads/")).resolve()
        if disk.is_relative_to(RELEASE_UPLOAD_ROOT.resolve()) and disk.exists() and disk.is_file():
            has_apk = True
            apk_filename = rel.apk_filename or disk.name
            apk_file_size = rel.apk_file_size or disk.stat().st_size

    direct_apk_path = "/api/public/app-release/android/latest.apk"
    external_url = (rel.download_url or "").strip() if rel else ""
    effective_download_url = direct_apk_path if has_apk else (external_url or None)

    return {
        "server_version": SERVER_APP_VERSION,
        "server_version_code": SERVER_APP_VERSION_CODE,
        "android": {
            "latest_version": (rel.latest_version if rel and rel.latest_version else SERVER_APP_VERSION),
            "version_code": int(rel.version_code if rel and rel.version_code else SERVER_APP_VERSION_CODE),
            "min_supported_version": (rel.min_supported_version or None) if rel else None,
            "release_notes": (rel.release_notes or "") if rel else "",
            "download_url": effective_download_url,
            "external_download_url": external_url,
            "has_apk_file": has_apk,
            "apk_filename": apk_filename,
            "apk_file_size": apk_file_size,
            "updated_at": rel.updated_at.isoformat() if rel and rel.updated_at else None,
        },
    }


def _get_or_create_android_release(db: Session) -> models.AppRelease:
    rel = db.query(models.AppRelease).filter(models.AppRelease.platform == "android").first()
    if not rel:
        rel = models.AppRelease(
            platform="android",
            latest_version=SERVER_APP_VERSION,
            version_code=SERVER_APP_VERSION_CODE,
            release_notes="",
        )
        db.add(rel)
        db.commit()
        db.refresh(rel)
    return rel


@app.get("/app-version")
def get_app_version(request: Request, db: Session = Depends(get_db)):
    rel = db.query(models.AppRelease).filter(models.AppRelease.platform == "android").first()
    return _serialize_app_release(rel, request)


@app.get("/public/app-release/android/latest.apk")
def download_latest_android_apk(db: Session = Depends(get_db)):
    rel = db.query(models.AppRelease).filter(models.AppRelease.platform == "android").first()
    if rel and rel.apk_file_path and rel.apk_file_path.startswith("/uploads/releases/"):
        target = (UPLOAD_ROOT / rel.apk_file_path.removeprefix("/uploads/")).resolve()
        if target.is_relative_to(RELEASE_UPLOAD_ROOT.resolve()) and target.exists() and target.is_file():
            dl_name = rel.apk_filename or f"BlackBook-CRM-v{rel.latest_version or SERVER_APP_VERSION}.apk"
            return FileResponse(
                path=str(target),
                media_type="application/vnd.android.package-archive",
                filename=dl_name,
                headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
            )
    if rel and rel.download_url and rel.download_url.strip().startswith(("http://", "https://")):
        return RedirectResponse(url=rel.download_url.strip(), status_code=302)
    raise HTTPException(status_code=404, detail="فایل نسخه جدید اندروید هنوز روی سرور ثبت نشده است.")


def _authorize_release_publisher(request: Request, db: Session) -> models.User | None:
    """Allow either dedicated RELEASE_PUBLISH_TOKEN header or standard Admin Bearer JWT."""
    header_token = (request.headers.get("x-release-token") or "").strip()
    if RELEASE_PUBLISH_TOKEN and header_token and hmac.compare_digest(header_token, RELEASE_PUBLISH_TOKEN):
        return None

    auth_header = (request.headers.get("authorization") or "").strip()
    if auth_header.lower().startswith("bearer "):
        raw_token = auth_header[7:].strip()
        payload = decode_access_token(raw_token)
        if payload:
            user = db.query(models.User).filter(models.User.id == payload.get("uid")).first()
            if (
                user
                and user.is_active
                and user.token_version == payload.get("ver")
                and user.role == "admin"
            ):
                return user

    raise HTTPException(
        status_code=401,
        detail="احراز هویت برای انتشار نسخه جدید نامعتبر است (توکن انتشار یا توکن ادمین نیاز است).",
    )


@app.post("/admin/app-release/publish")
async def publish_android_release_atomic(
    request: Request,
    apk: UploadFile = File(...),
    latest_version: str = Form(...),
    version_code: int = Form(...),
    release_notes: str = Form(""),
    min_supported_version: str | None = Form(None),
    download_url: str | None = Form(None),
    db: Session = Depends(get_db),
):
    """Atomic single-request endpoint for GitHub Actions CI to publish a signed APK + metadata."""
    admin_user = _authorize_release_publisher(request, db)

    ver = str(latest_version or "").strip()[:32]
    if not ver or not re.fullmatch(r"\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9._-]+)?", ver):
        raise HTTPException(status_code=400, detail="فرمت نسخه نامعتبر است (مثال معتبر: 2.5.0).")
    if version_code < 1:
        raise HTTPException(status_code=400, detail="کد عددی نسخه (versionCode) باید عدد صحیح مثبت باشد.")

    min_ver = str(min_supported_version or "").strip()[:32] or None
    if min_ver and not re.fullmatch(r"\d+\.\d+(?:\.\d+)?", min_ver):
        raise HTTPException(status_code=400, detail="فرمت حداقل نسخه مجاز نامعتبر است.")

    ext_url = str(download_url or "").strip()[:500] or None
    if ext_url and not ext_url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="لینک دانلود خارجی نامعتبر است.")

    orig_name = Path(str(apk.filename or f"BlackBook-CRM-v{ver}.apk")).name[:200]
    if Path(orig_name).suffix.lower() != ".apk":
        raise HTTPException(status_code=400, detail="فقط فایل نصب اندروید با پسوند .apk مجاز است.")

    stored_name = f"android_{uuid.uuid4().hex}.apk"
    dest_path = (RELEASE_UPLOAD_ROOT / stored_name).resolve()
    if not dest_path.is_relative_to(RELEASE_UPLOAD_ROOT.resolve()):
        raise HTTPException(status_code=400, detail="مسیر ذخیره نامعتبر است.")

    total_written = 0
    try:
        with dest_path.open("wb") as out_f:
            while True:
                chunk = await apk.read(1024 * 1024)
                if not chunk:
                    break
                total_written += len(chunk)
                if total_written > MAX_APK_BYTES:
                    raise HTTPException(status_code=413, detail="حجم فایل APK بیش از ۱۲۰ مگابایت است.")
                out_f.write(chunk)
        if total_written < 1024 or not zipfile.is_zipfile(dest_path):
            raise HTTPException(status_code=400, detail="فایل ارسال‌شده یک APK معتبر نیست.")
    except HTTPException:
        dest_path.unlink(missing_ok=True)
        raise
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="خطا در ذخیره فایل APK روی سرور.")

    rel = _get_or_create_android_release(db)
    old_path = rel.apk_file_path
    rel.latest_version = ver
    rel.version_code = version_code
    rel.min_supported_version = min_ver
    rel.release_notes = str(release_notes or "").strip()[:4000]
    if ext_url is not None:
        rel.download_url = ext_url
    rel.apk_file_path = f"/uploads/releases/{stored_name}"
    rel.apk_filename = orig_name
    rel.apk_file_size = total_written
    if admin_user:
        rel.updated_by = admin_user.id
    db.commit()
    db.refresh(rel)

    if old_path and old_path.startswith("/uploads/releases/"):
        old_disk = (UPLOAD_ROOT / old_path.removeprefix("/uploads/")).resolve()
        if old_disk.is_relative_to(RELEASE_UPLOAD_ROOT.resolve()) and old_disk != dest_path:
            old_disk.unlink(missing_ok=True)

    return _serialize_app_release(rel, request)


@admin_router.put("/admin/app-release")
def update_app_release(
    payload: dict = Body(...),
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rel = _get_or_create_android_release(db)
    ver = str(payload.get("latest_version") or "").strip()[:32]
    if not ver or not re.fullmatch(r"\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9._-]+)?", ver):
        raise HTTPException(status_code=400, detail="فرمت نسخه نامعتبر است (مثال معتبر: 2.1.0).")
    try:
        vcode = int(payload.get("version_code") or rel.version_code or SERVER_APP_VERSION_CODE)
        if vcode < 1:
            raise ValueError()
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="کد عددی نسخه (versionCode) باید یک عدد صحیح مثبت باشد.")

    min_ver = str(payload.get("min_supported_version") or "").strip()[:32] or None
    if min_ver and not re.fullmatch(r"\d+\.\d+(?:\.\d+)?", min_ver):
        raise HTTPException(status_code=400, detail="فرمت حداقل نسخه مجاز نامعتبر است (مثال: 2.0.0).")

    ext_url = str(payload.get("download_url") or "").strip()[:500] or None
    if ext_url and not ext_url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="لینک دانلود باید با http:// یا https:// شروع شود.")

    rel.latest_version = ver
    rel.version_code = vcode
    rel.min_supported_version = min_ver
    rel.release_notes = str(payload.get("release_notes") or "").strip()[:4000]
    rel.download_url = ext_url
    rel.updated_by = current_user.id
    db.commit()
    db.refresh(rel)
    return _serialize_app_release(rel)


def _resolve_apk_chunk_dir(upload_id: str) -> Path:
    if not SAFE_UPLOAD_ID_RE.fullmatch(upload_id or ""):
        raise HTTPException(status_code=400, detail="شناسه آپلود نامعتبر است.")
    tmp_dir = (APK_CHUNK_TMP_ROOT / upload_id).resolve()
    if not tmp_dir.is_relative_to(APK_CHUNK_TMP_ROOT.resolve()):
        raise HTTPException(status_code=400, detail="مسیر آپلود نامعتبر است.")
    return tmp_dir


@admin_router.post("/admin/app-release/apk/init")
def init_apk_chunked_upload(
    payload: dict = Body(...),
    current_user: models.User = Depends(require_admin),
):
    orig_name = Path(str(payload.get("filename") or "BlackBook-CRM.apk")).name[:200]
    if Path(orig_name).suffix.lower() != ".apk":
        raise HTTPException(status_code=400, detail="فقط فایل نصب اندروید با پسوند .apk مجاز است.")
    try:
        total_size = int(payload.get("total_size") or 0)
        total_chunks = int(payload.get("total_chunks") or 0)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="مشخصات فایل نامعتبر است.")
    if total_size <= 0:
        raise HTTPException(status_code=400, detail="فایل خالی است.")
    if total_size > MAX_APK_BYTES:
        raise HTTPException(status_code=413, detail="حجم فایل APK نباید بیشتر از ۱۲۰ مگابایت باشد.")
    if total_chunks < 1 or total_chunks > 200:
        raise HTTPException(status_code=400, detail="تعداد تکه‌های فایل نامعتبر است.")

    upload_id = uuid.uuid4().hex
    tmp_dir = _resolve_apk_chunk_dir(upload_id)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    meta = {
        "upload_id": upload_id,
        "user_id": current_user.id,
        "filename": orig_name,
        "total_size": total_size,
        "total_chunks": total_chunks,
        "created_at": time.time(),
    }
    (tmp_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return {"upload_id": upload_id, "total_chunks": total_chunks}


@admin_router.post("/admin/app-release/apk/{upload_id}/chunk")
async def upload_apk_chunk(
    upload_id: str,
    chunk_index: int = Form(...),
    chunk: UploadFile = File(...),
    current_user: models.User = Depends(require_admin),
):
    tmp_dir = _resolve_apk_chunk_dir(upload_id)
    meta_path = tmp_dir / "meta.json"
    if not meta_path.exists():
        raise HTTPException(status_code=404, detail="نشست آپلود APK پیدا نشد.")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    total_chunks = int(meta.get("total_chunks") or 0)
    if chunk_index < 0 or chunk_index >= total_chunks:
        raise HTTPException(status_code=400, detail="شماره تکه نامعتبر است.")
    data = await chunk.read()
    if not data or len(data) > MAX_CATALOG_CHUNK_BYTES:
        raise HTTPException(status_code=400, detail="حجم تکه فایل نامعتبر است.")
    (tmp_dir / f"chunk_{chunk_index:05d}.part").write_bytes(data)
    return {"ok": True, "chunk_index": chunk_index, "size": len(data)}


@admin_router.post("/admin/app-release/apk/{upload_id}/complete")
def complete_apk_chunked_upload(
    upload_id: str,
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    tmp_dir = _resolve_apk_chunk_dir(upload_id)
    meta_path = tmp_dir / "meta.json"
    if not meta_path.exists():
        raise HTTPException(status_code=404, detail="نشست آپلود APK پیدا نشد.")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    total_chunks = int(meta.get("total_chunks") or 0)
    orig_name = meta.get("filename") or "BlackBook-CRM.apk"

    part_paths: list[Path] = []
    for idx in range(total_chunks):
        p = tmp_dir / f"chunk_{idx:05d}.part"
        if not p.exists():
            raise HTTPException(status_code=400, detail=f"تکه شماره {idx + 1} ناقص است.")
        part_paths.append(p)

    stored_name = f"android_{uuid.uuid4().hex}.apk"
    dest_path = (RELEASE_UPLOAD_ROOT / stored_name).resolve()
    if not dest_path.is_relative_to(RELEASE_UPLOAD_ROOT.resolve()):
        raise HTTPException(status_code=400, detail="مسیر ذخیره نامعتبر است.")

    total_written = 0
    try:
        with dest_path.open("wb") as out_f:
            for p in part_paths:
                b = p.read_bytes()
                total_written += len(b)
                if total_written > MAX_APK_BYTES:
                    raise HTTPException(status_code=413, detail="حجم فایل APK بیش از ۱۲۰ مگابایت است.")
                out_f.write(b)
        if not zipfile.is_zipfile(dest_path):
            raise HTTPException(status_code=400, detail="فایل انتخاب‌شده یک APK معتبر نیست.")
    except HTTPException:
        dest_path.unlink(missing_ok=True)
        raise
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="خطا در ذخیره فایل APK روی سرور.")

    rel = _get_or_create_android_release(db)
    old_path = rel.apk_file_path
    rel.apk_file_path = f"/uploads/releases/{stored_name}"
    rel.apk_filename = orig_name
    rel.apk_file_size = total_written
    rel.updated_by = current_user.id
    db.commit()
    db.refresh(rel)

    if old_path and old_path.startswith("/uploads/releases/"):
        old_disk = (UPLOAD_ROOT / old_path.removeprefix("/uploads/")).resolve()
        if old_disk.is_relative_to(RELEASE_UPLOAD_ROOT.resolve()) and old_disk != dest_path:
            old_disk.unlink(missing_ok=True)

    shutil.rmtree(tmp_dir, ignore_errors=True)
    return _serialize_app_release(rel)


@admin_router.delete("/admin/app-release/apk/{upload_id}")
def abort_apk_chunked_upload(
    upload_id: str,
    current_user: models.User = Depends(require_admin),
):
    tmp_dir = _resolve_apk_chunk_dir(upload_id)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    return {"ok": True}


@admin_router.delete("/admin/app-release/apk")
def delete_uploaded_apk(
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rel = _get_or_create_android_release(db)
    if rel.apk_file_path and rel.apk_file_path.startswith("/uploads/releases/"):
        old_disk = (UPLOAD_ROOT / rel.apk_file_path.removeprefix("/uploads/")).resolve()
        if old_disk.is_relative_to(RELEASE_UPLOAD_ROOT.resolve()):
            old_disk.unlink(missing_ok=True)
    rel.apk_file_path = None
    rel.apk_filename = None
    rel.apk_file_size = None
    rel.updated_by = current_user.id
    db.commit()
    db.refresh(rel)
    return _serialize_app_release(rel)


@protected.get("/stats")
def get_stats(
    owner_id: int | None = Query(None),
    scope: str | None = Query(None),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    now_utc = datetime.now(timezone.utc)
    today_start_utc, tomorrow_start_utc = _tehran_day_bounds(now_utc)

    scoped_biz_q = scope_business_query(
        db.query(models.Business),
        current_user,
        owner_filter=owner_id,
        scope=scope,
    )
    scoped_biz_ids_sq = scoped_biz_q.with_entities(models.Business.id).subquery()

    total_businesses = scoped_biz_q.with_entities(func.count(models.Business.id)).scalar() or 0

    contacted_subq = (
        db.query(models.Interaction.business_id)
        .filter(models.Interaction.business_id.in_(scoped_biz_ids_sq))
        .distinct()
    )
    uncontacted_count = (
        scoped_biz_q
        .filter(~models.Business.id.in_(contacted_subq))
        .with_entities(func.count(models.Business.id))
        .scalar()
        or 0
    )

    active_sq = _active_followup_subquery(db, scoped_biz_ids_sq=scoped_biz_ids_sq)
    bucket_counts = (
        db.query(
            func.coalesce(
                func.sum(case((active_sq.c.next_followup_at < today_start_utc, 1), else_=0)),
                0,
            ),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(
                                active_sq.c.next_followup_at >= today_start_utc,
                                active_sq.c.next_followup_at < tomorrow_start_utc,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ),
            func.coalesce(
                func.sum(case((active_sq.c.next_followup_at >= tomorrow_start_utc, 1), else_=0)),
                0,
            ),
        )
        .first()
    )
    overdue_count = int(bucket_counts[0] or 0) if bucket_counts else 0
    today_count = int(bucket_counts[1] or 0) if bucket_counts else 0
    upcoming_count = int(bucket_counts[2] or 0) if bucket_counts else 0
    my_day_count = overdue_count + today_count

    today_interactions_count = (
        db.query(func.count(models.Interaction.id))
        .filter(
            models.Interaction.created_at >= today_start_utc,
            models.Interaction.business_id.in_(scoped_biz_ids_sq),
        )
        .scalar()
        or 0
    )

    pool_count = (
        db.query(func.count(models.Business.id))
        .filter(
            models.Business.stage == "pool",
            or_(
                models.Business.owner_id.is_(None),
                models.Business.owner_id == current_user.id,
            ),
        )
        .scalar()
        or 0
    )

    phonebook_count = (
        db.query(func.count(models.Business.id))
        .filter(
            models.Business.stage == "phonebook",
            or_(
                models.Business.owner_id.is_(None),
                models.Business.owner_id == current_user.id,
            ),
        )
        .scalar()
        or 0
    )

    return {
        "total_businesses": total_businesses,
        "uncontacted_count": uncontacted_count,
        "due_followups_count": my_day_count,
        "overdue_count": overdue_count,
        "today_count": today_count,
        "upcoming_count": upcoming_count,
        "my_day_count": my_day_count,
        "today_interactions_count": today_interactions_count,
        "pool_count": pool_count,
        "phonebook_count": phonebook_count,
    }


# ==================== TAGS ====================

@protected.post("/tags", response_model=schemas.TagOut, status_code=201)
def create_tag(payload: schemas.TagCreate, db: Session = Depends(get_db)):
    existing = db.query(models.Tag).filter(models.Tag.name == payload.name.strip()).first()
    if existing:
        return existing
    tag = models.Tag(
        name=payload.name.strip(),
        category=payload.category,
        color=payload.color
    )
    db.add(tag)
    db.commit()
    db.refresh(tag)
    return tag


@protected.get("/tags", response_model=list[schemas.TagOut])
def list_tags(category: str | None = None, db: Session = Depends(get_db)):
    query = db.query(models.Tag)
    if category:
        query = query.filter(models.Tag.category == category)
    return query.order_by(models.Tag.category, models.Tag.name).all()


@admin_router.delete("/tags/{tag_id}")
def delete_tag(tag_id: int, db: Session = Depends(get_db)):
    tag = db.query(models.Tag).filter(models.Tag.id == tag_id).first()
    if not tag:
        raise HTTPException(status_code=404, detail="تگ پیدا نشد.")
    db.delete(tag)
    db.commit()
    return {"ok": True}


# ==================== BUSINESSES ====================

@protected.post("/businesses", response_model=schemas.BusinessDetailOut, status_code=201)
def create_business(
    payload: schemas.BusinessCreate,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    client_req_id = (payload.client_request_id or "").strip()[:64] or None
    if client_req_id:
        existing_by_req = (
            db.query(models.Business)
            .filter(models.Business.client_request_id == client_req_id)
            .first()
        )
        if existing_by_req:
            assert_business_access(existing_by_req, current_user)
            return existing_by_req

    phones = extract_iran_phones(payload.phone)
    phone_norm = phones[0] if phones else None

    if phone_norm:
        duplicate = _find_duplicate_business_by_phone(db, phone_norm)
        if duplicate:
            _raise_duplicate_business_error(duplicate, current_user)

    for sc in payload.social_contacts or []:
        cleaned_sc = _clean_social_value(sc.value)
        if _extract_social_phone_variants(cleaned_sc):
            duplicate = _find_duplicate_business_by_phone(db, cleaned_sc)
            if duplicate:
                _raise_duplicate_business_error(duplicate, current_user)

    extra = dict(payload.extra_data or {})
    if len(phones) > 1:
        extra["شماره‌های تماس دیگر"] = " ، ".join(phones[1:])

    clean_name = payload.name.strip() if payload.name else None
    biz = models.Business(
        name=clean_name,
        contact_suffix=extract_contact_suffix(clean_name),
        city=payload.city,
        district=payload.district,
        address=payload.address,
        phone_normalized=phone_norm,
        source=payload.source,
        lead_source=(payload.lead_source or "").strip()[:100] or None,
        customer_grade=payload.customer_grade,
        customer_role=payload.customer_role,
        preferred_channel=payload.preferred_channel,
        extra_data=extra,
        owner_id=current_user.id,
        created_by_id=current_user.id,
        created_by_name=current_user.full_name or current_user.username,
        client_request_id=client_req_id,
    )

    if payload.tag_ids:
        tags = db.query(models.Tag).filter(models.Tag.id.in_(payload.tag_ids)).all()
        biz.tags = tags
    if payload.folder_ids:
        folders = db.query(models.Folder).filter(models.Folder.id.in_(payload.folder_ids)).all()
        biz.folders = folders

    db.add(biz)
    try:
        db.flush()
        if payload.social_contacts:
            first_chat_platform = _sync_business_social_contacts(db, biz.id, payload.social_contacts)
            if not biz.preferred_channel and first_chat_platform:
                biz.preferred_channel = first_chat_platform
        db.commit()
    except IntegrityError:
        db.rollback()
        if client_req_id:
            existing_by_req = (
                db.query(models.Business)
                .filter(models.Business.client_request_id == client_req_id)
                .first()
            )
            if existing_by_req:
                assert_business_access(existing_by_req, current_user)
                return existing_by_req
        if phone_norm:
            duplicate = _find_duplicate_business_by_phone(db, phone_norm)
            if duplicate:
                _raise_duplicate_business_error(duplicate, current_user)
        raise
    db.refresh(biz)
    if biz.phone_normalized:
        background_tasks.add_task(google_sync.bg_sync_business_to_google, biz.id)
    return biz


@protected.get("/businesses", response_model=list[schemas.BusinessListOut])
def list_businesses(
    q: str | None = Query(None, max_length=120, description="جستجو در نام، شماره، شهر یا منطقه"),
    tag_ids: list[int] | None = Query(None, description="فیلتر بر اساس چند تگ همزمان (AND)"),
    folder_ids: str | None = Query(None, max_length=200),
    folder_match: Literal["all", "any"] = Query("all"),
    customer_grade: str | None = Query(None, max_length=20),
    customer_role: str | None = Query(None, max_length=32),
    preferred_channel: str | None = Query(None, max_length=32),
    lead_source: str | None = Query(None, max_length=100),
    suffix: str | None = Query(None, max_length=20),
    due_followups: bool = Query(False, description="فقط مشتری‌هایی که زمان پیگیری‌شان رسیده"),
    uncontacted: bool = Query(False, description="فقط مشتری‌هایی که هنوز تماسی ثبت نشده"),
    followup_bucket: Literal["overdue", "today", "upcoming", "my_day"] | None = Query(
        None,
        description="فیلتر نمای امروز من بر اساس دسته‌بندی پیگیری",
    ),
    owner_id: int | None = Query(None, description="فیلتر مالک (فقط ادمین)"),
    scope: str | None = Query(None, description="محدوده نمایش (فقط ادمین: all)"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    active_sq = _active_followup_subquery(db)
    query = db.query(models.Business).options(
        selectinload(models.Business.tags),
        selectinload(models.Business.folders),
        selectinload(models.Business.social_contacts),
    )
    query = scope_business_query(query, current_user, owner_filter=owner_id, scope=scope)
    if followup_bucket or due_followups:
        query = query.join(active_sq, active_sq.c.business_id == models.Business.id)

    query = _apply_business_filters(
        db,
        query,
        q=q,
        tag_ids=tag_ids,
        folder_ids=folder_ids,
        folder_match=folder_match,
        customer_grade=customer_grade,
        customer_role=customer_role,
        preferred_channel=preferred_channel,
        lead_source=lead_source,
        suffix=suffix,
        due_followups=due_followups,
        uncontacted=uncontacted,
        followup_bucket=followup_bucket,
        active_followup_sq=active_sq,
    )
    if followup_bucket or due_followups:
        query = query.order_by(active_sq.c.next_followup_at.asc(), models.Business.id.desc())
    else:
        query = query.order_by(models.Business.updated_at.desc())

    businesses = query.offset(offset).limit(limit).all()

    if businesses:
        biz_ids = [b.id for b in businesses]
        followup_rows = (
            db.query(active_sq.c.business_id, active_sq.c.next_followup_at)
            .filter(active_sq.c.business_id.in_(biz_ids))
            .all()
        )
        followup_map = {row[0]: row[1] for row in followup_rows}
        today_start_utc, tomorrow_start_utc = _tehran_day_bounds()
        for b in businesses:
            dt = followup_map.get(b.id)
            b.next_followup_at = dt
            b.followup_bucket = _classify_followup_bucket(dt, today_start_utc, tomorrow_start_utc)

    return businesses


@protected.get("/all-contacts", response_model=schemas.AllContactsListResponse)
def list_all_contacts(
    q: str | None = Query(None, max_length=120),
    tag_ids: list[int] | None = Query(None),
    folder_ids: str | None = Query(None, max_length=200),
    folder_match: Literal["all", "any"] = Query("all"),
    customer_grade: str | None = Query(None, max_length=20),
    customer_role: str | None = Query(None, max_length=32),
    preferred_channel: str | None = Query(None, max_length=32),
    lead_source: str | None = Query(None, max_length=100),
    suffix: str | None = Query(None, max_length=20),
    uncontacted: bool = Query(False),
    owner_id: int | None = Query(None),
    scope: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    scoped_base = scope_business_query(
        db.query(models.Business),
        current_user,
        owner_filter=owner_id,
        scope=scope,
        stage="active",
    )

    stat_rows = (
        scoped_base.with_entities(
            models.Business.customer_grade,
            models.Business.customer_role,
            models.Business.preferred_channel,
            func.count(models.Business.id),
        )
        .group_by(
            models.Business.customer_grade,
            models.Business.customer_role,
            models.Business.preferred_channel,
        )
        .all()
    )
    total_active = 0
    counts_by_grade = {"strong": 0, "medium": 0, "weak": 0}
    counts_by_role = {"installer": 0, "contractor": 0, "reseller": 0, "end_user": 0, "competitor": 0}
    counts_by_channel = {ch: 0 for ch in CHAT_CHANNELS}
    for g_val, r_val, ch_val, cnt_val in stat_rows:
        c = int(cnt_val or 0)
        total_active += c
        if g_val in counts_by_grade:
            counts_by_grade[g_val] += c
        if r_val in counts_by_role:
            counts_by_role[r_val] += c
        if ch_val in counts_by_channel:
            counts_by_channel[ch_val] += c

    available_suffixes = [
        r[0]
        for r in scoped_base.with_entities(models.Business.contact_suffix)
        .filter(models.Business.contact_suffix.isnot(None))
        .group_by(models.Business.contact_suffix)
        .order_by(models.Business.contact_suffix.asc())
        .all()
        if r[0]
    ]

    filtered_q = _apply_business_filters(
        db,
        scoped_base,
        q=q,
        tag_ids=tag_ids,
        folder_ids=folder_ids,
        folder_match=folder_match,
        customer_grade=customer_grade,
        customer_role=customer_role,
        preferred_channel=preferred_channel,
        lead_source=lead_source,
        suffix=suffix,
        uncontacted=uncontacted,
    )
    total_filtered = filtered_q.with_entities(func.count(models.Business.id)).scalar() or 0
    page_ids = [
        r[0]
        for r in filtered_q.with_entities(models.Business.id)
        .order_by(models.Business.updated_at.desc(), models.Business.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    ]
    if page_ids:
        loaded = (
            db.query(models.Business)
            .options(
                selectinload(models.Business.tags),
                selectinload(models.Business.folders),
                selectinload(models.Business.social_contacts),
            )
            .filter(models.Business.id.in_(page_ids))
            .all()
        )
        by_id = {b.id: b for b in loaded}
        items = [by_id[bid] for bid in page_ids if bid in by_id]
        active_sq = _active_followup_subquery(db)
        followup_rows = (
            db.query(active_sq.c.business_id, active_sq.c.next_followup_at)
            .filter(active_sq.c.business_id.in_(page_ids))
            .all()
        )
        followup_map = {row[0]: row[1] for row in followup_rows}
        today_start_utc, tomorrow_start_utc = _tehran_day_bounds()
        for b in items:
            dt = followup_map.get(b.id)
            b.next_followup_at = dt
            b.followup_bucket = _classify_followup_bucket(dt, today_start_utc, tomorrow_start_utc)
    else:
        items = []

    return {
        "items": items,
        "total_filtered": total_filtered,
        "total_active": total_active,
        "counts_by_grade": counts_by_grade,
        "counts_by_role": counts_by_role,
        "counts_by_channel": counts_by_channel,
        "available_suffixes": available_suffixes,
    }


@protected.post("/businesses/bulk-qualify")
def bulk_qualify_businesses(
    payload: schemas.BusinessesBulkQualifyRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    unique_ids = list(dict.fromkeys(payload.business_ids))
    if not unique_ids:
        return {"ok": True, "updated_count": 0}

    q = db.query(models.Business).filter(models.Business.id.in_(unique_ids))
    if current_user.role != "admin":
        q = q.filter(
            or_(
                models.Business.owner_id == current_user.id,
                and_(models.Business.stage.in_(["pool", "phonebook"]), models.Business.owner_id.is_(None)),
            )
        )
    businesses = q.with_for_update().all()
    if not businesses:
        return {"ok": True, "updated_count": 0}

    allowed_ids = [b.id for b in businesses]
    _assign_business_folders(
        db,
        allowed_ids,
        add_folder_ids=payload.add_folder_ids,
        remove_folder_ids=payload.remove_folder_ids,
    )
    clean_lead_source = (payload.lead_source or "").strip()[:100] or None
    for b in businesses:
        if payload.set_customer_grade or payload.customer_grade is not None:
            b.customer_grade = payload.customer_grade
        if payload.set_customer_role or payload.customer_role is not None:
            b.customer_role = payload.customer_role
        if payload.set_preferred_channel or payload.preferred_channel is not None:
            b.preferred_channel = payload.preferred_channel
        if payload.set_wa_classification or payload.wa_classification is not None:
            b.wa_classification = payload.wa_classification
            b.wa_classification_manual = payload.wa_classification is not None
        if payload.set_lead_source or clean_lead_source is not None:
            b.lead_source = clean_lead_source

    db.commit()
    return {"ok": True, "updated_count": len(businesses)}


@protected.post("/businesses/bulk-followup")
def bulk_reschedule_followups(
    payload: schemas.BusinessesBulkFollowupRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    unique_ids = list(dict.fromkeys(payload.business_ids))
    if not unique_ids:
        return {"ok": True, "updated_count": 0}

    q = db.query(models.Business).filter(models.Business.id.in_(unique_ids))
    if current_user.role != "admin":
        q = q.filter(models.Business.owner_id == current_user.id)
    businesses = q.with_for_update().all()
    if not businesses:
        return {"ok": True, "updated_count": 0}

    allowed_ids = [b.id for b in businesses]
    if payload.next_followup_at is None:
        db.query(models.Interaction).filter(
            models.Interaction.business_id.in_(allowed_ids),
            models.Interaction.next_followup_at.isnot(None),
        ).update({"next_followup_at": None}, synchronize_session=False)
    else:
        summary_text = (payload.summary or "").strip()[:300] or "تغییر زمان پیگیری"
        author_name = current_user.full_name or current_user.username
        for b in businesses:
            db.add(
                models.Interaction(
                    business_id=b.id,
                    status="followup",
                    summary=summary_text,
                    next_followup_at=payload.next_followup_at,
                    created_by_id=current_user.id,
                    created_by_name=author_name,
                )
            )

    db.commit()
    return {"ok": True, "updated_count": len(businesses)}


@protected.get("/businesses/{business_id}", response_model=schemas.BusinessDetailOut)
def get_business(
    business_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = (
        db.query(models.Business)
        .options(
            joinedload(models.Business.tags),
            joinedload(models.Business.folders),
            joinedload(models.Business.contacts),
            joinedload(models.Business.interactions),
            joinedload(models.Business.attachments),
            joinedload(models.Business.social_contacts),
        )
        .filter(models.Business.id == business_id)
        .first()
    )
    biz = assert_business_access(biz, current_user)
    biz.message_count = (
        db.query(func.count(models.WhatsAppMessage.id))
        .filter(models.WhatsAppMessage.business_id == biz.id)
        .scalar()
        or 0
    )
    biz.catalog_events = (
        db.query(models.CatalogLinkEvent)
        .filter(models.CatalogLinkEvent.business_id == biz.id)
        .order_by(models.CatalogLinkEvent.created_at.desc(), models.CatalogLinkEvent.id.desc())
        .limit(100)
        .all()
    )
    return biz


@protected.patch("/businesses/{business_id}", response_model=schemas.BusinessDetailOut)
def update_business(
    business_id: int,
    payload: schemas.BusinessUpdate,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)

    data = payload.model_dump(exclude_unset=True)
    social_contacts_payload = data.pop("social_contacts", None)
    should_resync = "name" in data or "phone" in data
    if "phone" in data:
        phones = extract_iran_phones(data.pop("phone"))
        new_phone = phones[0] if phones else None
        if new_phone:
            dup = _find_duplicate_business_by_phone(db, new_phone, exclude_business_id=biz.id)
            if dup:
                raise HTTPException(status_code=409, detail="این شماره قبلاً در CRM ثبت شده است.")
        biz.phone_normalized = new_phone
    if social_contacts_payload is not None:
        for sc in payload.social_contacts or []:
            cleaned_sc = _clean_social_value(sc.value)
            if _extract_social_phone_variants(cleaned_sc):
                dup = _find_duplicate_business_by_phone(db, cleaned_sc, exclude_business_id=biz.id)
                if dup:
                    raise HTTPException(status_code=409, detail="این شماره پیام‌رسان قبلاً برای مشتری دیگری ثبت شده است.")
    if "lead_source" in data:
        data["lead_source"] = (data["lead_source"] or "").strip()[:100] or None
    if "name" in data:
        clean_n = (data["name"] or "").strip()[:250] or None
        data["name"] = clean_n
        biz.contact_suffix = extract_contact_suffix(clean_n)
    if "wa_classification" in data and "wa_classification_manual" not in data:
        data["wa_classification_manual"] = data["wa_classification"] is not None
    for key, value in data.items():
        setattr(biz, key, value)
    if social_contacts_payload is not None:
        first_chat_platform = _sync_business_social_contacts(db, biz.id, payload.social_contacts or [])
        if not biz.preferred_channel and "preferred_channel" not in data and first_chat_platform:
            biz.preferred_channel = first_chat_platform

    db.commit()
    db.refresh(biz)
    if should_resync and biz.google_created_by_crm and biz.google_resource_name:
        background_tasks.add_task(google_sync.bg_sync_business_to_google, biz.id)
    biz.catalog_events = (
        db.query(models.CatalogLinkEvent)
        .filter(models.CatalogLinkEvent.business_id == biz.id)
        .order_by(models.CatalogLinkEvent.created_at.desc(), models.CatalogLinkEvent.id.desc())
        .limit(100)
        .all()
    )
    return biz


# ==================== AVATAR & ATTACHMENTS ====================

@protected.post("/businesses/{business_id}/avatar", response_model=schemas.BusinessDetailOut)
async def upload_avatar(
    business_id: int,
    file: UploadFile = File(...),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)

    raw = await file.read()
    rel_path = save_image_as_webp(raw, "avatars", max_size=512)

    if biz.avatar_path and biz.avatar_path.startswith("/uploads/"):
        old_file = UPLOAD_ROOT / biz.avatar_path.removeprefix("/uploads/")
        if old_file.exists():
            try:
                old_file.unlink()
            except OSError:
                pass

    biz.avatar_path = rel_path
    db.commit()
    db.refresh(biz)
    return biz


@protected.post("/businesses/{business_id}/attachments", response_model=schemas.AttachmentOut, status_code=201)
async def upload_attachment(
    business_id: int,
    file: UploadFile = File(...),
    caption: str | None = Form(None),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)

    raw = await file.read()
    rel_path = save_image_as_webp(raw, "attachments", max_size=1600)

    att = models.Attachment(
        business_id=business_id,
        file_path=rel_path,
        caption=caption.strip() if caption else None,
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    return att


@protected.delete("/businesses/{business_id}/attachments/{attachment_id}")
def delete_attachment(
    business_id: int,
    attachment_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    assert_business_access(biz, current_user)

    att = (
        db.query(models.Attachment)
        .filter(models.Attachment.id == attachment_id, models.Attachment.business_id == business_id)
        .first()
    )
    if not att:
        raise HTTPException(status_code=404, detail="تصویر پیدا نشد.")

    if att.file_path and att.file_path.startswith("/uploads/"):
        disk_file = UPLOAD_ROOT / att.file_path.removeprefix("/uploads/")
        if disk_file.exists():
            try:
                disk_file.unlink()
            except OSError:
                pass

    db.delete(att)
    db.commit()
    return {"ok": True}


# ==================== EXCEL / CSV IMPORT ====================

@protected.post("/import/preview")
async def import_preview(
    file: UploadFile = File(...),
    sheet_name: str | None = Form(None),
    db: Session = Depends(get_db),
):
    content = await file.read()
    headers, rows, sheets, selected_sheet = parse_tabular_file(file.filename, content, sheet_name)
    if not headers:
        raise HTTPException(status_code=400, detail="هیچ ستونی در این شیت پیدا نشد.")

    suggested = guess_column_mapping(headers)

    # بررسی هوشمند تکراری‌ها در CRM و کش گوگل دفتر
    existing_crm_phones = {
        canonicalize_iran_phone(row[0])
        for row in db.query(models.Business.phone_normalized)
        .filter(models.Business.phone_normalized.isnot(None))
        .all()
    }
    google_cache_map = {
        row[0]: row[1]
        for row in db.query(
            models.GoogleContactCache.normalized_phone,
            models.GoogleContactCache.display_name,
        )
        .filter(models.GoogleContactCache.normalized_phone.isnot(None))
        .all()
    }

    p_col = suggested.get("phone", "")
    s_col = suggested.get("secondary_phone", "")
    n_col = suggested.get("name", "")
    crm_dup_count = 0
    google_dup_count = 0
    google_samples = []

    if p_col or s_col:
        for idx, r in enumerate(rows, start=1):
            row_phones = extract_iran_phones(r.get(p_col, "")) + extract_iran_phones(r.get(s_col, ""))
            canon_list = [canonicalize_iran_phone(p) for p in row_phones if canonicalize_iran_phone(p)]
            if any(c in existing_crm_phones for c in canon_list):
                crm_dup_count += 1
            matched_g = next(((c, google_cache_map[c]) for c in canon_list if c in google_cache_map), None)
            if matched_g:
                google_dup_count += 1
                if len(google_samples) < 8:
                    google_samples.append({
                        "row_num": idx,
                        "name": (r.get(n_col, "") or "").strip() if n_col else "",
                        "phone": row_phones[0] if row_phones else matched_g[0],
                        "google_name": matched_g[1] or "مخاطب ثبت‌شده",
                    })

    return {
        "filename": file.filename,
        "sheets": sheets,
        "selected_sheet": selected_sheet,
        "headers": headers,
        "total_rows": len(rows),
        "sample_rows": rows[:5],
        "suggested_mapping": suggested,
        "duplicate_summary": {
            "crm_count": crm_dup_count,
            "google_count": google_dup_count,
            "google_samples": google_samples,
        },
    }


@protected.post("/import/commit")
async def import_commit(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    mapping: str = Form(...),
    default_source: str = Form("اکسل"),
    tag_ids: str = Form("[]"),
    sheet_name: str | None = Form(None),
    skip_google_duplicates: bool = Form(True),
    sync_to_google: bool = Form(False),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    try:
        col_map: dict[str, str] = json.loads(mapping)
        parsed_tag_ids: list[int] = json.loads(tag_ids)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="فرمت تنظیمات ستون‌ها نامعتبر است.")

    content = await file.read()
    headers, rows, _, _ = parse_tabular_file(file.filename, content, sheet_name)

    mapped_cols = {v for v in col_map.values() if v}
    tags_to_attach = []
    if parsed_tag_ids:
        tags_to_attach = db.query(models.Tag).filter(models.Tag.id.in_(parsed_tag_ids)).all()

    existing_phones = {
        row[0]
        for row in db.query(models.Business.phone_normalized)
        .filter(models.Business.phone_normalized.isnot(None))
        .all()
    }
    existing_contact_mobiles = {
        row[0]
        for row in db.query(models.Contact.mobile_normalized)
        .filter(models.Contact.mobile_normalized.isnot(None))
        .all()
    }
    google_cache_map = {
        row[0]: row[1]
        for row in db.query(
            models.GoogleContactCache.normalized_phone,
            models.GoogleContactCache.resource_name,
        )
        .filter(models.GoogleContactCache.normalized_phone.isnot(None))
        .all()
    }

    imported = 0
    skipped_duplicates = 0
    skipped_google_duplicates = 0
    skipped_empty = 0
    created_ids_for_sync: list[int] = []

    def clean_field(row_obj: dict, field_key: str, max_len: int | None = None) -> str | None:
        col_name = col_map.get(field_key, "")
        if not col_name:
            return None
        val = (row_obj.get(col_name, "") or "").strip()
        if is_meaningless_value(val):
            return None
        return val[:max_len] if max_len else val

    for row in rows:
        name = clean_field(row, "name", 250)

        # استخراج هوشمند تک یا چند شماره از هر دو ستون اصلی و ثانویه
        primary_list = extract_iran_phones(row.get(col_map.get("phone", ""), ""))
        secondary_list = extract_iran_phones(row.get(col_map.get("secondary_phone", ""), ""))

        all_phones = []
        for p in primary_list + secondary_list:
            if p not in all_phones:
                all_phones.append(p)

        phone_norm = all_phones[0] if all_phones else None
        extra_phones = all_phones[1:] if len(all_phones) > 1 else []

        if not name and not phone_norm:
            skipped_empty += 1
            continue

        # اگر هر کدوم از شماره‌های این ردیف قبلاً در سیستم بوده، ردیف تکراریه
        if phone_norm and any(p in existing_phones for p in all_phones):
            skipped_duplicates += 1
            continue

        matched_google_res = None
        for p in all_phones:
            canon_p = canonicalize_iran_phone(p)
            if canon_p and canon_p in google_cache_map:
                matched_google_res = google_cache_map[canon_p]
                break

        if matched_google_res and skip_google_duplicates:
            skipped_google_duplicates += 1
            continue

        if phone_norm:
            existing_phones.add(phone_norm)

        city = clean_field(row, "city", 95)
        district = clean_field(row, "district", 95)
        address = clean_field(row, "address")
        source_val = clean_field(row, "source", 95) or ((default_source.strip()[:95]) or None)
        contact_name = clean_field(row, "contact_name", 250)

        # ذخیره ستون‌های اضافه معنادار (بدون مقادیر «ثبت نشده» و خالی و ردیف)
        extra_data = {}
        if extra_phones:
            extra_data["شماره‌های تماس دیگر"] = " ، ".join(extra_phones)
        if row.get("__sheet__"):
            extra_data["شیت اکسل"] = row["__sheet__"]

        for h in headers:
            if h not in mapped_cols and h not in ("ردیف", "#", "No", "ID"):
                val = (row.get(h, "") or "").strip()
                if not is_meaningless_value(val):
                    extra_data[h] = val

        biz = models.Business(
            name=name,
            phone_normalized=phone_norm,
            city=city,
            district=district,
            address=address,
            source=source_val,
            extra_data=extra_data,
            google_resource_name=matched_google_res,
            google_created_by_crm=False,
            google_sync_status="linked_existing" if matched_google_res else "none",
            owner_id=current_user.id,
            created_by_id=current_user.id,
            created_by_name=current_user.full_name or current_user.username,
        )
        if tags_to_attach:
            biz.tags = list(tags_to_attach)

        db.add(biz)
        db.flush()  # گرفتن biz.id برای ثبت شخص مسئول در صورت وجود

        if contact_name:
            contact_mobile = None
            # اگر شماره موبایل جداگانه‌ای وجود داشت که در contacts تکراری نیست
            for p in primary_list:
                if p.startswith("09") and p not in existing_contact_mobiles:
                    contact_mobile = p
                    existing_contact_mobiles.add(p)
                    break

            contact = models.Contact(
                business_id=biz.id,
                full_name=contact_name,
                role="مدیر / مسئول فروش",
                mobile_normalized=contact_mobile,
            )
            db.add(contact)

        if sync_to_google and biz.phone_normalized and not matched_google_res:
            created_ids_for_sync.append(biz.id)

        imported += 1

    db.commit()

    if sync_to_google and created_ids_for_sync:
        background_tasks.add_task(google_sync.bg_sync_business_bulk, created_ids_for_sync)

    return {
        "total_rows": len(rows),
        "imported": imported,
        "skipped_duplicates": skipped_duplicates,
        "skipped_google_duplicates": skipped_google_duplicates,
        "skipped_empty": skipped_empty,
    }


# ==================== BUSINESS TAGS ====================

@protected.post("/businesses/{business_id}/tags/{tag_id}", response_model=schemas.BusinessDetailOut)
def attach_tag(
    business_id: int,
    tag_id: int,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)
    tag = db.query(models.Tag).filter(models.Tag.id == tag_id).first()
    if not tag:
        raise HTTPException(status_code=404, detail="تگ پیدا نشد.")
    if tag not in biz.tags:
        biz.tags.append(tag)
        db.commit()
        db.refresh(biz)
    if (tag.name or "").strip().lower() in ("نامرتبط", "irrelevant"):
        background_tasks.add_task(google_sync.bg_cleanup_irrelevant_business, biz.id)
    return biz


@protected.delete("/businesses/{business_id}/tags/{tag_id}", response_model=schemas.BusinessDetailOut)
def detach_tag(
    business_id: int,
    tag_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)
    tag = db.query(models.Tag).filter(models.Tag.id == tag_id).first()
    if not tag:
        raise HTTPException(status_code=404, detail="تگ پیدا نشد.")
    if tag in biz.tags:
        biz.tags.remove(tag)
        db.commit()
        db.refresh(biz)
    return biz


# ==================== CONTACTS & INTERACTIONS ====================

@protected.post("/businesses/{business_id}/contacts", response_model=schemas.ContactOut, status_code=201)
def add_contact(
    business_id: int,
    payload: schemas.ContactCreate,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)

    mobile_norm = normalize_iran_phone(payload.mobile)
    contact = models.Contact(
        business_id=business_id,
        full_name=payload.full_name,
        role=payload.role,
        mobile_normalized=mobile_norm,
        notes=payload.notes,
    )
    db.add(contact)
    db.commit()
    db.refresh(contact)
    if contact.mobile_normalized:
        background_tasks.add_task(google_sync.bg_sync_contact_to_google, contact.id)
    return contact


@protected.post("/businesses/{business_id}/interactions", response_model=schemas.InteractionOut, status_code=201)
def log_interaction(
    business_id: int,
    payload: schemas.InteractionCreate,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)

    client_req_id = (payload.client_request_id or "").strip() or None
    if client_req_id:
        existing = (
            db.query(models.Interaction)
            .filter(
                models.Interaction.business_id == business_id,
                models.Interaction.client_request_id == client_req_id,
            )
            .first()
        )
        if existing:
            return existing

    if payload.contact_id is not None:
        contact_ok = (
            db.query(models.Contact.id)
            .filter(models.Contact.id == payload.contact_id, models.Contact.business_id == business_id)
            .first()
        )
        if not contact_ok:
            raise HTTPException(status_code=404, detail="شخص انتخاب‌شده متعلق به این مشتری نیست.")

    interaction = models.Interaction(
        business_id=business_id,
        contact_id=payload.contact_id,
        status=payload.status,
        summary=payload.summary,
        next_followup_at=payload.next_followup_at,
        client_request_id=client_req_id,
        created_by_id=current_user.id,
        created_by_name=current_user.full_name or current_user.username,
    )
    if biz.stage in ("pool", "phonebook"):
        biz.owner_id = biz.owner_id or current_user.id
        biz.stage = "archived" if payload.status == "irrelevant" else "active"
    if payload.clear_followup and payload.next_followup_at is None:
        db.query(models.Interaction).filter(
            models.Interaction.business_id == business_id,
            models.Interaction.next_followup_at.isnot(None),
        ).update({"next_followup_at": None}, synchronize_session=False)
    db.add(interaction)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if client_req_id:
            existing = (
                db.query(models.Interaction)
                .filter(
                    models.Interaction.business_id == business_id,
                    models.Interaction.client_request_id == client_req_id,
                )
                .first()
            )
            if existing:
                return existing
        raise
    db.refresh(interaction)
    if payload.status == "irrelevant":
        background_tasks.add_task(google_sync.bg_cleanup_irrelevant_business, business_id)
    return interaction


@protected.delete("/businesses/{business_id}")
def delete_business(
    business_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = (
        db.query(models.Business)
        .options(
            joinedload(models.Business.attachments),
            joinedload(models.Business.contacts),
        )
        .filter(models.Business.id == business_id)
        .first()
    )
    biz = assert_business_access(biz, current_user)

    google_resources_to_delete = []
    if biz.google_created_by_crm and biz.google_resource_name:
        google_resources_to_delete.append(biz.google_resource_name)
    for c in biz.contacts or []:
        if c.google_created_by_crm and c.google_resource_name:
            google_resources_to_delete.append(c.google_resource_name)

    # پاک‌سازی فایل‌های تصویر روی دیسک
    paths_to_remove = []
    if biz.avatar_path and biz.avatar_path.startswith("/uploads/"):
        paths_to_remove.append(biz.avatar_path)
    for att in biz.attachments or []:
        if att.file_path and att.file_path.startswith("/uploads/"):
            paths_to_remove.append(att.file_path)

    for rel in paths_to_remove:
        disk_file = UPLOAD_ROOT / rel.removeprefix("/uploads/")
        if disk_file.exists():
            try:
                disk_file.unlink()
            except OSError:
                pass

    biz_label = biz.name or biz.phone_normalized or f"#{biz.id}"
    db.delete(biz)
    db.commit()
    if google_resources_to_delete:
        background_tasks.add_task(google_sync.bg_delete_google_resources, google_resources_to_delete)
    write_audit_log(
        db,
        action="business_deleted",
        user=current_user,
        detail=f"حذف مشتری: {biz_label}",
        ip_address=get_client_ip(request),
    )
    return {"ok": True}


@protected.delete("/businesses/{business_id}/contacts/{contact_id}")
def delete_contact(
    business_id: int,
    contact_id: int,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    assert_business_access(biz, current_user)

    contact = (
        db.query(models.Contact)
        .filter(models.Contact.id == contact_id, models.Contact.business_id == business_id)
        .first()
    )
    if not contact:
        raise HTTPException(status_code=404, detail="شخص پیدا نشد.")
    res_to_del = contact.google_resource_name if contact.google_created_by_crm else None
    db.delete(contact)
    db.commit()
    if res_to_del:
        background_tasks.add_task(google_sync.bg_delete_google_resources, [res_to_del])
    return {"ok": True}


@protected.post(
    "/businesses/{business_id}/social-contacts",
    response_model=schemas.SocialContactOut,
    status_code=201,
)
def add_social_contact(
    business_id: int,
    payload: schemas.SocialContactCreate,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    assert_business_access(biz, current_user)

    clean_val = _clean_social_value(payload.value)
    if not clean_val:
        raise HTTPException(status_code=400, detail="مقدار شماره یا آیدی نمی‌تواند خالی باشد.")

    if _extract_social_phone_variants(clean_val):
        dup = _find_duplicate_business_by_phone(db, clean_val, exclude_business_id=business_id)
        if dup:
            _raise_duplicate_business_error(dup, current_user)

    item = models.BusinessSocialContact(
        business_id=business_id,
        platform=payload.platform,
        value=clean_val,
        note=(payload.note or "").strip()[:250] or None,
    )
    db.add(item)
    if not biz.preferred_channel and payload.platform in CHAT_CHANNELS:
        biz.preferred_channel = payload.platform
    db.commit()
    db.refresh(item)
    return item


@protected.patch(
    "/businesses/{business_id}/social-contacts/{social_id}",
    response_model=schemas.SocialContactOut,
)
def update_social_contact(
    business_id: int,
    social_id: int,
    payload: schemas.SocialContactUpdate,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    assert_business_access(biz, current_user)

    item = (
        db.query(models.BusinessSocialContact)
        .filter(
            models.BusinessSocialContact.id == social_id,
            models.BusinessSocialContact.business_id == business_id,
        )
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="شماره پیام‌رسان پیدا نشد.")

    data = payload.model_dump(exclude_unset=True)
    if "platform" in data and data["platform"]:
        item.platform = data["platform"]
    if "value" in data:
        clean_val = _clean_social_value(data["value"])
        if not clean_val:
            raise HTTPException(status_code=400, detail="مقدار شماره یا آیدی نمی‌تواند خالی باشد.")
        if _extract_social_phone_variants(clean_val):
            dup = _find_duplicate_business_by_phone(db, clean_val, exclude_business_id=business_id)
            if dup:
                _raise_duplicate_business_error(dup, current_user)
        item.value = clean_val
    if "note" in data:
        item.note = (data["note"] or "").strip()[:250] or None

    db.commit()
    db.refresh(item)
    return item


@protected.delete("/businesses/{business_id}/social-contacts/{social_id}")
def delete_social_contact(
    business_id: int,
    social_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    assert_business_access(biz, current_user)

    item = (
        db.query(models.BusinessSocialContact)
        .filter(
            models.BusinessSocialContact.id == social_id,
            models.BusinessSocialContact.business_id == business_id,
        )
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="شماره پیام‌رسان پیدا نشد.")

    db.delete(item)
    db.commit()
    return {"ok": True}


@protected.delete("/businesses/{business_id}/interactions/{interaction_id}")
def delete_interaction(
    business_id: int,
    interaction_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    assert_business_access(biz, current_user)

    interaction = (
        db.query(models.Interaction)
        .filter(models.Interaction.id == interaction_id, models.Interaction.business_id == business_id)
        .first()
    )
    if not interaction:
        raise HTTPException(status_code=404, detail="مکالمه پیدا نشد.")
    db.delete(interaction)
    db.commit()
    return {"ok": True}


# ==================== MESSAGE TEMPLATES ====================

@protected.get("/templates", response_model=list[schemas.MessageTemplateOut])
def list_templates(
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    return (
        db.query(models.MessageTemplate)
        .filter(
            or_(
                models.MessageTemplate.user_id.is_(None),
                models.MessageTemplate.user_id == current_user.id,
            )
        )
        .order_by(models.MessageTemplate.user_id.is_(None).desc(), models.MessageTemplate.id.asc())
        .all()
    )


@protected.post("/templates", response_model=schemas.MessageTemplateOut, status_code=201)
def create_template(
    payload: schemas.MessageTemplateCreate,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    target_user_id = None if (payload.is_shared and current_user.role == "admin") else current_user.id
    tpl = models.MessageTemplate(
        title=payload.title.strip(),
        body=payload.body.strip(),
        category=payload.category,
        user_id=target_user_id,
    )
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return tpl


@protected.patch("/templates/{template_id}", response_model=schemas.MessageTemplateOut)
def update_template(
    template_id: int,
    payload: schemas.MessageTemplateUpdate,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    tpl = db.query(models.MessageTemplate).filter(models.MessageTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="قالب پیام پیدا نشد.")

    if tpl.user_id is None:
        if current_user.role != "admin":
            raise HTTPException(status_code=403, detail="فقط مدیر می‌تواند قالب‌های عمومی را ویرایش کند.")
    elif tpl.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="شما اجازه ویرایش این قالب را ندارید.")

    data = payload.model_dump(exclude_unset=True)
    if "title" in data and data["title"] is not None:
        tpl.title = data["title"].strip()
    if "body" in data and data["body"] is not None:
        tpl.body = data["body"].strip()
    if "category" in data and data["category"] is not None:
        tpl.category = data["category"]

    db.commit()
    db.refresh(tpl)
    return tpl


@protected.delete("/templates/{template_id}")
def delete_template(
    template_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    tpl = db.query(models.MessageTemplate).filter(models.MessageTemplate.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="قالب پیام پیدا نشد.")

    if tpl.user_id is None:
        if current_user.role != "admin":
            raise HTTPException(status_code=403, detail="فقط مدیر می‌تواند قالب‌های عمومی را حذف کند.")
    elif tpl.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="شما اجازه حذف این قالب را ندارید.")

    db.delete(tpl)
    db.commit()
    return {"ok": True}


# ==================== CATALOG & SHARED FILES ====================

@protected.get("/catalog-files", response_model=list[schemas.SharedFileOut])
def list_catalog_files(db: Session = Depends(get_db)):
    return db.query(models.SharedFile).order_by(models.SharedFile.created_at.desc(), models.SharedFile.id.desc()).all()


@protected.post("/catalog-files", response_model=schemas.SharedFileOut, status_code=201)
async def upload_catalog_file(
    file: UploadFile = File(...),
    title: str = Form(...),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    clean_title = (title or "").strip()[:160]
    if not clean_title:
        raise HTTPException(status_code=400, detail="عنوان فایل الزامی است.")

    orig_name = Path(file.filename or "file").name[:200]
    ext = Path(orig_name).suffix.lower()
    mime_type = ALLOWED_CATALOG_EXTS.get(ext)
    if not mime_type:
        raise HTTPException(
            status_code=400,
            detail="فقط فایل‌های PDF، PNG، JPG، WEBP و XLSX پشتیبانی می‌شوند.",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="فایل خالی است.")
    if len(content) > MAX_CATALOG_BYTES:
        raise HTTPException(status_code=413, detail="حجم فایل کاتالوگ نباید بیشتر از ۵۰ مگابایت باشد.")

    if ext == ".pdf":
        if content[:4] != b"%PDF":
            raise HTTPException(status_code=400, detail="فایل PDF معتبر نیست.")
    elif ext == ".xlsx":
        if not zipfile.is_zipfile(io.BytesIO(content)):
            raise HTTPException(status_code=400, detail="فایل اکسل معتبر نیست.")
    else:
        try:
            with Image.open(io.BytesIO(content)) as img:
                img.verify()
        except Exception:
            raise HTTPException(status_code=400, detail="فایل تصویر معتبر نیست یا ابعاد آن بیش از حد مجاز است.")

    stored_name = f"{uuid.uuid4().hex}{ext}"
    dest_path = (UPLOAD_ROOT / "catalogs" / stored_name).resolve()
    catalogs_root = (UPLOAD_ROOT / "catalogs").resolve()
    if not dest_path.is_relative_to(catalogs_root):
        raise HTTPException(status_code=400, detail="مسیر فایل نامعتبر است.")

    dest_path.write_bytes(content)

    share_token = secrets.token_urlsafe(24)
    record = models.SharedFile(
        title=clean_title,
        filename=orig_name,
        file_path=f"/uploads/catalogs/{stored_name}",
        mime_type=mime_type,
        file_size=len(content),
        share_token=share_token,
        uploaded_by=current_user.id,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


def _cleanup_stale_catalog_chunks(max_age_seconds: int = 6 * 3600) -> None:
    now_ts = time.time()
    try:
        for entry in CATALOG_CHUNK_TMP_ROOT.iterdir():
            if not entry.is_dir():
                continue
            try:
                if now_ts - entry.stat().st_mtime > max_age_seconds:
                    shutil.rmtree(entry, ignore_errors=True)
            except OSError:
                pass
    except OSError:
        pass


def _resolve_chunk_dir(upload_id: str) -> Path:
    if not SAFE_UPLOAD_ID_RE.fullmatch(upload_id or ""):
        raise HTTPException(status_code=400, detail="شناسه آپلود نامعتبر است.")
    tmp_dir = (CATALOG_CHUNK_TMP_ROOT / upload_id).resolve()
    if not tmp_dir.is_relative_to(CATALOG_CHUNK_TMP_ROOT.resolve()):
        raise HTTPException(status_code=400, detail="مسیر آپلود نامعتبر است.")
    return tmp_dir


def _load_chunk_meta(upload_id: str, current_user: models.User) -> tuple[Path, dict]:
    tmp_dir = _resolve_chunk_dir(upload_id)
    meta_path = tmp_dir / "meta.json"
    if not meta_path.exists():
        raise HTTPException(status_code=404, detail="نشست آپلود پیدا نشد یا منقضی شده است.")
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="اطلاعات نشست آپلود خراب است.")
    if meta.get("user_id") != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="دسترسی به این نشست آپلود مجاز نیست.")
    return tmp_dir, meta


@protected.post("/catalog-files/chunked/init")
def init_chunked_catalog_upload(
    payload: dict = Body(...),
    current_user: models.User = Depends(require_auth),
):
    _cleanup_stale_catalog_chunks()

    clean_title = str(payload.get("title") or "").strip()[:160]
    if not clean_title:
        raise HTTPException(status_code=400, detail="عنوان فایل الزامی است.")

    orig_name = Path(str(payload.get("filename") or "file")).name[:200]
    ext = Path(orig_name).suffix.lower()
    mime_type = ALLOWED_CATALOG_EXTS.get(ext)
    if not mime_type:
        raise HTTPException(
            status_code=400,
            detail="فقط فایل‌های PDF، PNG، JPG، WEBP و XLSX پشتیبانی می‌شوند.",
        )

    try:
        total_size = int(payload.get("total_size") or 0)
        total_chunks = int(payload.get("total_chunks") or 0)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="مشخصات حجم یا تعداد تکه‌های فایل نامعتبر است.")

    if total_size <= 0:
        raise HTTPException(status_code=400, detail="فایل خالی است.")
    if total_size > MAX_CATALOG_BYTES:
        raise HTTPException(status_code=413, detail="حجم فایل کاتالوگ نباید بیشتر از ۵۰ مگابایت باشد.")
    if total_chunks < 1 or total_chunks > 100:
        raise HTTPException(status_code=400, detail="تعداد تکه‌های آپلود نامعتبر است.")

    upload_id = uuid.uuid4().hex
    tmp_dir = _resolve_chunk_dir(upload_id)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    meta = {
        "upload_id": upload_id,
        "user_id": current_user.id,
        "title": clean_title,
        "filename": orig_name,
        "ext": ext,
        "mime_type": mime_type,
        "total_size": total_size,
        "total_chunks": total_chunks,
        "created_at": time.time(),
    }
    (tmp_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return {"upload_id": upload_id, "total_chunks": total_chunks}


@protected.post("/catalog-files/chunked/{upload_id}/chunk")
async def upload_catalog_chunk(
    upload_id: str,
    chunk_index: int = Form(...),
    chunk: UploadFile = File(...),
    current_user: models.User = Depends(require_auth),
):
    tmp_dir, meta = _load_chunk_meta(upload_id, current_user)
    total_chunks = int(meta.get("total_chunks") or 0)
    if chunk_index < 0 or chunk_index >= total_chunks:
        raise HTTPException(status_code=400, detail="شماره تکه فایل نامعتبر است.")

    data = await chunk.read()
    if not data:
        raise HTTPException(status_code=400, detail="تکه فایل خالی است.")
    if len(data) > MAX_CATALOG_CHUNK_BYTES:
        raise HTTPException(status_code=413, detail="حجم هر تکه فایل بیش از حد مجاز است.")

    part_path = tmp_dir / f"chunk_{chunk_index:05d}.part"
    part_path.write_bytes(data)
    return {"ok": True, "chunk_index": chunk_index, "size": len(data)}


@protected.post("/catalog-files/chunked/{upload_id}/complete", response_model=schemas.SharedFileOut, status_code=201)
def complete_chunked_catalog_upload(
    upload_id: str,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    tmp_dir, meta = _load_chunk_meta(upload_id, current_user)
    total_chunks = int(meta.get("total_chunks") or 0)
    ext = meta["ext"]
    mime_type = meta["mime_type"]
    clean_title = meta["title"]
    orig_name = meta["filename"]

    part_paths: list[Path] = []
    for idx in range(total_chunks):
        p = tmp_dir / f"chunk_{idx:05d}.part"
        if not p.exists():
            raise HTTPException(status_code=400, detail=f"تکه شماره {idx + 1} فایل ناقص است.")
        part_paths.append(p)

    stored_name = f"{uuid.uuid4().hex}{ext}"
    dest_path = (UPLOAD_ROOT / "catalogs" / stored_name).resolve()
    catalogs_root = (UPLOAD_ROOT / "catalogs").resolve()
    if not dest_path.is_relative_to(catalogs_root):
        raise HTTPException(status_code=400, detail="مسیر فایل نامعتبر است.")

    total_written = 0
    try:
        with dest_path.open("wb") as out_f:
            for p in part_paths:
                chunk_bytes = p.read_bytes()
                total_written += len(chunk_bytes)
                if total_written > MAX_CATALOG_BYTES:
                    raise HTTPException(status_code=413, detail="حجم فایل کاتالوگ نباید بیشتر از ۵۰ مگابایت باشد.")
                out_f.write(chunk_bytes)

        if total_written <= 0:
            raise HTTPException(status_code=400, detail="فایل خالی است.")

        if ext == ".pdf":
            with dest_path.open("rb") as f_chk:
                if f_chk.read(4) != b"%PDF":
                    raise HTTPException(status_code=400, detail="فایل PDF معتبر نیست.")
        elif ext == ".xlsx":
            if not zipfile.is_zipfile(dest_path):
                raise HTTPException(status_code=400, detail="فایل اکسل معتبر نیست.")
        else:
            try:
                with Image.open(dest_path) as img:
                    img.verify()
            except Exception:
                raise HTTPException(status_code=400, detail="فایل تصویر معتبر نیست یا ابعاد آن بیش از حد مجاز است.")
    except HTTPException:
        dest_path.unlink(missing_ok=True)
        raise
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="خطا در سرهم‌سازی فایل روی سرور.")

    share_token = secrets.token_urlsafe(24)
    record = models.SharedFile(
        title=clean_title,
        filename=orig_name,
        file_path=f"/uploads/catalogs/{stored_name}",
        mime_type=mime_type,
        file_size=total_written,
        share_token=share_token,
        uploaded_by=current_user.id,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    return record


@protected.delete("/catalog-files/chunked/{upload_id}")
def abort_chunked_catalog_upload(
    upload_id: str,
    current_user: models.User = Depends(require_auth),
):
    tmp_dir, _ = _load_chunk_meta(upload_id, current_user)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    return {"ok": True}


@protected.delete("/catalog-files/{file_id}")
def delete_catalog_file(
    file_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    record = db.query(models.SharedFile).filter(models.SharedFile.id == file_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="فایل پیدا نشد.")
    if record.uploaded_by != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="فقط ادمین یا آپلودکننده می‌تواند این فایل را حذف کند.")

    if record.file_path and record.file_path.startswith("/uploads/catalogs/"):
        disk_file = (UPLOAD_ROOT / record.file_path.removeprefix("/uploads/")).resolve()
        if disk_file.is_relative_to((UPLOAD_ROOT / "catalogs").resolve()) and disk_file.exists():
            try:
                disk_file.unlink()
            except OSError:
                pass

    db.delete(record)
    db.commit()
    return {"ok": True}


def _ascii_safe_download_filename(filename: str, fallback_id: int) -> str:
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_CATALOG_EXTS:
        ext = ".bin"
    stem = Path(filename or "").stem
    ascii_stem = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-._")
    if not ascii_stem:
        ascii_stem = f"catalog-{fallback_id}"
    return f"{ascii_stem[:80]}{ext}"


def _format_file_size_fa(size_bytes: int | None) -> str:
    size = int(size_bytes or 0)
    if size < 1024:
        return f"{size} بایت"
    if size < 1024 * 1024:
        return f"{size / 1024:.1f} کیلوبایت"
    return f"{size / (1024 * 1024):.1f} مگابایت"


def _resolve_public_catalog_record(share_token: str, db: Session):
    if not SAFE_SHARE_TOKEN_RE.fullmatch(share_token or ""):
        return None, None
    record = db.query(models.SharedFile).filter(models.SharedFile.share_token == share_token).first()
    if not record or not record.file_path.startswith("/uploads/catalogs/"):
        return None, None
    target = (UPLOAD_ROOT / record.file_path.removeprefix("/uploads/")).resolve()
    catalogs_root = (UPLOAD_ROOT / "catalogs").resolve()
    if not target.is_relative_to(catalogs_root) or not target.exists() or not target.is_file():
        return None, None
    return record, target


@app.get("/public/files/{share_token}")
def download_public_catalog_file(
    share_token: str,
    inline: bool = Query(False),
    download: bool = Query(False),
    db: Session = Depends(get_db),
):
    record, target = _resolve_public_catalog_record(share_token, db)
    if not record or not target:
        raise HTTPException(status_code=404, detail="فایل پیدا نشد.")

    use_inline = bool(inline and not download and not record.filename.lower().endswith(".xlsx"))
    disposition = "inline" if use_inline else "attachment"
    ascii_name = _ascii_safe_download_filename(record.filename, record.id)
    utf8_name = quote(record.filename)

    return FileResponse(
        target,
        media_type=record.mime_type or "application/octet-stream",
        headers={
            "Content-Disposition": f'{disposition}; filename="{ascii_name}"; filename*=UTF-8\'\'{utf8_name}',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "public, max-age=86400",
            "Access-Control-Expose-Headers": "Content-Disposition, Content-Length",
        },
    )


@app.get("/public/file-page/{share_token}", response_class=HTMLResponse)
@app.get("/f/{share_token}", response_class=HTMLResponse)
def render_public_file_landing_page(
    share_token: str,
    request: Request,
    db: Session = Depends(get_db),
):
    record, target = _resolve_public_catalog_record(share_token, db)
    if not record or not target:
        not_found_html = """<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>فایل پیدا نشد</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#09090b; color:#e4e4e7; font-family:Tahoma, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; padding:20px; box-sizing:border-box; }
  .card { max-width:420px; width:100%; background:#18181b; border:1px solid #27272a; border-radius:20px; padding:28px 22px; text-align:center; }
  h1 { margin:0 0 10px; font-size:18px; color:#f4f4f5; }
  p { margin:0; font-size:13px; color:#a1a1aa; line-height:1.8; }
</style>
</head>
<body>
  <div class="card">
    <h1>فایل مورد نظر یافت نشد</h1>
    <p>ممکن است لینک اشتباه وارد شده باشد یا فایل توسط فرستنده حذف شده باشد.</p>
  </div>
</body>
</html>"""
        return HTMLResponse(content=not_found_html, status_code=404)

    file_size = record.file_size or target.stat().st_size
    size_label = _format_file_size_fa(file_size)
    ext = Path(record.filename or "").suffix.lower().lstrip(".").upper() or "FILE"
    is_previewable = (record.mime_type or "").startswith("image/") or (record.mime_type or "") == "application/pdf"

    is_direct_backend_port = request.url.port in (8000, 18000)
    api_prefix = "" if is_direct_backend_port else "/api"
    download_href = f"{api_prefix}/public/files/{quote(record.share_token)}?download=1"
    inline_href = f"{api_prefix}/public/files/{quote(record.share_token)}?inline=1"
    ascii_name = _ascii_safe_download_filename(record.filename, record.id)

    safe_title = html.escape(record.title or record.filename)
    safe_filename = html.escape(record.filename)
    safe_size = html.escape(size_label)
    safe_ext = html.escape(ext)
    safe_dl = html.escape(download_href, quote=True)
    safe_inline = html.escape(inline_href, quote=True)
    safe_ascii = html.escape(ascii_name, quote=True)

    preview_btn = ""
    if is_previewable:
        preview_btn = f'<a class="btn btn-secondary" href="{safe_inline}" target="_blank" rel="noopener">مشاهده آنلاین در مرورگر</a>'

    page_html = f"""<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{safe_title} — دانلود فایل</title>
<meta property="og:title" content="{safe_title}" />
<meta property="og:description" content="دانلود مستقیم فایل ({safe_ext} • {safe_size})" />
<meta property="og:type" content="website" />
<style>
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
    background: radial-gradient(circle at top, #172554 0%, #09090b 55%);
    color: #f4f4f5;
    font-family: "Vazirmatn", Tahoma, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }}
  .card {{
    width: 100%;
    max-width: 440px;
    background: rgba(24, 24, 27, 0.94);
    border: 1px solid #27272a;
    border-radius: 22px;
    padding: 26px 20px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }}
  .badge-row {{
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-bottom: 14px;
  }}
  .badge {{
    display: inline-block;
    padding: 4px 11px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 700;
    background: rgba(37, 99, 235, 0.16);
    border: 1px solid rgba(59, 130, 246, 0.35);
    color: #93c5fd;
  }}
  .badge-size {{
    background: rgba(16, 185, 129, 0.14);
    border-color: rgba(16, 185, 129, 0.32);
    color: #6ee7b7;
  }}
  h1 {{
    margin: 0 0 8px;
    font-size: 19px;
    line-height: 1.5;
    text-align: center;
    color: #ffffff;
  }}
  .filename {{
    margin: 0 0 20px;
    font-size: 12px;
    color: #a1a1aa;
    text-align: center;
    word-break: break-word;
  }}
  .actions {{
    display: flex;
    flex-direction: column;
    gap: 10px;
  }}
  .btn {{
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    padding: 14px 16px;
    border-radius: 14px;
    font-size: 15px;
    font-weight: 700;
    text-decoration: none;
    cursor: pointer;
    border: 1px solid transparent;
    font-family: inherit;
    transition: opacity 0.15s ease, transform 0.1s ease;
  }}
  .btn:active {{ transform: scale(0.99); }}
  .btn-primary {{
    background: linear-gradient(135deg, #2563eb, #1d4ed8);
    color: #ffffff;
    box-shadow: 0 10px 24px rgba(37, 99, 235, 0.35);
  }}
  .btn-secondary {{
    background: #18181b;
    border-color: #3f3f46;
    color: #e4e4e7;
    font-size: 13px;
    font-weight: 600;
    padding: 11px 14px;
  }}
  .tip {{
    margin-top: 18px;
    padding: 12px 13px;
    border-radius: 14px;
    background: rgba(245, 158, 11, 0.09);
    border: 1px solid rgba(245, 158, 11, 0.28);
    color: #fde68a;
    font-size: 12px;
    line-height: 1.85;
  }}
  .copied {{
    color: #6ee7b7;
    font-size: 12px;
    text-align: center;
    min-height: 18px;
    margin-top: 8px;
  }}
</style>
</head>
<body>
  <main class="card">
    <div class="badge-row">
      <span class="badge">{safe_ext}</span>
      <span class="badge badge-size">{safe_size}</span>
    </div>
    <h1>{safe_title}</h1>
    <p class="filename">{safe_filename}</p>

    <div class="actions">
      <a class="btn btn-primary" href="{safe_dl}" download="{safe_ascii}">
        دانلود مستقیم فایل
      </a>
      {preview_btn}
      <button type="button" class="btn btn-secondary" id="copyBtn">
        کپی لینک برای باز کردن در مرورگر Chrome / Safari
      </button>
    </div>
    <div class="copied" id="copyMsg"></div>

    <div class="tip">
      <strong>راهنما برای موبایل:</strong> اگر لینک را داخل واتساپ، ایتا یا روبیکا باز کرده‌اید و دانلود شروع نشد، از منوی سه‌نقطه بالا گزینه <strong>Open in Chrome / Safari</strong> را بزنید یا دکمه کپی لینک را بزنید و در مرورگر گوشی باز کنید.
    </div>
  </main>
  <script>
    (function() {{
      var btn = document.getElementById('copyBtn');
      var msg = document.getElementById('copyMsg');
      if (!btn) return;
      btn.addEventListener('click', function() {{
        var url = window.location.origin + {json.dumps(download_href)};
        if (navigator.clipboard && navigator.clipboard.writeText) {{
          navigator.clipboard.writeText(url).then(function() {{
            msg.textContent = 'لینک دانلود کپی شد. در Chrome یا Safari جای‌گذاری کنید.';
          }}).catch(fallbackCopy);
        }} else {{
          fallbackCopy();
        }}
        function fallbackCopy() {{
          try {{
            var ta = document.createElement('textarea');
            ta.value = url;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            msg.textContent = 'لینک دانلود کپی شد. در Chrome یا Safari جای‌گذاری کنید.';
          }} catch (e) {{
            msg.textContent = 'لینک صفحه را از نوار آدرس مرورگر کپی کنید.';
          }}
        }}
      }});
    }})();
  </script>
</body>
</html>"""
    return HTMLResponse(
        content=page_html,
        headers={
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff",
        },
    )


# ==================== EXPORT EXCEL & FULL BACKUP ====================

def _safe_excel_cell(value: str | None) -> str:
    if not value:
        return ""
    s = str(value)
    if s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


@protected.get("/export/excel")
def export_excel(
    q: str | None = Query(None, max_length=120),
    tag_ids: list[int] | None = Query(None),
    due_followups: bool = Query(False),
    uncontacted: bool = Query(False),
    followup_bucket: Literal["overdue", "today", "upcoming", "my_day"] | None = Query(None),
    owner_id: int | None = Query(None),
    scope: str | None = Query(None),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    active_sq = _active_followup_subquery(db)
    query = db.query(models.Business).options(
        selectinload(models.Business.tags),
        selectinload(models.Business.contacts),
        selectinload(models.Business.interactions),
    )
    query = scope_business_query(query, current_user, owner_filter=owner_id, scope=scope)
    if followup_bucket or due_followups:
        query = query.join(active_sq, active_sq.c.business_id == models.Business.id)
    query = _apply_business_filters(
        db,
        query,
        q=q,
        tag_ids=tag_ids,
        due_followups=due_followups,
        uncontacted=uncontacted,
        followup_bucket=followup_bucket,
        active_followup_sq=active_sq,
    )
    if followup_bucket or due_followups:
        businesses = query.order_by(active_sq.c.next_followup_at.asc(), models.Business.id.desc()).all()
    else:
        businesses = query.order_by(models.Business.updated_at.desc()).all()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "مشتریان"
    ws.views.sheetView[0].rightToLeft = True

    headers = [
        "ردیف",
        "نام فروشگاه / مجموعه",
        "شماره تماس اصلی",
        "شهر",
        "منطقه / بازار",
        "آدرس",
        "منبع",
        "تگ‌ها",
        "اشخاص مرتبط",
        "تعداد مکالمات",
        "آخرین مکالمه",
        "اطلاعات تکمیلی",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="right", vertical="center")

    for idx, biz in enumerate(businesses, start=1):
        tags_str = "، ".join(t.name for t in (biz.tags or []))
        contacts_str = " | ".join(
            " ".join(filter(None, [c.full_name, f"({c.role})" if c.role else None, c.mobile_normalized]))
            for c in (biz.contacts or [])
        )
        interactions = biz.interactions or []
        last_summary = interactions[0].summary if interactions else ""
        extra_str = " | ".join(f"{k}: {v}" for k, v in (biz.extra_data or {}).items())

        ws.append([
            idx,
            _safe_excel_cell(biz.name),
            _safe_excel_cell(biz.phone_normalized),
            _safe_excel_cell(biz.city),
            _safe_excel_cell(biz.district),
            _safe_excel_cell(biz.address),
            _safe_excel_cell(biz.source),
            _safe_excel_cell(tags_str),
            _safe_excel_cell(contacts_str),
            len(interactions),
            _safe_excel_cell(last_summary),
            _safe_excel_cell(extra_str),
        ])

    col_widths = [7, 28, 16, 14, 16, 30, 18, 22, 26, 12, 36, 40]
    for i, width in enumerate(col_widths, start=1):
        col_letter = openpyxl.utils.get_column_letter(i)
        ws.column_dimensions[col_letter].width = width

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    filename = f"BlackBook_Export_{stamp}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@admin_router.get("/export/backup")
def export_full_backup(
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    write_audit_log(
        db,
        action="full_backup_exported",
        user=admin_user,
        detail="دانلود بکاپ کامل سیستم",
        ip_address=get_client_ip(request),
    )
    tags = db.query(models.Tag).all()
    businesses = (
        db.query(models.Business)
        .options(
            joinedload(models.Business.tags),
            joinedload(models.Business.contacts),
            joinedload(models.Business.interactions),
            joinedload(models.Business.attachments),
            joinedload(models.Business.social_contacts),
        )
        .order_by(models.Business.id.asc())
        .all()
    )

    dump = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "version": "1.0",
        "tags": [
            {"id": t.id, "name": t.name, "category": t.category, "color": t.color}
            for t in tags
        ],
        "businesses": [
            {
                "id": b.id,
                "name": b.name,
                "city": b.city,
                "district": b.district,
                "address": b.address,
                "phone_normalized": b.phone_normalized,
                "source": b.source,
                "avatar_path": b.avatar_path,
                "extra_data": b.extra_data,
                "created_at": b.created_at.isoformat() if b.created_at else None,
                "updated_at": b.updated_at.isoformat() if b.updated_at else None,
                "tags": [t.name for t in (b.tags or [])],
                "contacts": [
                    {
                        "id": c.id,
                        "full_name": c.full_name,
                        "role": c.role,
                        "mobile_normalized": c.mobile_normalized,
                        "notes": c.notes,
                        "created_at": c.created_at.isoformat() if c.created_at else None,
                    }
                    for c in (b.contacts or [])
                ],
                "interactions": [
                    {
                        "id": i.id,
                        "contact_id": i.contact_id,
                        "status": i.status,
                        "summary": i.summary,
                        "next_followup_at": i.next_followup_at.isoformat() if i.next_followup_at else None,
                        "created_at": i.created_at.isoformat() if i.created_at else None,
                    }
                    for i in (b.interactions or [])
                ],
                "attachments": [
                    {
                        "id": a.id,
                        "file_path": a.file_path,
                        "caption": a.caption,
                        "created_at": a.created_at.isoformat() if a.created_at else None,
                    }
                    for a in (b.attachments or [])
                ],
            }
            for b in businesses
        ],
    }

    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("database.json", json.dumps(dump, ensure_ascii=False, indent=2))
        if UPLOAD_ROOT.exists():
            for file_path in UPLOAD_ROOT.rglob("*"):
                if file_path.is_file() and file_path.name != ".gitkeep":
                    arcname = Path("uploads") / file_path.relative_to(UPLOAD_ROOT)
                    zf.write(file_path, arcname=str(arcname))

    zip_buf.seek(0)
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    filename = f"BlackBook_FullBackup_{stamp}.zip"
    return StreamingResponse(
        zip_buf,
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@admin_router.get("/admin/backup-db")
def download_admin_db_backup(
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Generate and return a gzipped PostgreSQL SQL dump (.sql.gz) for admins."""
    db_url = make_url(DATABASE_URL)
    if not db_url.drivername.startswith("postgresql"):
        raise HTTPException(
            status_code=500,
            detail="بکاپ فوری دیتابیس فقط برای PostgreSQL پشتیبانی می‌شود.",
        )

    pg_env = os.environ.copy()
    if db_url.password:
        pg_env["PGPASSWORD"] = str(db_url.password)

    cmd = [
        "pg_dump",
        "-h", str(db_url.host or "db"),
        "-p", str(db_url.port or 5432),
        "-U", str(db_url.username or "admin"),
        "-d", str(db_url.database or "blackbook"),
        "--no-owner",
        "--no-acl",
    ]

    tmp_file = tempfile.NamedTemporaryFile(prefix="bb_db_", suffix=".sql.gz", delete=False)
    tmp_path = tmp_file.name
    tmp_file.close()

    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=pg_env,
        )
        with gzip.open(tmp_path, "wb", compresslevel=9) as gz_out:
            assert proc.stdout is not None
            while True:
                chunk = proc.stdout.read(65536)
                if not chunk:
                    break
                gz_out.write(chunk)
        stderr_bytes = proc.stderr.read() if proc.stderr else b""
        ret = proc.wait(timeout=180)
        if ret != 0:
            err_msg = stderr_bytes.decode("utf-8", errors="replace").strip()
            raise HTTPException(
                status_code=500,
                detail=f"خطا در اجرای pg_dump: {err_msg[:200] or 'unknown error'}",
            )
    except HTTPException:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise
    except FileNotFoundError:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise HTTPException(status_code=500, detail="ابزار pg_dump در کانتینر بک‌اند یافت نشد.")
    except Exception as exc:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise HTTPException(status_code=500, detail=f"خطا در تهیه بکاپ دیتابیس: {str(exc)[:200]}")

    write_audit_log(
        db,
        action="db_backup_downloaded",
        user=admin_user,
        detail="دانلود بکاپ فوری دیتابیس (.sql.gz)",
        ip_address=get_client_ip(request),
    )

    stamp = datetime.now(TEHRAN_TZ).strftime("%Y-%m-%d_%H-%M")
    filename = f"blackbook_db_{stamp}.sql.gz"
    return FileResponse(
        tmp_path,
        media_type="application/gzip",
        filename=filename,
        headers={"Cache-Control": "no-store"},
        background=BackgroundTask(os.unlink, tmp_path),
    )


# ==================== AI SMART CAPTURE ====================

@protected.post("/ai/parse")
def ai_parse_note(
    payload: schemas.SmartParseRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    if not payload.text or not payload.text.strip():
        raise HTTPException(status_code=400, detail="متن یادداشت نمی‌تواند خالی باشد.")
    return parse_smart_note(payload.text, db=db, current_user=current_user, business_id=payload.business_id)


@protected.post("/ai/commit", response_model=schemas.BusinessDetailOut, status_code=201)
def ai_commit_note(
    payload: schemas.SmartCommitRequest,
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    if not payload.summary or not payload.summary.strip():
        raise HTTPException(status_code=400, detail="خلاصه مکالمه الزامی است.")

    phones = extract_iran_phones(payload.phone)
    primary_phone = phones[0] if phones else None
    extra_phones = phones[1:] if len(phones) > 1 else []

    biz = None
    if payload.target_business_id:
        biz = db.query(models.Business).filter(models.Business.id == payload.target_business_id).first()
        biz = assert_business_access(biz, current_user)

    # اگر مشتری هدف مشخص نشده بود، بر اساس شماره تلفن بگرد تا تکراری نسازیم
    if biz is None and primary_phone:
        existing_by_phone = (
            db.query(models.Business)
            .filter(models.Business.phone_normalized == primary_phone)
            .first()
        )
        if existing_by_phone:
            is_shared_vault = existing_by_phone.stage in ("pool", "phonebook") and existing_by_phone.owner_id is None
            if current_user.role == "admin" or existing_by_phone.owner_id == current_user.id or is_shared_vault:
                biz = existing_by_phone
            else:
                owner_label = existing_by_phone.created_by_name or "همکار دیگر"
                raise HTTPException(
                    status_code=409,
                    detail=f"این شماره قبلاً در CRM توسط «{owner_label}» ثبت شده است و امکان ثبت تعامل روی مشتری همکار وجود ندارد.",
                )

    if biz is None:
        clean_name = (payload.business_name or "").strip() or (payload.contact_name or "").strip() or None
        if not clean_name and not primary_phone:
            raise HTTPException(
                status_code=400,
                detail="برای ساخت مشتری جدید، حداقل «نام فروشگاه/شخص» یا «شماره تماس» لازم است.",
            )

        extra = {}
        if extra_phones:
            extra["شماره‌های تماس دیگر"] = " ، ".join(extra_phones)

        biz = models.Business(
            name=clean_name[:250] if clean_name else None,
            phone_normalized=primary_phone,
            city=(payload.city or "").strip()[:95] or None,
            district=(payload.district or "").strip()[:95] or None,
            source=(payload.source or "ثبت هوشمند").strip()[:95] or "ثبت هوشمند",
            extra_data=extra,
            owner_id=current_user.id,
            created_by_id=current_user.id,
            created_by_name=current_user.full_name or current_user.username,
        )
        db.add(biz)
        db.flush()
    else:
        # تکمیل فیلدهای خالی مشتری موجود با دیتای جدید
        if not biz.name and payload.business_name and payload.business_name.strip():
            biz.name = payload.business_name.strip()[:250]
        if not biz.phone_normalized and primary_phone:
            dup = db.query(models.Business).filter(
                models.Business.phone_normalized == primary_phone,
                models.Business.id != biz.id,
            ).first()
            if not dup:
                biz.phone_normalized = primary_phone
        if not biz.city and payload.city and payload.city.strip():
            biz.city = payload.city.strip()[:95]
        if not biz.district and payload.district and payload.district.strip():
            biz.district = payload.district.strip()[:95]

    # ساخت یا اتصال تگ‌های استخراج‌شده
    existing_tag_ids = {t.id for t in (biz.tags or [])}
    for t_item in payload.tags or []:
        t_name = (t_item.name or "").strip()
        if not t_name:
            continue
        tag_obj = None
        if t_item.id:
            tag_obj = db.query(models.Tag).filter(models.Tag.id == t_item.id).first()
        if not tag_obj:
            tag_obj = db.query(models.Tag).filter(models.Tag.name == t_name).first()
        if not tag_obj:
            tag_obj = models.Tag(
                name=t_name[:95],
                category=t_item.category or "product",
                color=t_item.color or "#3b82f6",
            )
            db.add(tag_obj)
            db.flush()
        if tag_obj.id not in existing_tag_ids:
            biz.tags.append(tag_obj)
            existing_tag_ids.add(tag_obj.id)

    # ثبت شخص مرتبط در صورت وجود
    contact_obj = None
    if payload.contact_name and payload.contact_name.strip():
        c_name = payload.contact_name.strip()[:250]
        contact_obj = (
            db.query(models.Contact)
            .filter(models.Contact.business_id == biz.id, models.Contact.full_name == c_name)
            .first()
        )
        if not contact_obj:
            c_mobile = None
            if primary_phone and primary_phone.startswith("09"):
                dup_c = db.query(models.Contact).filter(
                    models.Contact.mobile_normalized == primary_phone
                ).first()
                if not dup_c:
                    c_mobile = primary_phone

            contact_obj = models.Contact(
                business_id=biz.id,
                full_name=c_name,
                role=(payload.contact_role or "").strip()[:95] or None,
                mobile_normalized=c_mobile,
            )
            db.add(contact_obj)
            db.flush()

    # ثبت مکالمه و یادآور پیگیری در تایم‌لاین
    interaction = models.Interaction(
        business_id=biz.id,
        contact_id=contact_obj.id if contact_obj else None,
        status=payload.status or "answered",
        summary=payload.summary.strip(),
        next_followup_at=payload.next_followup_at,
        created_by_id=current_user.id,
        created_by_name=current_user.full_name or current_user.username,
    )
    if biz.stage in ("pool", "phonebook"):
        biz.owner_id = biz.owner_id or current_user.id
        biz.stage = "archived" if (payload.status == "irrelevant") else "active"
    db.add(interaction)
    db.commit()

    if payload.status == "irrelevant":
        background_tasks.add_task(google_sync.bg_cleanup_irrelevant_business, biz.id)
    else:
        if biz.phone_normalized and biz.google_sync_status == "none":
            background_tasks.add_task(google_sync.bg_sync_business_to_google, biz.id)
        if contact_obj and contact_obj.mobile_normalized and contact_obj.google_sync_status == "none":
            background_tasks.add_task(google_sync.bg_sync_contact_to_google, contact_obj.id)

    return get_business(biz.id, current_user, db)


# ==================== DUPLICATE RADAR & GOOGLE CONTACTS SYNC ====================

@protected.get("/contacts/check-duplicate")
def check_duplicate_phone(
    phone: str = Query(..., min_length=3, max_length=64),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    canon = canonicalize_iran_phone(phone)
    variants = phone_lookup_variants(phone)
    if not canon and not variants:
        return {"normalized_phone": None, "crm_matches": [], "google_matches": []}

    lookup_set = list({*(variants or []), *([canon] if canon else [])})
    crm_matches = []
    seen_biz_ids: set[int] = set()

    biz_hits = (
        db.query(models.Business)
        .filter(models.Business.phone_normalized.in_(lookup_set))
        .limit(10)
        .all()
    )
    for b in biz_hits:
        seen_biz_ids.add(b.id)
        is_accessible = (
            (current_user.role == "admin")
            or (b.owner_id == current_user.id)
            or (b.stage in ("pool", "phonebook") and b.owner_id is None)
        )
        if not is_accessible:
            crm_matches.append({
                "business_id": None,
                "business_name": b.name,
                "contact_name": None,
                "phone": None,
                "owner_name": b.created_by_name or "همکار دیگر",
                "status": None,
                "stage": b.stage,
                "wa_tier": b.wa_tier,
                "wa_classification": b.wa_classification,
                "contact_suffix": b.contact_suffix,
                "is_other_owner": True,
            })
            continue
        last_inter = (
            db.query(models.Interaction)
            .filter(models.Interaction.business_id == b.id)
            .order_by(models.Interaction.created_at.desc(), models.Interaction.id.desc())
            .first()
        )
        crm_matches.append({
            "business_id": b.id,
            "business_name": b.name,
            "contact_name": None,
            "phone": b.phone_normalized,
            "owner_name": b.created_by_name,
            "status": last_inter.status if last_inter else None,
            "stage": b.stage,
            "wa_tier": b.wa_tier,
            "wa_classification": b.wa_classification,
            "contact_suffix": b.contact_suffix,
            "is_other_owner": False,
        })

    contact_hits = (
        db.query(models.Contact)
        .options(joinedload(models.Contact.business))
        .filter(models.Contact.mobile_normalized.in_(lookup_set))
        .limit(10)
        .all()
    )
    for c in contact_hits:
        if c.business_id in seen_biz_ids:
            continue
        b = c.business
        seen_biz_ids.add(c.business_id)
        is_accessible = (
            (current_user.role == "admin")
            or (b is not None and b.owner_id == current_user.id)
            or (b is not None and b.stage in ("pool", "phonebook") and b.owner_id is None)
        )
        if not is_accessible:
            crm_matches.append({
                "business_id": None,
                "business_name": b.name if b else None,
                "contact_name": None,
                "phone": None,
                "owner_name": (b.created_by_name if b else None) or "همکار دیگر",
                "status": None,
                "stage": b.stage if b else None,
                "wa_tier": b.wa_tier if b else None,
                "wa_classification": b.wa_classification if b else None,
                "contact_suffix": b.contact_suffix if b else None,
                "is_other_owner": True,
            })
            continue
        last_inter = (
            db.query(models.Interaction)
            .filter(models.Interaction.business_id == c.business_id)
            .order_by(models.Interaction.created_at.desc(), models.Interaction.id.desc())
            .first()
        )
        crm_matches.append({
            "business_id": c.business_id,
            "business_name": b.name if b else None,
            "contact_name": c.full_name,
            "phone": c.mobile_normalized,
            "owner_name": b.created_by_name if b else None,
            "status": last_inter.status if last_inter else None,
            "stage": b.stage if b else None,
            "wa_tier": b.wa_tier if b else None,
            "wa_classification": b.wa_classification if b else None,
            "contact_suffix": b.contact_suffix if b else None,
            "is_other_owner": False,
        })

    social_hits = (
        db.query(models.BusinessSocialContact)
        .options(joinedload(models.BusinessSocialContact.business))
        .filter(models.BusinessSocialContact.value.in_(lookup_set))
        .limit(10)
        .all()
    )
    for sc in social_hits:
        if sc.business_id in seen_biz_ids:
            continue
        b = sc.business
        seen_biz_ids.add(sc.business_id)
        is_accessible = (
            (current_user.role == "admin")
            or (b is not None and b.owner_id == current_user.id)
            or (b is not None and b.stage in ("pool", "phonebook") and b.owner_id is None)
        )
        if not is_accessible:
            crm_matches.append({
                "business_id": None,
                "business_name": b.name if b else None,
                "contact_name": None,
                "phone": None,
                "owner_name": (b.created_by_name if b else None) or "همکار دیگر",
                "status": None,
                "stage": b.stage if b else None,
                "wa_tier": b.wa_tier if b else None,
                "wa_classification": b.wa_classification if b else None,
                "contact_suffix": b.contact_suffix if b else None,
                "is_other_owner": True,
            })
            continue
        last_inter = (
            db.query(models.Interaction)
            .filter(models.Interaction.business_id == sc.business_id)
            .order_by(models.Interaction.created_at.desc(), models.Interaction.id.desc())
            .first()
        )
        crm_matches.append({
            "business_id": sc.business_id,
            "business_name": b.name if b else None,
            "contact_name": f"پیام‌رسان ({sc.platform})",
            "phone": sc.value,
            "owner_name": b.created_by_name if b else None,
            "status": last_inter.status if last_inter else None,
            "stage": b.stage if b else None,
            "wa_tier": b.wa_tier if b else None,
            "wa_classification": b.wa_classification if b else None,
            "contact_suffix": b.contact_suffix if b else None,
            "is_other_owner": False,
        })

    google_hits = (
        db.query(models.GoogleContactCache)
        .filter(models.GoogleContactCache.normalized_phone.in_(lookup_set))
        .limit(10)
        .all()
    )
    google_matches = [
        {
            "resource_name": g.resource_name,
            "display_name": g.display_name,
            "raw_phone": g.raw_phone,
            "normalized_phone": g.normalized_phone,
            "organization": g.organization,
        }
        for g in google_hits
    ]

    return {
        "normalized_phone": canon,
        "crm_matches": crm_matches,
        "google_matches": google_matches,
    }


@protected.post("/businesses/{business_id}/google-sync", response_model=schemas.BusinessDetailOut)
def manual_sync_business_google(
    business_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)
    if not biz.phone_normalized:
        raise HTTPException(status_code=400, detail="این مشتری شماره تماس ثبت‌شده‌ای ندارد.")
    first_contact = (
        db.query(models.Contact)
        .filter(models.Contact.business_id == biz.id)
        .order_by(models.Contact.id.asc())
        .first()
    )
    status_res = google_sync.sync_record_to_google(
        db=db,
        record=biz,
        raw_phone=biz.phone_normalized,
        business_name=biz.name,
        contact_name=first_contact.full_name if first_contact else None,
        owner_user_id=biz.owner_id or biz.created_by_id,
    )
    if status_res == "inactive":
        raise HTTPException(status_code=400, detail="اتصال گوگل شرکت هنوز فعال نشده است.")
    if status_res == "error":
        raise HTTPException(status_code=502, detail="خطا در ارتباط با Google Contacts.")
    return get_business(biz.id, current_user, db)


@protected.delete("/businesses/{business_id}/google-sync", response_model=schemas.BusinessDetailOut)
def manual_unlink_or_delete_business_google(
    business_id: int,
    force_delete: bool = Query(False),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)
    if biz.google_resource_name and (biz.google_created_by_crm or force_delete):
        google_sync.delete_google_resource(db, biz.google_resource_name)
    biz.google_resource_name = None
    biz.google_etag = None
    biz.google_created_by_crm = False
    biz.google_sync_status = "none"
    db.commit()
    return get_business(biz.id, current_user, db)


@protected.post("/businesses/{business_id}/contacts/{contact_id}/google-sync", response_model=schemas.ContactOut)
def manual_sync_contact_google(
    business_id: int,
    contact_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)
    contact = (
        db.query(models.Contact)
        .filter(models.Contact.id == contact_id, models.Contact.business_id == business_id)
        .first()
    )
    if not contact:
        raise HTTPException(status_code=404, detail="شخص پیدا نشد.")
    if not contact.mobile_normalized:
        raise HTTPException(status_code=400, detail="این شخص شماره موبایل ثبت‌شده‌ای ندارد.")
    status_res = google_sync.sync_record_to_google(
        db=db,
        record=contact,
        raw_phone=contact.mobile_normalized,
        business_name=biz.name,
        contact_name=contact.full_name,
        owner_user_id=biz.owner_id or biz.created_by_id,
    )
    if status_res == "inactive":
        raise HTTPException(status_code=400, detail="اتصال گوگل شرکت هنوز فعال نشده است.")
    if status_res == "error":
        raise HTTPException(status_code=502, detail="خطا در ارتباط با Google Contacts.")
    db.refresh(contact)
    return contact


@protected.delete("/businesses/{business_id}/contacts/{contact_id}/google-sync", response_model=schemas.ContactOut)
def manual_unlink_or_delete_contact_google(
    business_id: int,
    contact_id: int,
    force_delete: bool = Query(False),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    assert_business_access(biz, current_user)
    contact = (
        db.query(models.Contact)
        .filter(models.Contact.id == contact_id, models.Contact.business_id == business_id)
        .first()
    )
    if not contact:
        raise HTTPException(status_code=404, detail="شخص پیدا نشد.")
    if contact.google_resource_name and (contact.google_created_by_crm or force_delete):
        google_sync.delete_google_resource(db, contact.google_resource_name)
    contact.google_resource_name = None
    contact.google_etag = None
    contact.google_created_by_crm = False
    contact.google_sync_status = "none"
    db.commit()
    db.refresh(contact)
    return contact


@protected.get("/google/status")
def get_google_status(
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    integration = google_sync.get_or_create_integration(db)
    cached_count = db.query(func.count(models.GoogleContactCache.id)).scalar() or 0
    resp = {
        "is_active": google_sync.is_google_sync_active(integration),
        "configured": bool(integration.client_id and integration.client_secret),
        "account_email": integration.account_email,
        "last_synced_at": integration.last_synced_at,
        "cached_count": cached_count,
    }
    if current_user.role == "admin":
        resp["client_id"] = integration.client_id or ""
        resp["has_client_secret"] = bool(integration.client_secret)
        resp["redirect_uri"] = integration.redirect_uri or ""
        resp["contact_group_resource"] = integration.contact_group_resource
    return resp


@admin_router.post("/google/config")
def save_google_config(
    payload: schemas.GoogleConfigRequest,
    db: Session = Depends(get_db),
):
    integration = google_sync.get_or_create_integration(db)
    integration.client_id = payload.client_id.strip()
    if payload.client_secret and payload.client_secret.strip():
        integration.client_secret = payload.client_secret.strip()
    elif not integration.client_secret:
        raise HTTPException(status_code=400, detail="لطفاً Client Secret را وارد کنید.")
    integration.redirect_uri = payload.redirect_uri.strip()
    db.commit()
    return {"ok": True}


@admin_router.get("/google/auth-url")
def get_google_auth_url(
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    integration = google_sync.get_or_create_integration(db)
    url = google_sync.build_google_auth_url(integration, admin_user.id)
    return {"auth_url": url}


@app.get("/google/callback")
def google_oauth_callback(
    background_tasks: BackgroundTasks,
    code: str | None = Query(None),
    state: str | None = Query(None),
    error: str | None = Query(None),
    db: Session = Depends(get_db),
):
    if error:
        return RedirectResponse(url=f"/?google_oauth=error&msg={quote(error)}")
    if not code or not state:
        return RedirectResponse(url="/?google_oauth=error&msg=missing_code_or_state")

    admin_uid = google_sync.verify_oauth_state(state)
    if not admin_uid:
        return RedirectResponse(url="/?google_oauth=error&msg=invalid_or_expired_state")

    admin_user = (
        db.query(models.User)
        .filter(
            models.User.id == admin_uid,
            models.User.role == "admin",
            models.User.is_active.is_(True),
        )
        .first()
    )
    if not admin_user:
        return RedirectResponse(url="/?google_oauth=error&msg=unauthorized_admin")

    integration = google_sync.get_or_create_integration(db)
    try:
        google_sync.exchange_code_and_connect(db, integration, code, connected_by_user_id=admin_user.id)
        write_audit_log(
            db,
            action="google_connected",
            user=admin_user,
            detail=f"اتصال حساب گوگل دفتر: {integration.account_email or 'unknown'}",
        )
        background_tasks.add_task(google_sync.bg_initial_google_sync)
        return RedirectResponse(url="/?google_oauth=success")
    except HTTPException as exc:
        return RedirectResponse(url=f"/?google_oauth=error&msg={quote(str(exc.detail))}")
    except Exception:
        return RedirectResponse(url="/?google_oauth=error&msg=oauth_exchange_failed")


@admin_router.post("/google/exchange-code")
def manual_exchange_google_code(
    payload: schemas.GoogleExchangeCodeRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    integration = google_sync.get_or_create_integration(db)
    google_sync.exchange_code_and_connect(
        db,
        integration,
        payload.code,
        connected_by_user_id=admin_user.id,
    )
    write_audit_log(
        db,
        action="google_connected",
        user=admin_user,
        detail=f"اتصال دستی حساب گوگل دفتر: {integration.account_email or 'unknown'}",
        ip_address=get_client_ip(request),
    )
    background_tasks.add_task(google_sync.bg_initial_google_sync)
    return {
        "ok": True,
        "account_email": integration.account_email,
        "is_active": integration.is_active,
    }


@protected.post("/google/sync-cache")
def trigger_google_cache_sync(db: Session = Depends(get_db)):
    res = google_sync.sync_google_contacts_cache(db)
    integration = google_sync.get_or_create_integration(db)
    return {
        "ok": True,
        "synced_events": res["synced_events"],
        "total_cached": res["total_cached"],
        "last_synced_at": integration.last_synced_at,
    }


@admin_router.post("/google/disconnect")
def disconnect_google(
    request: Request,
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    google_sync.disconnect_google_integration(db)
    write_audit_log(
        db,
        action="google_disconnected",
        user=admin_user,
        detail="قطع اتصال حساب گوگل دفتر",
        ip_address=get_client_ip(request),
    )
    return {"ok": True}


# ==================== DORMANT LEAD POOL (مخزن) ====================

WA_NAME_BLACKLIST_RAW = {
    "فاطمه ملك",
    "فاطمه ملک",
    "صدیقه",
    "کارشناس فروش",
    "کارشناس فروش",
    "فاطمه میرزاییان",
    "رمضانعلی",
    "محبوبه پژومان",
    "مریم عنائی",
    "مونا آزما",
    "عاطفه صادقي",
    "عاطفه صادقی",
    "شایسته نیکفر",
}


def _normalize_persian_text(val: str) -> str:
    return re.sub(
        r"\s+",
        " ",
        (val or "")
        .replace("ي", "ی")
        .replace("ك", "ک")
        .replace("\u200c", " ")
        .strip(),
    )


WA_NAME_BLACKLIST = {_normalize_persian_text(n) for n in WA_NAME_BLACKLIST_RAW}

WA_TAG_DEFAULT_COLORS = {
    "استخر و جکوزی": "#06b6d4",
    "موتور برق و ژنراتور": "#f59e0b",
    "موتورخانه و گرمایش": "#ef4444",
}

CONTACT_SUFFIX_RE = re.compile(r"(?:[\s\-_\/\.]+)([A-Za-z]{1,2})$")

PRESET_LEAD_SOURCES = [
    "دیوار",
    "همکار",
    "مجری",
    "آشنایی از سایت",
    "واتساپ",
    "اینستاگرام",
    "نمایشگاه",
    "معرفی",
    "تماس ورودی",
]

def _normalize_wa_analysis_text(val: str | None) -> str:
    if not val:
        return ""
    s = str(val).translate(PERSIAN_ARABIC_TO_EN)
    s = (
        s.replace("ي", "ی")
        .replace("ك", "ک")
        .replace("ة", "ه")
        .replace("ؤ", "و")
        .replace("إ", "ا")
        .replace("أ", "ا")
        .replace("\u200c", " ")
        .replace("\u200f", "")
        .replace("\u200e", "")
        .replace("\ufeff", "")
    )
    return re.sub(r"\s+", " ", s).strip().lower()


WA_PAYMENT_RE = re.compile(
    r"شبا|واریز|باربری|بیجک|فیش|ارسال بار|کارت\s*به\s*کارت|کارت\s*ب\s*کارت|پایا|ساتنا|بارنامه|کد\s*پیگیری|شماره\s*پیگیری|تسویه"
)
WA_CUST_PAYMENT_RE = re.compile(
    r"واریز\s*(?:شد|کردم|میکنم|می کنم|انجام|گردید|زدم|زدن|میخواد|بفرمایید)|"
    r"فیش\s*(?:واریز|شبا|ارسال|براتون|خدمتتون)|"
    r"رسید\s*(?:انتقال|واریز|تراکنش|پرداخت)|"
    r"شماره\s*پیگیری|کد\s*پیگیری|پایا|ساتنا|"
    r"تسویه\s*(?:شد|کردم|میکنم|می کنم|انجام|میشود)|"
    r"کارت\s*به\s*کارت|کارت\s*ب\s*کارت|بیجک|بارنامه|"
    r"باربری\s+\S+\s+بفرست|با\s*باربری|با\s*تیپاکس|با\s*پیک\s*بفرست|"
    r"برام\s*فاکتور|فاکتور\s*(?:بفرستید|زحمت|بزنید|کنید|میکنید)|"
    r"تحویل\s*(?:میگیرم|گرفتم|میگرم)"
)
WA_OUT_BILLING_RE = re.compile(
    r"در\s*یک\s*فیش|اعتبار\s*(?:این\s*)?حساب\s*تا|فیش\s*واریز\s*لطف|فیش\s*ارسال\s*بفرمایید|"
    r"زحمت\s*تسویه|بعد\s*از\s*تسویه|ممنون(?:م)?\s*از\s*واریزی|بیجک|بارنامه|"
    r"ارسال\s*شد\s*خدمتتون|بستتون\s*ارسال|ارسال\s*شد\s*بستتون|با\s*باربری\s*ارسال|تحویل\s*باربری|ارسال\s*شد\s*با\s*تیپاکس"
)
WA_WE_PAY_THEM_RE = re.compile(
    r"براتون\s*واریز|برایتان\s*واریز|به\s*حسابتون|به\s*حساب\s*شما|رسید\s*واریزی\s*به|"
    r"واریز\s*کنم\s*براتون|براتون\s*واریز\s*کنن|فیش\s*واریزی\s*میفرستم|کرایه"
)
WA_NEGATED_PAYMENT_RE = re.compile(
    r"واریز\s*نفرمایید|واریز\s*نکنید|مدت\s*حساب\s*تمام\s*شده|اشتباه\s*شده"
)
WA_NON_BUYER_NAME_RE = re.compile(
    r"^(?:راننده|پیک|باربری|تیپاکس|پست)\b|راننده\s+|پیک\s+لوکیشن"
)
WA_IBAN_CANDIDATE_RE = re.compile(r"\bir[\d\s_\-]{22,34}", re.IGNORECASE)
WA_CARD_PREFIX_RE = re.compile(
    r"(?:6037|6219|6221|6274|6273|6280|6104|5892|5022|5029|5041|6393|6396|6063|5859|6276|6277|6279|5054|5057|5058|6362|6369)\d{12}"
)
WA_INQUIRY_RE = re.compile(
    r"قیمت|پیش\s*فاکتور|فاکتور|موجود|موجودی|لیست|چند|تخفیف|شرایط|کاتالوگ|دیتاشیت|"
    r"دارین|دارید|بفرستید|میفرستید|پمپ|فیلتر|سیرکوله|ایماکس|مستر\s*پول|هیتر|سونا|"
    r"استخر|جکوزی|ژنراتور|موتور\s*برق|کلر\s*زن|اسکیمر|مبدل|کفکش|سختی\s*گیر|"
    r"یدکی|قطعه|گارانتی|سفارش|تعداد|نقدی|چکی|همکاری|ارسال|mfv|sph|emaux|mr\.?\s*pool|max\s*power"
)
WA_OUT_PRICE_REPLY_RE = re.compile(
    r"پیش\s*فاکتور|تقدیمتان|تقدیم\s*شما|تومان|تومن|ریال|قیمت|درصد\s*تخفیف|موجود\s*(?:هست|داریم|نیست)|کاتالوگ"
)
WA_AUTO_REPLY_RE = re.compile(
    r"پیام\s*شما\s*دریافت\s*شد|"
    r"در\s*حال\s*حاضر\s*(?:امکان\s*پاسخگویی|در\s*دسترس\s*نیستیم|پاسخگو\s*نیستیم)|"
    r"در\s*(?:اولین|اسرع)\s*(?:فرصت|وقت|زمان)\s*(?:پاسخ|به\s*پیام|به\s*پیغام|با\s*شما\s*تماس)|"
    r"همکاران\s*ما\s*در\s*(?:اسرع|اولین)|"
    r"از\s*(?:تماس|پیام|ارتباط)\s*شما\s*(?:با\s*.{1,60}?)?(?:سپاس\s*گزاریم|سپاس\s*گذاریم|متشکریم|ممنونیم)|"
    r"با\s*(?:تشکر|سپاس)\s*از\s*(?:تماس|پیام|انتخاب)|"
    r"به\s*(?:صفحه\s*)?واتس\s*اپ\s*.{1,50}?خوش\s*آمدید|"
    r"لطفا\s*بفرمایید\s*(?:ما\s*)?چگونه\s*می\s*توانیم\s*(?:به\s*شما\s*کمک|کمکتان)|"
    r"پاسخگوی\s*شما\s*خواهیم\s*بود|پاسخگو\s*خواهیم\s*بود|"
    r"خارج\s*از\s*ساعت\s*کاری|"
    r"automatically\s*generated|auto[- ]?reply|away\s*message|thank\s*you\s*for\s*contacting",
    re.IGNORECASE,
)
WA_COURTESY_TOKEN_RE = re.compile(
    r"\b(?:"
    r"سلام|درود|وقت\s*بخیر|وقتتون\s*بخیر|صبح\s*بخیر|روز\s*بخیر|عصر\s*بخیر|"
    r"خسته\s*نباشید|ارادت|مخلصیم|خیلی\s*مخلصیم|عرض\s*ادب|ادب|"
    r"ممنون|ممنونم|ممنونیم|خیلی\s*ممنون|بسیار\s*ممنون|ممنون\s*از\s*شما|ممنونم\s*ازتون|ممنونم\s*از\s*شما|"
    r"متشکر|متشکرم|متشکریم|سپاس|سپاسگزارم|سپاسگذارم|سپاس\s*فراوان|تشکر|مرسی|عزیزم|"
    r"قربان\s*شما|قربانت|فدات|لطف\s*کردید|لطف\s*کردین|لطف\s*دارید|بزرگوارید|"
    r"دستتون\s*درد\s*نکنه|دست\s*شما\s*درد\s*نکنه|دسستتون\s*درد\s*نکنه|"
    r"موفق\s*باشید|زنده\s*باشید|سلامت\s*باشید|پایدار\s*باشید|پیروز\s*باشید|مانا\s*باشید|خداقوت|"
    r"انشالله|ان\s*شا\s*الله|ان\s*شاء\s*الله|حتما|بله\s*حتما|بله|چشم|به\s*روی\s*چشم|"
    r"باشه|اوکی|اکی|حله|خوبه|عالی|عالیه|بسیار\s*عالی|خواهش\s*میکنم|خواهش\s*می\s*کنم|قابل\s*نداره|"
    r"در\s*خدمتیم|در\s*خدمتتونم|در\s*خدمتم|مزاحمتون\s*میشیم|بررسی\s*میشه|بله\s*بررسی\s*میشه|"
    r"شما|هم|از|و|یا|جناب|آقای|آقا|خانم|مهندس|دکتر|همکار|گرامی|عزیز|محترم|"
    r"ok|okay|thanks|thx|tnx|yes|hi|hello|good|great|done"
    r")\b",
    re.IGNORECASE,
)
WA_WORD_CHARS_RE = re.compile(r"[a-z0-9\u0600-\u06ff]+", re.IGNORECASE)
WA_CLASSIFICATION_PRIORITY_BASE = {
    "active_weekly": 60000,
    "active_periodic": 50000,
    "inactive_buyer": 40000,
    "potential_buyer": 30000,
    "other": 20000,
    "unresponsive": 10000,
}
WA_CLASSIFICATION_TO_TIER = {
    "active_weekly": "past_buyer",
    "active_periodic": "past_buyer",
    "inactive_buyer": "past_buyer",
    "potential_buyer": "warm_inquiry",
    "other": "weak_reply",
    "unresponsive": "no_reply",
}
_WA_EPOCH_UTC = datetime(1970, 1, 1, tzinfo=timezone.utc)


def _has_iban_or_card(norm_txt: str) -> bool:
    if not norm_txt:
        return False
    for m in WA_IBAN_CANDIDATE_RE.finditer(norm_txt):
        digits = re.sub(r"\D", "", m.group(0))
        if len(digits) >= 24:
            return True
    compact = re.sub(r"[\s\-_]+", "", norm_txt)
    if WA_CARD_PREFIX_RE.search(compact):
        return True
    return False


def _is_closing_or_courtesy_only(norm_txt: str, msg_type: str | None) -> bool:
    mtype = (msg_type or "text").strip().lower()
    if mtype == "sticker":
        return True
    if mtype in ("audio", "image", "document", "video", "location", "contact"):
        return False
    if not norm_txt:
        return True
    if "?" in norm_txt or "؟" in norm_txt:
        return False
    words = WA_WORD_CHARS_RE.findall(norm_txt)
    if not words:
        return True
    if WA_INQUIRY_RE.search(norm_txt) or WA_CUST_PAYMENT_RE.search(norm_txt):
        return False
    cleaned = WA_COURTESY_TOKEN_RE.sub(" ", " ".join(words))
    rem = WA_WORD_CHARS_RE.findall(cleaned)
    return len(rem) == 0


def _is_pure_greeting(norm_txt: str) -> bool:
    if not norm_txt:
        return False
    words = WA_WORD_CHARS_RE.findall(norm_txt)
    if not words or len(words) > 6:
        return False
    return bool(re.search(r"\b(?:سلام|درود|وقت\s*بخیر|صبح\s*بخیر|روز\s*بخیر|hi|hello)\b", norm_txt))


def _sync_pool_activity_folders(
    db: Session,
    active_ids: list[int],
    inactive_ids: list[int],
    active_folder_id: int | None,
    inactive_folder_id: int | None,
) -> None:
    if active_folder_id and active_ids:
        _assign_business_folders(
            db,
            active_ids,
            add_folder_ids=[active_folder_id],
            remove_folder_ids=[inactive_folder_id] if inactive_folder_id else None,
        )
    if inactive_folder_id and inactive_ids:
        _assign_business_folders(
            db,
            inactive_ids,
            add_folder_ids=[inactive_folder_id],
            remove_folder_ids=[active_folder_id] if active_folder_id else None,
        )


def extract_contact_suffix(name: str | None) -> str | None:
    if not name:
        return None
    m = CONTACT_SUFFIX_RE.search(str(name).strip())
    if not m:
        return None
    return m.group(1).upper()


def _build_google_lookup(db: Session) -> dict[str, tuple[str | None, str | None]]:
    """ساخت جدول جستجوی دقیق شماره -> (نام اصلی ذخیره‌شده بدون هیچ تغییری، resource_name)."""
    google_lookup: dict[str, tuple[str | None, str | None]] = {}
    for g_norm, g_raw, g_name, g_res in db.query(
        models.GoogleContactCache.normalized_phone,
        models.GoogleContactCache.raw_phone,
        models.GoogleContactCache.display_name,
        models.GoogleContactCache.resource_name,
    ).all():
        clean_g_name = (g_name or "").strip() or None
        if clean_g_name and is_meaningless_value(clean_g_name):
            clean_g_name = None
        candidates = []
        if g_norm:
            candidates.extend(phone_lookup_variants(g_norm))
        if g_raw:
            for raw_part in re.split(r"[/,،;]+", str(g_raw)):
                candidates.extend(phone_lookup_variants(raw_part))
        for variant in candidates:
            prev = google_lookup.get(variant)
            if not prev or (not prev[0] and clean_g_name):
                google_lookup[variant] = (clean_g_name, g_res)
    return google_lookup


WA_PREVIEW_TYPE_LABELS = {
    "audio": "🎤 پیام صوتی",
    "image": "🖼️ تصویر",
    "video": "🎬 ویدیو",
    "document": "📄 فایل",
    "location": "📍 موقعیت مکانی",
    "contact": "👤 مخاطب",
    "sticker": "🏷️ استیکر",
}


def _format_wa_preview_lines(recent_msgs: list[tuple[bool, str | None, str | None]]) -> str:
    """قالب‌بندی ۲ پیام آخر واتساپ برای کش پیش‌نمایش کارت."""
    lines: list[str] = []
    for from_me, mtype, mtext in recent_msgs:
        who = "ما" if from_me else "مشتری"
        norm_type = mtype or "text"
        if norm_type != "text" and norm_type in WA_PREVIEW_TYPE_LABELS:
            body = WA_PREVIEW_TYPE_LABELS[norm_type]
            if norm_type in ("image", "document") and mtext and not re.search(r"\.(opus|jpg|jpeg|png|webp|mp4)$", mtext.strip(), re.I):
                body = f"{body}: {mtext.strip()[:90]}"
        else:
            body = (mtext or "").strip()[:120]
        if body:
            lines.append(f"{who}: {body}")
    return "\n".join(lines)


def recompute_whatsapp_metrics(
    db: Session,
    business_ids: list[int] | None = None,
    pool_only: bool = False,
) -> dict:
    """محاسبه دقیق ۴ تاریخ کلیدی، تشخیص اتوریپلای و بی‌پاسخ واقعی، طبقه‌بندی هوشمند و امتیاز اولویت."""
    if business_ids is not None:
        target_ids = sorted(set(business_ids))
    elif pool_only:
        target_ids = [
            r[0]
            for r in db.query(models.Business.id)
            .filter(models.Business.stage == "pool")
            .order_by(models.Business.id.asc())
            .all()
        ]
    else:
        target_ids = [
            r[0]
            for r in db.query(models.WhatsAppMessage.business_id)
            .distinct()
            .order_by(models.WhatsAppMessage.business_id.asc())
            .all()
        ]

    folder_rows = (
        db.query(models.Folder.id, models.Folder.name)
        .filter(models.Folder.name.in_(["فعال", "غیر فعال"]))
        .all()
    )
    folder_id_by_name = {name: int(fid) for fid, name in folder_rows}
    active_folder_id = folder_id_by_name.get("فعال")
    inactive_folder_id = folder_id_by_name.get("غیر فعال")

    now_utc = datetime.now(timezone.utc)
    cutoff_45d = now_utc - timedelta(days=45)
    classification_counts: dict[str, int] = {
        "active_weekly": 0,
        "active_periodic": 0,
        "inactive_buyer": 0,
        "potential_buyer": 0,
        "unresponsive": 0,
        "other": 0,
    }
    processed = 0

    chunk_size = 250
    for i in range(0, len(target_ids), chunk_size):
        chunk_ids = target_ids[i : i + chunk_size]
        rows = (
            db.query(
                models.WhatsAppMessage.business_id,
                models.WhatsAppMessage.id,
                models.WhatsAppMessage.ts,
                models.WhatsAppMessage.from_me,
                models.WhatsAppMessage.msg_type,
                models.WhatsAppMessage.text,
            )
            .filter(models.WhatsAppMessage.business_id.in_(chunk_ids))
            .order_by(models.WhatsAppMessage.business_id.asc(), models.WhatsAppMessage.id.asc())
            .all()
        )

        by_biz: dict[int, list[tuple[int, str | None, bool, str | None, str | None]]] = {}
        for bid, mid, ts_val, from_me_val, mtype_val, text_val in rows:
            by_biz.setdefault(bid, []).append((int(mid), ts_val, bool(from_me_val), mtype_val, text_val))

        biz_objs = (
            db.query(models.Business)
            .filter(models.Business.id.in_(chunk_ids))
            .all()
        )
        biz_map = {b.id: b for b in biz_objs}
        pool_active_ids: list[int] = []
        pool_inactive_ids: list[int] = []

        for bid in chunk_ids:
            biz = biz_map.get(bid)
            if not biz:
                continue
            if pool_only and biz.stage != "pool":
                continue

            raw_msgs = by_biz.get(bid, [])
            if not raw_msgs:
                if not getattr(biz, "wa_classification_manual", False):
                    biz.wa_classification = "unresponsive"
                cls_val = biz.wa_classification or "unresponsive"
                biz.wa_tier = WA_CLASSIFICATION_TO_TIER.get(cls_val, "no_reply")
                biz.wa_needs_reply = False
                biz.wa_priority_score = WA_CLASSIFICATION_PRIORITY_BASE.get(cls_val, 10000)
                if biz.stage == "pool":
                    pool_inactive_ids.append(biz.id)
                classification_counts[cls_val] = classification_counts.get(cls_val, 0) + 1
                processed += 1
                continue

            parsed_msgs: list[tuple[datetime | None, int, bool, str, str, str]] = []
            for mid, ts_val, from_me_val, mtype_val, text_val in raw_msgs:
                dt = _parse_wa_datetime(ts_val)
                raw_txt = (text_val or "").strip()
                norm_txt = _normalize_wa_analysis_text(raw_txt)
                mtype = (mtype_val or "text").strip().lower()
                parsed_msgs.append((dt, mid, from_me_val, mtype, raw_txt, norm_txt))
            parsed_msgs.sort(key=lambda x: (x[0] or _WA_EPOCH_UTC, x[1]))

            # Pass 1: Detect repeated WhatsApp Business auto-replies behaviorally
            long_in_counts: dict[str, int] = {}
            long_in_fast_after_out: set[str] = set()
            prev_out_dt: datetime | None = None
            for dt, _mid, from_me_val, mtype, _raw_txt, norm_txt in parsed_msgs:
                if from_me_val:
                    if dt is not None:
                        prev_out_dt = dt
                elif mtype == "text" and len(norm_txt) >= 40:
                    if (
                        not WA_CUST_PAYMENT_RE.search(norm_txt)
                        and not _has_iban_or_card(norm_txt)
                        and "مبلغ" not in norm_txt
                        and "رسید" not in norm_txt
                    ):
                        long_in_counts[norm_txt] = long_in_counts.get(norm_txt, 0) + 1
                        if (
                            prev_out_dt is not None
                            and dt is not None
                            and 0 <= (dt - prev_out_dt).total_seconds() <= 180
                        ):
                            long_in_fast_after_out.add(norm_txt)

            behavioral_auto_replies = {
                txt
                for txt, cnt in long_in_counts.items()
                if cnt >= 2 and txt in long_in_fast_after_out
            }

            # Pass 2: Compute chronological metrics, real engagement, and payment direction
            first_dt: datetime | None = None
            last_dt: datetime | None = None
            last_cust_dt: datetime | None = None
            last_substantive_dt: datetime | None = None
            last_out_dt: datetime | None = None
            last_sender: str | None = None

            out_msgs = 0
            real_in_msgs = 0
            substantive_in_msgs = 0
            media_in_count = 0

            real_in_days = set()
            substantive_in_days = set()
            recent_active_days_45 = set()
            inquiry_days = set()
            out_price_days = set()

            cust_payment_dates = set()
            cust_last_payment_dt: datetime | None = None
            out_billing_dates = set()
            out_last_billing_dt: datetime | None = None
            vendor_payment_hits = 0
            recent_billing_dt: datetime | None = None

            last_out_idx = -1
            last_out_msg_dt: datetime | None = None
            msg_flags: list[tuple[bool, bool, bool, datetime | None, str, str]] = []

            for idx, (dt, _mid, from_me_val, mtype, _raw_txt, norm_txt) in enumerate(parsed_msgs):
                last_sender = "ما" if from_me_val else "مشتری"
                if dt is not None:
                    if first_dt is None or dt < first_dt:
                        first_dt = dt
                    if last_dt is None or dt > last_dt:
                        last_dt = dt
                    t_day = dt.astimezone(TEHRAN_TZ).date()
                else:
                    t_day = None

                if from_me_val:
                    out_msgs += 1
                    last_out_idx = idx
                    if dt is not None:
                        last_out_msg_dt = dt
                        if last_out_dt is None or dt > last_out_dt:
                            last_out_dt = dt
                    if t_day is not None and (
                        (norm_txt and WA_OUT_PRICE_REPLY_RE.search(norm_txt))
                        or mtype == "document"
                    ):
                        out_price_days.add(t_day)
                    if norm_txt:
                        if WA_WE_PAY_THEM_RE.search(norm_txt):
                            vendor_payment_hits += 1
                        elif not WA_NEGATED_PAYMENT_RE.search(norm_txt):
                            if _has_iban_or_card(norm_txt) or WA_OUT_BILLING_RE.search(norm_txt):
                                out_billing_dates.add(t_day or ("nodate", len(out_billing_dates)))
                                if dt is not None:
                                    recent_billing_dt = dt
                                    if out_last_billing_dt is None or dt > out_last_billing_dt:
                                        out_last_billing_dt = dt
                    msg_flags.append((True, False, False, dt, mtype, norm_txt))
                else:
                    is_auto = bool(
                        norm_txt
                        and (
                            norm_txt in behavioral_auto_replies
                            or WA_AUTO_REPLY_RE.search(norm_txt)
                        )
                    )
                    if is_auto:
                        msg_flags.append((False, True, False, dt, mtype, norm_txt))
                        continue

                    real_in_msgs += 1
                    if dt is not None and (last_cust_dt is None or dt > last_cust_dt):
                        last_cust_dt = dt
                    if t_day is not None:
                        real_in_days.add(t_day)
                        if dt is not None and dt >= cutoff_45d:
                            recent_active_days_45.add(t_day)

                    is_substantive = not _is_closing_or_courtesy_only(norm_txt, mtype)
                    if is_substantive:
                        substantive_in_msgs += 1
                        if dt is not None and (last_substantive_dt is None or dt > last_substantive_dt):
                            last_substantive_dt = dt
                        if t_day is not None:
                            substantive_in_days.add(t_day)
                        if mtype in ("audio", "image", "document"):
                            media_in_count += 1

                    if norm_txt and WA_INQUIRY_RE.search(norm_txt):
                        inquiry_days.add(t_day or ("nodate", len(inquiry_days)))

                    is_cust_payment = bool(norm_txt and WA_CUST_PAYMENT_RE.search(norm_txt))
                    is_receipt_media = bool(
                        mtype in ("image", "document")
                        and recent_billing_dt is not None
                        and dt is not None
                        and 0 <= (dt - recent_billing_dt).total_seconds() <= 172800
                    )
                    if is_cust_payment or is_receipt_media:
                        cust_payment_dates.add(t_day or ("nodate", len(cust_payment_dates)))
                        if dt is not None and (cust_last_payment_dt is None or dt > cust_last_payment_dt):
                            cust_last_payment_dt = dt

                    msg_flags.append((False, False, is_substantive, dt, mtype, norm_txt))

            # Same-day voice/photo chat where we replied with price/proforma/PDF -> inquiry day
            for d_match in substantive_in_days.intersection(out_price_days):
                inquiry_days.add(d_match)

            norm_biz_name = _normalize_wa_analysis_text(biz.name)
            is_non_buyer_name = bool(norm_biz_name and WA_NON_BUYER_NAME_RE.search(norm_biz_name))
            is_pure_vendor = bool(
                vendor_payment_hits >= 1
                and len(cust_payment_dates) == 0
                and len(out_billing_dates) == 0
            )

            payment_dates = set()
            last_payment_dt: datetime | None = None
            if not is_non_buyer_name and not is_pure_vendor:
                if len(cust_payment_dates) >= 1:
                    payment_dates = cust_payment_dates | out_billing_dates
                    candidates = [d for d in (cust_last_payment_dt, out_last_billing_dt) if d is not None]
                    last_payment_dt = max(candidates) if candidates else None
                elif len(out_billing_dates) >= 1 and real_in_msgs >= 1 and vendor_payment_hits == 0:
                    payment_dates = set(out_billing_dates)
                    last_payment_dt = out_last_billing_dt

            # Determine real unanswered status (ignoring stickers, courtesy closings, auto-replies)
            needs_reply = False
            if last_out_idx < len(msg_flags) - 1:
                for _fm, is_auto, is_sub, dt, _mtype, norm_txt in msg_flags[last_out_idx + 1 :]:
                    if is_auto:
                        continue
                    if is_sub:
                        needs_reply = True
                        break
                    if _is_pure_greeting(norm_txt):
                        if out_msgs == 0 or (
                            last_out_msg_dt is not None
                            and dt is not None
                            and (dt - last_out_msg_dt).total_seconds() >= 21600
                        ):
                            needs_reply = True
                            break

            days_since_customer = (
                max(0, (now_utc - last_cust_dt).days) if last_cust_dt is not None else 999999
            )
            days_since_substantive = (
                max(0, (now_utc - last_substantive_dt).days)
                if last_substantive_dt is not None
                else 999999
            )
            days_since_payment = (
                max(0, (now_utc - last_payment_dt).days) if last_payment_dt is not None else 999999
            )

            if real_in_msgs == 0:
                cls_val = "unresponsive"
            elif len(payment_dates) >= 1:
                if (days_since_payment <= 21 and days_since_customer <= 21) or (
                    days_since_customer <= 21
                    and len(recent_active_days_45) >= 2
                    and (len(payment_dates) >= 2 or len(substantive_in_days) >= 3)
                ):
                    cls_val = "active_weekly"
                elif days_since_payment <= 90 or days_since_substantive <= 90:
                    cls_val = "active_periodic"
                else:
                    cls_val = "inactive_buyer"
            else:
                if not is_non_buyer_name and not is_pure_vendor and (
                    len(inquiry_days) >= 2
                    or (len(inquiry_days) >= 1 and substantive_in_msgs >= 2)
                    or (substantive_in_msgs >= 3 and len(substantive_in_days) >= 2)
                    or (media_in_count >= 2 and len(real_in_days) >= 2)
                ):
                    cls_val = "potential_buyer"
                else:
                    cls_val = "other"

            if not getattr(biz, "wa_classification_manual", False):
                biz.wa_classification = cls_val
            else:
                cls_val = biz.wa_classification or cls_val

            ref_dt = last_cust_dt or last_dt
            days_inactive_val = max(0, (now_utc - ref_dt).days) if ref_dt is not None else 999999

            base_score = WA_CLASSIFICATION_PRIORITY_BASE.get(cls_val, 20000)
            unanswered_bonus = (2200 if days_inactive_val <= 30 else 800) if needs_reply else 0
            recency_bonus = int(3000.0 / (1.0 + (days_inactive_val / 45.0))) if ref_dt is not None else 0
            depth_bonus = (
                min(1200, len(payment_dates) * 200)
                + min(800, len(substantive_in_days) * 60)
                + min(500, int(math.log1p(substantive_in_msgs) * 110))
            )
            b2b_bonus = (
                (400 if biz.contact_suffix else 0)
                + (200 if (biz.name and not biz.name.startswith("مشتری واتساپ ")) else 0)
                + (200 if len(inquiry_days) >= 1 else 0)
            )

            biz.wa_first_msg_date = first_dt
            biz.wa_last_msg_date = last_dt
            biz.wa_last_customer_date = last_cust_dt
            biz.wa_last_out_msg_date = last_out_dt
            biz.wa_last_payment_date = last_payment_dt
            biz.wa_tier = WA_CLASSIFICATION_TO_TIER.get(cls_val, "weak_reply")
            biz.wa_last_sender = last_sender
            biz.wa_needs_reply = needs_reply
            biz.wa_priority_score = base_score + unanswered_bonus + recency_bonus + depth_bonus + b2b_bonus
            biz.wa_msg_count = len(parsed_msgs)
            biz.wa_last_preview = _format_wa_preview_lines(
                [(fm, mt, rtx) for (_, _, fm, mt, rtx, _) in parsed_msgs[-2:]]
            )
            if ref_dt is not None:
                biz.wa_days_inactive = days_inactive_val

            if biz.stage == "pool":
                is_pool_active = cls_val in ("active_weekly", "active_periodic") or (
                    cls_val == "potential_buyer" and days_since_substantive <= 45
                )
                if is_pool_active:
                    pool_active_ids.append(biz.id)
                else:
                    pool_inactive_ids.append(biz.id)

            classification_counts[cls_val] = classification_counts.get(cls_val, 0) + 1
            processed += 1

        _sync_pool_activity_folders(
            db,
            pool_active_ids,
            pool_inactive_ids,
            active_folder_id,
            inactive_folder_id,
        )
        db.commit()

    return {
        "processed_businesses": processed,
        "counts_by_classification": classification_counts,
    }


def _sanitize_wa_detected_name(raw_name: str | None) -> str | None:
    if not raw_name:
        return None
    cleaned = str(raw_name).strip()
    if not cleaned or is_meaningless_value(cleaned):
        return None
    if "∙" in cleaned or "*" in cleaned or "×" in cleaned:
        return None
    if cleaned.startswith("+98") or cleaned.startswith("0098"):
        return None
    if re.fullmatch(r"[\d\s+\-().۰-۹٠-٩]+", cleaned):
        return None
    if _normalize_persian_text(cleaned) in WA_NAME_BLACKLIST:
        return None
    return cleaned[:250]


def _parse_wa_datetime(raw_val) -> datetime | None:
    if raw_val is None or raw_val == "":
        return None
    if isinstance(raw_val, (int, float)):
        try:
            ts = float(raw_val)
            if ts > 1e12:
                ts /= 1000.0
            return datetime.fromtimestamp(ts, tz=timezone.utc)
        except Exception:
            return None
    s = str(raw_val).strip()
    if not s:
        return None
    try:
        iso_s = s.replace("Z", "+00:00")
        dt = datetime.fromisoformat(iso_s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=TEHRAN_TZ)
        return dt.astimezone(timezone.utc)
    except Exception:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d", "%Y/%m/%d %H:%M:%S", "%Y/%m/%d"):
        try:
            dt = datetime.strptime(s, fmt).replace(tzinfo=TEHRAN_TZ)
            return dt.astimezone(timezone.utc)
        except Exception:
            continue
    return None


def _normalize_wa_last_sender(raw_val: str | None) -> str | None:
    if not raw_val:
        return None
    s = _normalize_persian_text(str(raw_val)).lower()
    if s in ("مشتری", "customer", "client", "them", "incoming", "user"):
        return "مشتری"
    if s in ("ما", "me", "us", "agent", "self", "outgoing", "outbound"):
        return "ما"
    return str(raw_val).strip()[:32] or None


def _format_wa_preview(raw_preview) -> str:
    if not raw_preview:
        return ""
    if isinstance(raw_preview, str):
        return raw_preview.strip()[:4500]
    if isinstance(raw_preview, list):
        lines = []
        for item in raw_preview[:10]:
            if isinstance(item, str):
                if item.strip():
                    lines.append(item.strip())
            elif isinstance(item, dict):
                sender = item.get("sender") or item.get("from") or ""
                body = item.get("text") or item.get("body") or item.get("message") or ""
                dt = item.get("date") or item.get("timestamp") or ""
                prefix = f"[{dt}] " if dt else ""
                who = f"{sender}: " if sender else ""
                if body or sender:
                    lines.append(f"{prefix}{who}{body}".strip())
        return "\n".join(lines).strip()[:4500]
    return str(raw_preview).strip()[:4500]


def _parse_wa_tags(raw_tags) -> list[str]:
    if not raw_tags:
        return []
    if isinstance(raw_tags, str):
        items = [p.strip() for p in re.split(r"[,،;|]+", raw_tags) if p.strip()]
    elif isinstance(raw_tags, list):
        items = [str(p).strip() for p in raw_tags if p and str(p).strip()]
    else:
        return []
    seen = set()
    out = []
    for item in items:
        clean = item[:95]
        if clean and clean not in seen:
            seen.add(clean)
            out.append(clean)
    return out


def _parse_tiers_param(raw_tiers: str | list[str] | None) -> set[str]:
    valid = {"past_buyer", "warm_inquiry", "weak_reply", "no_reply"}
    if not raw_tiers:
        return set(valid)
    if isinstance(raw_tiers, list):
        raw_list = raw_tiers
    else:
        s = str(raw_tiers).strip()
        if s.startswith("["):
            try:
                parsed = json.loads(s)
                raw_list = parsed if isinstance(parsed, list) else [s]
            except Exception:
                raw_list = [s]
        else:
            raw_list = [p.strip() for p in s.split(",") if p.strip()]
    selected = {str(t).strip() for t in raw_list if str(t).strip() in valid}
    return selected or set(valid)


def _parse_folder_ids_param(raw_folder_ids: str | None) -> list[int]:
    if not raw_folder_ids:
        return []
    out: list[int] = []
    seen: set[int] = set()
    for part in str(raw_folder_ids).split(","):
        part = part.strip()
        if not part:
            continue
        try:
            fid = int(part)
            if fid > 0 and fid not in seen:
                seen.add(fid)
                out.append(fid)
        except ValueError:
            continue
    return out


def _reset_whatsapp_pool_data(db: Session) -> int:
    """حذف امن داده‌های قبلی بایگانی واتساپ بدون دست‌زدن به مشتریان فعال یا کش گوگل."""
    pool_ids = [
        row[0]
        for row in db.query(models.Business.id)
        .filter(
            models.Business.stage == "pool",
            models.Business.source == "whatsapp_dormant",
        )
        .all()
    ]
    if not pool_ids:
        return 0

    chunk_size = 2000
    for i in range(0, len(pool_ids), chunk_size):
        chunk = pool_ids[i : i + chunk_size]
        db.execute(delete(models.WhatsAppMessage).where(models.WhatsAppMessage.business_id.in_(chunk)))
        db.execute(delete(models.business_folders).where(models.business_folders.c.business_id.in_(chunk)))
        db.execute(delete(models.business_tags).where(models.business_tags.c.business_id.in_(chunk)))
        db.execute(delete(models.Contact).where(models.Contact.business_id.in_(chunk)))
        db.execute(delete(models.Interaction).where(models.Interaction.business_id.in_(chunk)))
        db.execute(delete(models.Attachment).where(models.Attachment.business_id.in_(chunk)))
        db.execute(delete(models.Business).where(models.Business.id.in_(chunk)))

    return len(pool_ids)


# ==================== FOLDERS & FULL WHATSAPP CHAT HISTORY ====================

@protected.get("/lead-sources", response_model=list[str])
def list_lead_sources(db: Session = Depends(get_db)):
    seen: set[str] = set()
    result: list[str] = []
    for preset in PRESET_LEAD_SOURCES:
        if preset not in seen:
            seen.add(preset)
            result.append(preset)
    db_rows = (
        db.query(models.Business.lead_source)
        .filter(models.Business.lead_source.isnot(None))
        .distinct()
        .all()
    )
    for (val,) in db_rows:
        cleaned = (val or "").strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
    return result


@protected.get("/folders", response_model=list[schemas.FolderOut])
def list_folders(
    stage: Literal["pool", "phonebook", "active", "all"] = Query("pool"),
    owner_id: int | None = Query(None),
    scope: str | None = Query(None),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    folders = (
        db.query(models.Folder)
        .order_by(models.Folder.is_system.desc(), models.Folder.id.asc())
        .all()
    )
    count_q = db.query(
        models.business_folders.c.folder_id,
        func.count(models.business_folders.c.business_id),
    ).join(
        models.Business,
        models.Business.id == models.business_folders.c.business_id,
    )
    if stage == "active":
        count_q = scope_business_query(
            count_q, current_user, owner_filter=owner_id, scope=scope, stage="active"
        )
    else:
        stage_cond = (
            models.Business.stage.in_(["pool", "phonebook"])
            if stage == "all"
            else models.Business.stage == stage
        )
        count_q = count_q.filter(
            stage_cond,
            or_(
                models.Business.owner_id.is_(None),
                models.Business.owner_id == current_user.id,
            ),
        )
    count_rows = count_q.group_by(models.business_folders.c.folder_id).all()
    count_map = {int(fid): int(cnt or 0) for fid, cnt in count_rows}
    return [
        {
            "id": f.id,
            "name": f.name,
            "color": f.color,
            "is_system": f.is_system,
            "business_count": count_map.get(f.id, 0),
        }
        for f in folders
    ]


@protected.post("/folders", response_model=schemas.FolderOut, status_code=201)
def create_folder(
    payload: schemas.FolderCreate,
    db: Session = Depends(get_db),
):
    clean_name = re.sub(r"\s+", " ", payload.name.strip())[:115]
    if not clean_name:
        raise HTTPException(status_code=400, detail="نام پوشه نمی‌تواند خالی باشد.")

    norm_target = _normalize_persian_text(clean_name)
    for existing in db.query(models.Folder).all():
        if _normalize_persian_text(existing.name) == norm_target:
            raise HTTPException(status_code=409, detail="پوشه‌ای با این نام قبلاً ساخته شده است.")

    folder = models.Folder(
        name=clean_name,
        color=payload.color,
        is_system=False,
    )
    db.add(folder)
    db.commit()
    db.refresh(folder)
    return {
        "id": folder.id,
        "name": folder.name,
        "color": folder.color,
        "is_system": folder.is_system,
        "business_count": 0,
    }


@protected.delete("/folders/{folder_id}")
def delete_folder(
    folder_id: int,
    db: Session = Depends(get_db),
):
    folder = db.query(models.Folder).filter(models.Folder.id == folder_id).first()
    if not folder:
        raise HTTPException(status_code=404, detail="پوشه پیدا نشد.")
    if folder.is_system:
        raise HTTPException(status_code=400, detail="پوشه‌های پیش‌فرض سیستم قابل حذف نیستند.")
    db.delete(folder)
    db.commit()
    return {"ok": True}


@protected.put("/businesses/{business_id}/folders", response_model=list[schemas.FolderOut])
def set_business_folders(
    business_id: int,
    payload: schemas.BusinessFoldersUpdate,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = (
        db.query(models.Business)
        .options(joinedload(models.Business.folders))
        .filter(models.Business.id == business_id)
        .first()
    )
    biz = assert_business_access(biz, current_user)

    unique_ids = list(dict.fromkeys(payload.folder_ids))
    folders = (
        db.query(models.Folder)
        .filter(models.Folder.id.in_(unique_ids))
        .all()
        if unique_ids
        else []
    )
    biz.folders = folders
    db.commit()
    return [
        {
            "id": f.id,
            "name": f.name,
            "color": f.color,
            "is_system": f.is_system,
            "business_count": 0,
        }
        for f in folders
    ]


@protected.post("/pool/bulk-folders")
def bulk_update_pool_folders(
    payload: schemas.PoolBulkFoldersRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    unique_biz_ids = list(dict.fromkeys(payload.business_ids))
    add_ids = list(dict.fromkeys(payload.add_folder_ids))
    remove_ids = list(dict.fromkeys(payload.remove_folder_ids))
    if not unique_biz_ids or (not add_ids and not remove_ids):
        return {"ok": True, "updated_count": 0}

    allowed_q = db.query(models.Business.id).filter(models.Business.id.in_(unique_biz_ids))
    if current_user.role != "admin":
        allowed_q = allowed_q.filter(
            or_(
                models.Business.owner_id == current_user.id,
                and_(models.Business.stage.in_(["pool", "phonebook"]), models.Business.owner_id.is_(None)),
            )
        )
    allowed_ids = [r[0] for r in allowed_q.all()]
    if not allowed_ids:
        return {"ok": True, "updated_count": 0}

    _assign_business_folders(
        db,
        allowed_ids,
        add_folder_ids=add_ids,
        remove_folder_ids=remove_ids,
    )

    db.commit()
    return {"ok": True, "updated_count": len(allowed_ids)}


@protected.get("/businesses/{business_id}/whatsapp-messages", response_model=schemas.WhatsAppMessagesPageOut)
def get_business_whatsapp_messages(
    business_id: int,
    limit: int = Query(300, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    search: str | None = Query(None, max_length=200),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)

    msg_q = db.query(models.WhatsAppMessage).filter(models.WhatsAppMessage.business_id == business_id)
    if search and search.strip():
        safe_q = escape_like(search.strip())
        msg_q = msg_q.filter(models.WhatsAppMessage.text.ilike(f"%{safe_q}%", escape="\\"))

    total = msg_q.with_entities(func.count(models.WhatsAppMessage.id)).scalar() or 0
    items = (
        msg_q.order_by(models.WhatsAppMessage.id.asc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return {
        "items": items,
        "total": total,
        "business_id": biz.id,
        "business_name": biz.name,
        "phone_normalized": biz.phone_normalized,
    }


@protected.delete("/pool/reset-whatsapp")
def reset_whatsapp_pool(
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    deleted_count = _reset_whatsapp_pool_data(db)
    db.commit()
    return {"ok": True, "deleted_businesses": deleted_count}


@protected.post("/pool/recompute-metrics")
def api_recompute_whatsapp_metrics(
    admin_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return recompute_whatsapp_metrics(db, pool_only=True)


@protected.post("/pool/sync-google-names")
def sync_google_names_to_vault(
    db: Session = Depends(get_db),
):
    google_lookup = _build_google_lookup(db)
    if not google_lookup:
        return {"updated_names": 0, "with_suffix": 0}

    targets = (
        db.query(models.Business)
        .options(selectinload(models.Business.contacts))
        .filter(models.Business.stage.in_(["pool", "phonebook"]))
        .all()
    )

    updated_names = 0
    with_suffix = 0

    for biz in targets:
        if not biz.phone_normalized:
            continue
        match = None
        for v in phone_lookup_variants(biz.phone_normalized):
            if v in google_lookup:
                match = google_lookup[v]
                break
        if not match:
            continue
        g_name, g_res = match
        if g_name:
            verbatim_name = g_name[:250]
            suffix = extract_contact_suffix(verbatim_name)
            if biz.name != verbatim_name or biz.contact_suffix != suffix:
                biz.name = verbatim_name
                biz.contact_suffix = suffix
                updated_names += 1
            if g_res and not biz.google_resource_name:
                biz.google_resource_name = g_res
                biz.google_sync_status = "linked_existing"
            for c in biz.contacts or []:
                if not c.full_name or c.full_name.startswith("مشتری واتساپ "):
                    c.full_name = verbatim_name
            if suffix:
                with_suffix += 1
        elif biz.contact_suffix:
            with_suffix += 1

    db.commit()
    return {"updated_names": updated_names, "with_suffix": with_suffix}


@protected.get("/pool", response_model=schemas.PoolListResponse)
def list_pool(
    tier: Literal["all", "past_buyer", "warm_inquiry", "weak_reply", "no_reply"] = Query("all"),
    classification: Literal[
        "all",
        "active_weekly",
        "active_periodic",
        "inactive_buyer",
        "potential_buyer",
        "unresponsive",
        "other",
    ] = Query("all"),
    inactivity: Literal["all", "1-3m", "3-6m", "6-12m", "1-2y", "2y+"] = Query("all"),
    tag: str | None = Query(None, max_length=100),
    folder_ids: str | None = Query(None, max_length=200),
    folder_match: Literal["all", "any"] = Query("all"),
    unassigned_only: bool = Query(False),
    unanswered_only: bool = Query(False),
    suffix: str | None = Query(None, max_length=20),
    lead_source: str | None = Query(None, max_length=100),
    sort_by: Literal["default", "first_date", "last_message", "last_reply", "last_outreach"] = Query("default"),
    sort_dir: Literal["asc", "desc"] = Query("asc"),
    search: str | None = Query(None, max_length=120),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    base_filter = and_(
        models.Business.stage == "pool",
        or_(
            models.Business.owner_id.is_(None),
            models.Business.owner_id == current_user.id,
        ),
    )

    stat_rows = (
        db.query(
            models.Business.wa_classification,
            models.Business.wa_tier,
            models.Business.wa_needs_reply,
            func.count(models.Business.id),
        )
        .filter(base_filter)
        .group_by(
            models.Business.wa_classification,
            models.Business.wa_tier,
            models.Business.wa_needs_reply,
        )
        .all()
    )
    total_pool = 0
    past_buyers = 0
    warm_inquiries = 0
    unanswered = 0
    counts_by_classification = {
        "active_weekly": 0,
        "active_periodic": 0,
        "inactive_buyer": 0,
        "potential_buyer": 0,
        "unresponsive": 0,
        "other": 0,
    }
    for cls_val, tier_val, needs_reply_val, cnt_val in stat_rows:
        c = int(cnt_val or 0)
        total_pool += c
        if cls_val in counts_by_classification:
            counts_by_classification[cls_val] += c
        if tier_val == "past_buyer":
            past_buyers += c
        elif tier_val == "warm_inquiry":
            warm_inquiries += c
        if needs_reply_val:
            unanswered += c

    available_suffixes = [
        r[0]
        for r in db.query(models.Business.contact_suffix)
        .filter(base_filter, models.Business.contact_suffix.isnot(None))
        .group_by(models.Business.contact_suffix)
        .order_by(models.Business.contact_suffix.asc())
        .all()
        if r[0]
    ]

    unassigned_count = (
        db.query(func.count(models.Business.id))
        .filter(base_filter, ~models.Business.folders.any())
        .scalar()
        or 0
    )

    query = db.query(models.Business).filter(base_filter)

    if tier != "all":
        query = query.filter(models.Business.wa_tier == tier)

    if classification != "all":
        query = query.filter(models.Business.wa_classification == classification)

    if suffix and suffix.strip() and suffix.strip().lower() != "all":
        s_clean = suffix.strip()
        if s_clean == "has_suffix":
            query = query.filter(models.Business.contact_suffix.isnot(None))
        else:
            query = query.filter(func.upper(models.Business.contact_suffix) == s_clean.upper())

    if lead_source and lead_source.strip() and lead_source.strip() != "all":
        query = query.filter(models.Business.lead_source == lead_source.strip())

    if inactivity != "all":
        d = models.Business.wa_days_inactive
        if inactivity == "1-3m":
            query = query.filter(d.isnot(None), d >= 30, d < 90)
        elif inactivity == "3-6m":
            query = query.filter(d.isnot(None), d >= 90, d < 180)
        elif inactivity == "6-12m":
            query = query.filter(d.isnot(None), d >= 180, d < 365)
        elif inactivity == "1-2y":
            query = query.filter(d.isnot(None), d >= 365, d < 730)
        elif inactivity == "2y+":
            query = query.filter(d.isnot(None), d >= 730)

    if tag and tag.strip():
        safe_tag = escape_like(tag.strip())
        query = query.filter(
            models.Business.tags.any(models.Tag.name.ilike(f"%{safe_tag}%", escape="\\"))
        )

    parsed_folder_ids = _parse_folder_ids_param(folder_ids)
    if unassigned_only:
        query = query.filter(~models.Business.folders.any())
    elif parsed_folder_ids:
        if folder_match == "all" and len(parsed_folder_ids) > 1:
            folder_subq = (
                db.query(models.business_folders.c.business_id)
                .filter(models.business_folders.c.folder_id.in_(parsed_folder_ids))
                .group_by(models.business_folders.c.business_id)
                .having(func.count(func.distinct(models.business_folders.c.folder_id)) == len(parsed_folder_ids))
            )
            query = query.filter(models.Business.id.in_(folder_subq))
        else:
            query = query.filter(
                models.Business.folders.any(models.Folder.id.in_(parsed_folder_ids))
            )

    if unanswered_only:
        query = query.filter(models.Business.wa_needs_reply.is_(True))

    query = _apply_search_filter(query, search)

    total_filtered = query.order_by(None).with_entities(func.count(models.Business.id)).scalar() or 0

    sort_col_map = {
        "first_date": models.Business.wa_first_msg_date,
        "last_message": models.Business.wa_last_msg_date,
        "last_reply": models.Business.wa_last_customer_date,
        "last_outreach": models.Business.wa_last_out_msg_date,
    }
    if sort_by in sort_col_map:
        col = sort_col_map[sort_by]
        primary_order = col.asc().nullslast() if sort_dir == "asc" else col.desc().nullslast()
        order_clauses = [primary_order, models.Business.id.desc()]
    else:
        cls_rank = case(
            (models.Business.wa_classification == "active_weekly", 0),
            (models.Business.wa_classification == "active_periodic", 1),
            (models.Business.wa_classification == "inactive_buyer", 2),
            (models.Business.wa_classification == "potential_buyer", 3),
            (models.Business.wa_classification == "other", 4),
            (models.Business.wa_classification == "unresponsive", 5),
            else_=6,
        )
        order_clauses = [
            cls_rank.asc(),
            models.Business.wa_priority_score.desc(),
            models.Business.wa_days_inactive.asc().nullslast(),
            models.Business.id.desc(),
        ]

    page_ids = [
        r[0]
        for r in query.with_entities(models.Business.id)
        .order_by(*order_clauses)
        .offset(offset)
        .limit(limit)
        .all()
    ]
    if page_ids:
        loaded_items = (
            db.query(models.Business)
            .options(
                selectinload(models.Business.tags),
                selectinload(models.Business.folders),
            )
            .filter(models.Business.id.in_(page_ids))
            .all()
        )
        biz_by_id = {b.id: b for b in loaded_items}
        items = [biz_by_id[bid] for bid in page_ids if bid in biz_by_id]
    else:
        items = []

    msg_count_map: dict[int, int] = {}
    preview_map: dict[int, str] = {}
    uncached_ids: list[int] = []
    for b in items:
        if b.wa_last_preview is not None:
            msg_count_map[b.id] = int(b.wa_msg_count or 0)
            if b.wa_last_preview:
                preview_map[b.id] = b.wa_last_preview
        else:
            uncached_ids.append(b.id)

    if uncached_ids:
        for bid, cnt in (
            db.query(models.WhatsAppMessage.business_id, func.count(models.WhatsAppMessage.id))
            .filter(models.WhatsAppMessage.business_id.in_(uncached_ids))
            .group_by(models.WhatsAppMessage.business_id)
            .all()
        ):
            msg_count_map[bid] = int(cnt or 0)

        ranked_msgs = (
            db.query(
                models.WhatsAppMessage.business_id.label("business_id"),
                models.WhatsAppMessage.from_me.label("from_me"),
                models.WhatsAppMessage.msg_type.label("msg_type"),
                models.WhatsAppMessage.text.label("text"),
                func.row_number()
                .over(
                    partition_by=models.WhatsAppMessage.business_id,
                    order_by=models.WhatsAppMessage.id.desc(),
                )
                .label("rn"),
            )
            .filter(models.WhatsAppMessage.business_id.in_(uncached_ids))
            .subquery()
        )
        recent_rows = (
            db.query(
                ranked_msgs.c.business_id,
                ranked_msgs.c.from_me,
                ranked_msgs.c.msg_type,
                ranked_msgs.c.text,
            )
            .filter(ranked_msgs.c.rn <= 2)
            .order_by(ranked_msgs.c.business_id.asc(), ranked_msgs.c.rn.desc())
            .all()
        )
        grouped_msgs: dict[int, list[tuple[bool, str | None, str | None]]] = {}
        for bid, from_me, mtype, mtext in recent_rows:
            grouped_msgs.setdefault(bid, []).append((bool(from_me), mtype, mtext))
        for bid, msg_tuples in grouped_msgs.items():
            formatted = _format_wa_preview_lines(msg_tuples)
            if formatted:
                preview_map[bid] = formatted

        missing_preview_ids = [bid for bid in uncached_ids if bid not in preview_map]
        if missing_preview_ids:
            inter_rows = (
                db.query(models.Interaction.business_id, models.Interaction.summary)
                .filter(models.Interaction.business_id.in_(missing_preview_ids))
                .order_by(
                    case((models.Interaction.summary.like("آرشیو واتساپ%"), 0), else_=1).asc(),
                    models.Interaction.created_at.desc(),
                    models.Interaction.id.desc(),
                )
                .all()
            )
            for bid, summ in inter_rows:
                if bid not in preview_map and summ:
                    cleaned_summ = re.sub(r"^آرشیو واتساپ\s*\n?", "", summ).strip()
                    preview_map[bid] = cleaned_summ or summ.strip()

    for b in items:
        b.message_count = msg_count_map.get(b.id, int(b.wa_msg_count or 0))
        b.last_messages_preview = preview_map.get(b.id)

    return {
        "items": items,
        "total_filtered": total_filtered,
        "total_pool": total_pool,
        "past_buyers": past_buyers,
        "warm_inquiries": warm_inquiries,
        "unanswered": unanswered,
        "unassigned_count": unassigned_count,
        "counts_by_classification": counts_by_classification,
        "available_suffixes": available_suffixes,
    }


@protected.post("/pool/claim")
def claim_pool_leads(
    payload: schemas.PoolClaimRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    unique_ids = list(dict.fromkeys(payload.business_ids))
    if not unique_ids:
        return {"claimed_count": 0, "already_claimed_count": 0, "claimed_ids": []}

    locked_rows = (
        db.query(models.Business)
        .filter(
            models.Business.id.in_(unique_ids),
            models.Business.stage == "pool",
            or_(
                models.Business.owner_id.is_(None),
                models.Business.owner_id == current_user.id,
            ),
        )
        .with_for_update()
        .all()
    )

    now_utc = datetime.now(timezone.utc)
    now_teh = now_utc.astimezone(TEHRAN_TZ)
    followup_dt = (
        now_teh.replace(hour=10, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        if now_teh.hour < 10
        else now_utc
    )

    claimed_ids: list[int] = []
    for biz in locked_rows:
        biz.owner_id = current_user.id
        biz.stage = "active"
        if payload.set_customer_grade or payload.customer_grade is not None:
            biz.customer_grade = payload.customer_grade
        if payload.set_customer_role or payload.customer_role is not None:
            biz.customer_role = payload.customer_role
        if payload.set_preferred_channel or payload.preferred_channel is not None:
            biz.preferred_channel = payload.preferred_channel
        claimed_ids.append(biz.id)
        if payload.schedule_for_today:
            db.add(
                models.Interaction(
                    business_id=biz.id,
                    status="followup",
                    summary="برداشته‌شده از بایگانی واتساپ برای پیگیری امروز",
                    next_followup_at=followup_dt,
                    created_by_id=current_user.id,
                    created_by_name=current_user.full_name or current_user.username,
                )
            )

    if claimed_ids and not payload.schedule_for_today:
        db.query(models.Interaction).filter(
            models.Interaction.business_id.in_(claimed_ids),
            models.Interaction.next_followup_at.isnot(None),
        ).update({"next_followup_at": None}, synchronize_session=False)

    if claimed_ids and payload.folder_ids:
        _assign_business_folders(db, claimed_ids, add_folder_ids=payload.folder_ids)

    db.commit()
    claimed_count = len(claimed_ids)
    already_claimed_count = max(0, len(unique_ids) - claimed_count)
    return {
        "claimed_count": claimed_count,
        "already_claimed_count": already_claimed_count,
        "claimed_ids": claimed_ids,
    }


@protected.post("/pool/{business_id}/archive")
def archive_pool_lead(
    business_id: int,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)
    if biz.stage not in ("pool", "archived"):
        raise HTTPException(status_code=400, detail="این مشتری در بایگانی قرار ندارد.")

    biz.stage = "archived"
    if biz.owner_id is None:
        biz.owner_id = current_user.id
    db.query(models.Interaction).filter(
        models.Interaction.business_id == biz.id,
        models.Interaction.next_followup_at.isnot(None),
    ).update({"next_followup_at": None}, synchronize_session=False)
    db.commit()
    return {"ok": True, "id": biz.id, "stage": biz.stage}


@protected.post("/businesses/{business_id}/move-to-pool")
def move_business_to_pool(
    business_id: int,
    payload: schemas.MoveToPoolRequest | None = Body(default=None),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    biz = db.query(models.Business).filter(models.Business.id == business_id).first()
    biz = assert_business_access(biz, current_user)

    shared = True if payload is None else bool(payload.shared)
    biz.stage = "pool"
    biz.owner_id = None if shared else current_user.id
    db.query(models.Interaction).filter(
        models.Interaction.business_id == biz.id,
        models.Interaction.next_followup_at.isnot(None),
    ).update({"next_followup_at": None}, synchronize_session=False)
    db.commit()
    return {"ok": True, "id": biz.id, "stage": biz.stage, "owner_id": biz.owner_id}


WA_FOLDER_ALIASES = {
    "استخر و جکوزی": "استخری",
    "تجهیزات استخر": "استخری",
    "موتورخانه": "موتورخانه و گرمایش",
    "موتور برق": "موتور برق و ژنراتور",
    "ژنراتور": "موتور برق و ژنراتور",
    "پمپ آب خانگی": "پمپ آب خانگی و تحت فشار",
    "پمپ خانگی": "پمپ آب خانگی و تحت فشار",
    "غیرفعال": "غیر فعال",
}

WA_VALID_MSG_TYPES = {
    "text", "image", "audio", "video", "document", "location", "contact", "sticker", "other"
}


def _normalize_wa_msg_type(raw_type: str | None) -> str:
    t = (raw_type or "text").strip().lower()
    if t in WA_VALID_MSG_TYPES:
        return t
    if t in ("ptt", "voice"):
        return "audio"
    if t in ("chat", "extendedtext", "extended_text"):
        return "text"
    if t in ("vcard", "multi_vcard"):
        return "contact"
    return "other"


@protected.post("/pool/import-whatsapp")
async def import_whatsapp_pool(
    file: UploadFile = File(...),
    replace_existing_whatsapp: bool = Form(True),
    tiers: str = Form('["past_buyer", "warm_inquiry", "weak_reply", "no_reply"]'),
    auto_assign_folders: bool = Form(True),
    shared_pool: bool = Form(True),
    min_days_inactive: int = Form(0),
    max_total_msgs: int = Form(0),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="فایل خالی است.")
    if len(raw_bytes) > MAX_WHATSAPP_JSON_BYTES:
        raise HTTPException(status_code=413, detail="حجم فایل آرشیو نباید بیشتر از ۵۰ مگابایت باشد.")

    is_gzip = raw_bytes[:2] == b"\x1f\x8b" or (file.filename or "").lower().endswith(".gz")
    if is_gzip:
        try:
            raw_bytes = gzip.decompress(raw_bytes)
        except Exception:
            raise HTTPException(status_code=400, detail="امکان باز کردن فایل فشرده (.gz) وجود ندارد.")

    try:
        decoded = raw_bytes.decode("utf-8-sig")
        payload_json = json.loads(decoded)
    except Exception:
        raise HTTPException(status_code=400, detail="فایل ارسال‌شده یک JSON معتبر نیست.")

    if isinstance(payload_json, list):
        records = payload_json
    elif isinstance(payload_json, dict):
        records = None
        for key in ("leads", "contacts", "items", "data", "chats", "records", "archive"):
            if isinstance(payload_json.get(key), list):
                records = payload_json[key]
                break
        if records is None:
            raise HTTPException(status_code=400, detail="ساختار فایل JSON معتبر نیست (آرایه چت‌ها پیدا نشد).")
    else:
        raise HTTPException(status_code=400, detail="ساختار فایل JSON باید آرایه یا آبجکت حاوی لیست چت‌ها باشد.")

    deleted_previous = 0
    if replace_existing_whatsapp:
        deleted_previous = _reset_whatsapp_pool_data(db)
        db.flush()

    allowed_tiers = _parse_tiers_param(tiers)
    min_inactive_val = max(0, int(min_days_inactive or 0))
    max_msgs_val = int(max_total_msgs or 0)

    # ۱) بارگذاری کش مخاطبین گوگل دفتر با حفظ نام دقیق (بدون حذف پسوند یا تغییر حروف انگلیسی)
    google_lookup = _build_google_lookup(db)

    # ۲) پیش‌بارگذاری شماره‌های موجود در CRM و پوشه‌ها و تگ‌ها
    phone_to_biz_id: dict[str, int] = {}
    for bid, b_phone in db.query(models.Business.id, models.Business.phone_normalized).filter(
        models.Business.phone_normalized.isnot(None)
    ).all():
        for variant in phone_lookup_variants(b_phone):
            phone_to_biz_id.setdefault(variant, bid)

    existing_contact_mobiles: set[str] = set()
    for c_bid, c_mobile in db.query(models.Contact.business_id, models.Contact.mobile_normalized).filter(
        models.Contact.mobile_normalized.isnot(None)
    ).all():
        for variant in phone_lookup_variants(c_mobile):
            existing_contact_mobiles.add(variant)
            phone_to_biz_id.setdefault(variant, c_bid)

    existing_msg_biz_ids: set[int] = {
        row[0]
        for row in db.query(models.WhatsAppMessage.business_id).distinct().all()
    }

    folder_by_norm: dict[str, int] = {}
    for f_row in db.query(models.Folder).all():
        folder_by_norm[_normalize_persian_text(f_row.name)] = f_row.id

    tag_map: dict[str, models.Tag] = {t.name: t for t in db.query(models.Tag).all()}
    existing_biz_cache: dict[int, models.Business] = {}
    now_utc = datetime.now(timezone.utc)

    def get_or_create_folder_id(raw_fname: str) -> int | None:
        cleaned = re.sub(r"\s+", " ", str(raw_fname or "").strip())[:115]
        if not cleaned:
            return None
        aliased = WA_FOLDER_ALIASES.get(cleaned, cleaned)
        norm_key = _normalize_persian_text(aliased)
        if norm_key in folder_by_norm:
            return folder_by_norm[norm_key]
        new_folder = models.Folder(name=aliased, color="blue", is_system=False)
        db.add(new_folder)
        db.flush()
        folder_by_norm[norm_key] = new_folder.id
        return new_folder.id

    def get_or_create_tag(t_name: str) -> models.Tag:
        existing_tag = tag_map.get(t_name)
        if existing_tag:
            return existing_tag
        new_tag = models.Tag(
            name=t_name[:95],
            category="product",
            color=WA_TAG_DEFAULT_COLORS.get(t_name, "#3b82f6"),
        )
        db.add(new_tag)
        db.flush()
        tag_map[t_name] = new_tag
        return new_tag

    created_businesses = 0
    enriched_existing = 0
    imported_messages = 0
    named_from_google = 0
    affected_biz_ids: list[int] = []

    msg_batch: list[dict] = []
    folder_link_pairs: list[dict] = []
    seen_folder_pairs: set[tuple[int, int]] = set()
    MSG_CHUNK_SIZE = 5000

    def flush_msg_batch():
        nonlocal msg_batch
        if msg_batch:
            db.execute(insert(models.WhatsAppMessage), msg_batch)
            msg_batch = []

    for item in records:
        if not isinstance(item, dict):
            continue

        raw_phone = (
            item.get("phone")
            or item.get("phone_normalized")
            or item.get("mobile")
            or item.get("number")
            or item.get("wa_id")
            or ""
        )
        norm_phone = normalize_iran_phone(str(raw_phone))
        if not norm_phone:
            extracted = extract_iran_phones(str(raw_phone))
            norm_phone = extracted[0] if extracted else None
        if not norm_phone or not norm_phone.startswith("09") or len(norm_phone) != 11:
            continue

        tier_val = (item.get("wa_tier") or item.get("tier") or "").strip() or "no_reply"
        if tier_val not in allowed_tiers:
            continue

        raw_messages = item.get("messages")
        msg_list = raw_messages if isinstance(raw_messages, list) else []

        total_msgs_raw = item.get("total_msgs")
        if total_msgs_raw is None:
            total_msgs_raw = item.get("total_messages")
        if total_msgs_raw is None:
            total_msgs_raw = item.get("msg_count")
        if total_msgs_raw is None and msg_list:
            total_msgs_raw = len(msg_list)
        if max_msgs_val > 0 and total_msgs_raw is not None:
            try:
                if int(total_msgs_raw) > max_msgs_val:
                    continue
            except (TypeError, ValueError):
                pass

        last_cust_dt = _parse_wa_datetime(
            item.get("wa_last_customer_date")
            or item.get("last_customer_date")
            or item.get("last_msg_date")
            or item.get("last_message_date")
            or item.get("last_date")
        )
        days_inactive_raw = item.get("wa_days_inactive")
        if days_inactive_raw is None:
            days_inactive_raw = item.get("days_inactive")
        days_inactive: int | None = None
        if days_inactive_raw is not None:
            try:
                days_inactive = max(0, int(days_inactive_raw))
            except (TypeError, ValueError):
                days_inactive = None
        if days_inactive is None and last_cust_dt is not None:
            days_inactive = max(0, int((now_utc - last_cust_dt).days))

        if min_inactive_val > 0 and days_inactive is not None and days_inactive < min_inactive_val:
            continue

        last_sender = _normalize_wa_last_sender(
            item.get("wa_last_sender") or item.get("last_sender")
        )
        raw_tag_list = _parse_wa_tags(
            item.get("tags") or item.get("product_tags") or item.get("categories")
        )
        raw_folder_list = (
            _parse_wa_tags(item.get("suggested_folders") or item.get("folders"))
            if auto_assign_folders
            else []
        )

        # اولویت نام‌گذاری: ۱) گوگل کانتکتس ۲) نام تمیزشده JSON ۳) مشتری واتساپ + ۴ رقم آخر
        google_match = None
        for v in phone_lookup_variants(norm_phone):
            if v in google_lookup:
                google_match = google_lookup[v]
                break

        g_display_name = google_match[0] if google_match else None
        g_resource_name = google_match[1] if google_match else None
        sanitized_name = _sanitize_wa_detected_name(
            item.get("detected_name") or item.get("name") or item.get("push_name") or item.get("contact_name")
        )

        if g_display_name:
            resolved_name = g_display_name[:250]
            named_from_google += 1
        elif sanitized_name:
            resolved_name = sanitized_name
        else:
            resolved_name = f"مشتری واتساپ {norm_phone[-4:]}"
        resolved_suffix = extract_contact_suffix(resolved_name)

        existing_biz_id = None
        for v in phone_lookup_variants(norm_phone):
            if v in phone_to_biz_id:
                existing_biz_id = phone_to_biz_id[v]
                break

        target_biz_id: int | None = None
        should_insert_messages = False

        if existing_biz_id is not None:
            biz = existing_biz_cache.get(existing_biz_id)
            if biz is None:
                biz = (
                    db.query(models.Business)
                    .options(selectinload(models.Business.tags))
                    .filter(models.Business.id == existing_biz_id)
                    .first()
                )
                if biz:
                    existing_biz_cache[existing_biz_id] = biz
            if biz is not None:
                target_biz_id = biz.id
                biz.wa_tier = tier_val or biz.wa_tier
                if last_cust_dt is not None:
                    biz.wa_last_customer_date = last_cust_dt
                if days_inactive is not None:
                    biz.wa_days_inactive = days_inactive
                if last_sender is not None:
                    biz.wa_last_sender = last_sender
                if (not biz.name or biz.name.startswith("مشتری واتساپ ")) and (g_display_name or sanitized_name):
                    biz.name = resolved_name
                    biz.contact_suffix = resolved_suffix
                elif g_display_name and biz.stage in ("pool", "phonebook"):
                    biz.name = resolved_name
                    biz.contact_suffix = resolved_suffix
                elif not biz.contact_suffix and biz.name:
                    biz.contact_suffix = extract_contact_suffix(biz.name)
                if g_resource_name and not biz.google_resource_name:
                    biz.google_resource_name = g_resource_name
                    biz.google_sync_status = "linked_existing"

                existing_tag_ids = {t.id for t in (biz.tags or [])}
                for t_name in raw_tag_list:
                    tag_obj = get_or_create_tag(t_name)
                    if tag_obj.id not in existing_tag_ids:
                        biz.tags.append(tag_obj)
                        existing_tag_ids.add(tag_obj.id)

                if biz.id not in existing_msg_biz_ids:
                    should_insert_messages = True
                    existing_msg_biz_ids.add(biz.id)

                affected_biz_ids.append(biz.id)
                enriched_existing += 1
        else:
            new_biz = models.Business(
                name=resolved_name,
                contact_suffix=resolved_suffix,
                phone_normalized=norm_phone,
                source="whatsapp_dormant",
                stage="pool",
                wa_tier=tier_val,
                wa_last_customer_date=last_cust_dt,
                wa_days_inactive=days_inactive,
                wa_last_sender=last_sender,
                google_resource_name=g_resource_name,
                google_created_by_crm=False,
                google_sync_status="linked_existing" if g_resource_name else "none",
                owner_id=None if shared_pool else current_user.id,
                created_by_id=current_user.id,
                created_by_name=current_user.full_name or current_user.username,
            )
            if raw_tag_list:
                new_biz.tags = [get_or_create_tag(t_name) for t_name in raw_tag_list]

            db.add(new_biz)
            db.flush()

            target_biz_id = new_biz.id
            affected_biz_ids.append(new_biz.id)
            existing_biz_cache[new_biz.id] = new_biz
            for v in phone_lookup_variants(norm_phone):
                phone_to_biz_id.setdefault(v, new_biz.id)

            if not any(v in existing_contact_mobiles for v in phone_lookup_variants(norm_phone)):
                db.add(
                    models.Contact(
                        business_id=new_biz.id,
                        full_name=resolved_name,
                        mobile_normalized=norm_phone,
                    )
                )
                for v in phone_lookup_variants(norm_phone):
                    existing_contact_mobiles.add(v)

            should_insert_messages = True
            existing_msg_biz_ids.add(new_biz.id)
            created_businesses += 1

        if target_biz_id is not None and raw_folder_list:
            for fname in raw_folder_list:
                fid = get_or_create_folder_id(fname)
                if fid is not None:
                    pair = (target_biz_id, fid)
                    if pair not in seen_folder_pairs:
                        seen_folder_pairs.add(pair)
                        folder_link_pairs.append({"business_id": target_biz_id, "folder_id": fid})

        if target_biz_id is not None and should_insert_messages and msg_list:
            for m in msg_list:
                if not isinstance(m, dict):
                    continue
                ts_val = str(m.get("ts") or m.get("timestamp") or m.get("date") or "").strip()[:64] or None
                if "from_me" in m:
                    from_me_val = bool(m.get("from_me"))
                else:
                    sender_s = str(m.get("sender") or m.get("from") or "").strip().lower()
                    from_me_val = sender_s in ("ما", "me", "us", "agent", "self")
                mtype_val = _normalize_wa_msg_type(m.get("msg_type") or m.get("type"))
                text_raw = m.get("text")
                if text_raw is None:
                    text_raw = m.get("body") or m.get("message") or m.get("caption")
                text_val = str(text_raw) if text_raw is not None else None

                msg_batch.append({
                    "business_id": target_biz_id,
                    "ts": ts_val,
                    "from_me": from_me_val,
                    "msg_type": mtype_val,
                    "text": text_val,
                })
                imported_messages += 1
                if len(msg_batch) >= MSG_CHUNK_SIZE:
                    flush_msg_batch()

    flush_msg_batch()

    if folder_link_pairs:
        for i in range(0, len(folder_link_pairs), 5000):
            stmt = pg_insert(models.business_folders).values(folder_link_pairs[i : i + 5000]).on_conflict_do_nothing()
            db.execute(stmt)

    db.commit()
    if affected_biz_ids:
        recompute_whatsapp_metrics(db, business_ids=affected_biz_ids)
    return {
        "deleted_previous": deleted_previous,
        "created_businesses": created_businesses,
        "enriched_existing": enriched_existing,
        "imported_messages": imported_messages,
        "named_from_google": named_from_google,
    }


# ==================== DEDICATED PHONEBOOK VAULT (مخاطبین گوشی) ====================

@protected.post("/phonebook/import-google")
def import_google_to_phonebook(
    payload: schemas.PhonebookImportGoogleRequest | None = Body(default=None),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    if payload and payload.refresh_google:
        integration = google_sync.get_or_create_integration(db)
        if google_sync.is_google_sync_active(integration):
            google_sync.sync_google_contacts_cache(db)

    cached_rows = db.query(models.GoogleContactCache).order_by(models.GoogleContactCache.id.asc()).all()
    total_google_contacts = len(cached_rows)

    phone_to_biz: dict[str, tuple[int, str]] = {}
    for bid, b_phone, b_stage in db.query(
        models.Business.id,
        models.Business.phone_normalized,
        models.Business.stage,
    ).filter(models.Business.phone_normalized.isnot(None)).all():
        for variant in phone_lookup_variants(b_phone):
            phone_to_biz.setdefault(variant, (bid, b_stage))

    existing_contact_mobiles: set[str] = set()
    for c_bid, c_mobile, b_stage in (
        db.query(models.Contact.business_id, models.Contact.mobile_normalized, models.Business.stage)
        .join(models.Business, models.Business.id == models.Contact.business_id)
        .filter(models.Contact.mobile_normalized.isnot(None))
        .all()
    ):
        for variant in phone_lookup_variants(c_mobile):
            existing_contact_mobiles.add(variant)
            phone_to_biz.setdefault(variant, (c_bid, b_stage))

    imported_new = 0
    already_in_crm = 0
    with_suffix = 0

    for g in cached_rows:
        candidates = []
        if g.normalized_phone:
            candidates.extend(extract_iran_phones(g.normalized_phone))
        if not candidates and g.raw_phone:
            candidates.extend(extract_iran_phones(g.raw_phone))
        if not candidates:
            norm_single = normalize_iran_phone(g.normalized_phone or g.raw_phone)
            if norm_single:
                candidates.append(norm_single)
        if not candidates:
            continue

        primary_phone = candidates[0]
        extra_phones = [p for p in candidates[1:] if p != primary_phone]

        matched_existing = None
        for p in candidates:
            for v in phone_lookup_variants(p):
                if v in phone_to_biz:
                    matched_existing = phone_to_biz[v]
                    break
            if matched_existing:
                break

        verbatim_name = (g.display_name or "").strip()[:250] or primary_phone
        suffix = extract_contact_suffix(verbatim_name)

        if matched_existing is not None:
            already_in_crm += 1
            ex_id, ex_stage = matched_existing
            if ex_stage == "phonebook" and g.display_name and g.display_name.strip():
                ex_biz = db.query(models.Business).filter(models.Business.id == ex_id).first()
                if ex_biz:
                    ex_biz.name = verbatim_name
                    ex_biz.contact_suffix = suffix
            continue

        extra_data = {}
        if g.organization and g.organization.strip():
            extra_data["سازمان گوگل"] = g.organization.strip()[:200]
        if extra_phones:
            extra_data["شماره‌های تماس دیگر"] = " ، ".join(extra_phones)

        new_biz = models.Business(
            name=verbatim_name,
            contact_suffix=suffix,
            phone_normalized=primary_phone,
            source="google_phonebook",
            stage="phonebook",
            extra_data=extra_data,
            google_resource_name=g.resource_name,
            google_created_by_crm=False,
            google_sync_status="linked_existing",
            owner_id=None,
            created_by_id=current_user.id,
            created_by_name=current_user.full_name or current_user.username,
        )
        db.add(new_biz)
        db.flush()

        for p in candidates:
            for v in phone_lookup_variants(p):
                phone_to_biz.setdefault(v, (new_biz.id, "phonebook"))

        if not any(v in existing_contact_mobiles for v in phone_lookup_variants(primary_phone)):
            db.add(
                models.Contact(
                    business_id=new_biz.id,
                    full_name=verbatim_name,
                    mobile_normalized=primary_phone,
                    google_resource_name=g.resource_name,
                    google_sync_status="linked_existing",
                )
            )
            for v in phone_lookup_variants(primary_phone):
                existing_contact_mobiles.add(v)

        imported_new += 1
        if suffix:
            with_suffix += 1

    db.commit()
    return {
        "imported_new": imported_new,
        "already_in_crm": already_in_crm,
        "total_google_contacts": total_google_contacts,
        "with_suffix": with_suffix,
    }


@protected.get("/phonebook", response_model=schemas.PhonebookListResponse)
def list_phonebook(
    search: str | None = Query(None, max_length=120),
    suffix: str | None = Query(None, max_length=20),
    folder_ids: str | None = Query(None, max_length=200),
    folder_match: Literal["all", "any"] = Query("all"),
    lead_source: str | None = Query(None, max_length=100),
    tag: str | None = Query(None, max_length=100),
    untagged_only: bool = Query(False),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    base_filter = and_(
        models.Business.stage == "phonebook",
        or_(
            models.Business.owner_id.is_(None),
            models.Business.owner_id == current_user.id,
        ),
    )

    total_phonebook = (
        db.query(func.count(models.Business.id))
        .filter(base_filter)
        .scalar()
        or 0
    )
    untagged_count = (
        db.query(func.count(models.Business.id))
        .filter(base_filter, ~models.Business.tags.any(), ~models.Business.folders.any())
        .scalar()
        or 0
    )
    available_suffixes = [
        r[0]
        for r in db.query(models.Business.contact_suffix)
        .filter(base_filter, models.Business.contact_suffix.isnot(None))
        .distinct()
        .order_by(models.Business.contact_suffix.asc())
        .all()
        if r[0]
    ]

    query = (
        db.query(models.Business)
        .options(
            selectinload(models.Business.tags),
            selectinload(models.Business.folders),
            selectinload(models.Business.contacts),
        )
        .filter(base_filter)
    )

    if untagged_only:
        query = query.filter(~models.Business.tags.any(), ~models.Business.folders.any())

    if suffix and suffix.strip() and suffix.strip().lower() != "all":
        s_clean = suffix.strip()
        if s_clean == "has_suffix":
            query = query.filter(models.Business.contact_suffix.isnot(None))
        else:
            query = query.filter(func.upper(models.Business.contact_suffix) == s_clean.upper())

    if lead_source and lead_source.strip() and lead_source.strip() != "all":
        query = query.filter(models.Business.lead_source == lead_source.strip())

    if tag and tag.strip():
        safe_tag = escape_like(tag.strip())
        query = query.filter(
            models.Business.tags.any(models.Tag.name.ilike(f"%{safe_tag}%", escape="\\"))
        )

    parsed_folder_ids = _parse_folder_ids_param(folder_ids)
    if parsed_folder_ids:
        if folder_match == "all" and len(parsed_folder_ids) > 1:
            folder_subq = (
                db.query(models.business_folders.c.business_id)
                .filter(models.business_folders.c.folder_id.in_(parsed_folder_ids))
                .group_by(models.business_folders.c.business_id)
                .having(func.count(func.distinct(models.business_folders.c.folder_id)) == len(parsed_folder_ids))
            )
            query = query.filter(models.Business.id.in_(folder_subq))
        else:
            query = query.filter(
                models.Business.folders.any(models.Folder.id.in_(parsed_folder_ids))
            )

    query = _apply_search_filter(query, search)

    total_filtered = query.order_by(None).with_entities(func.count(models.Business.id)).scalar() or 0
    items = (
        query.order_by(models.Business.contact_suffix.asc().nullslast(), models.Business.name.asc().nullslast(), models.Business.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    for b in items:
        p_list: list[str] = []
        if b.phone_normalized:
            p_list.append(b.phone_normalized)
        for c in b.contacts or []:
            if c.mobile_normalized and c.mobile_normalized not in p_list:
                p_list.append(c.mobile_normalized)
        b.phones = p_list

    return {
        "items": items,
        "total_filtered": total_filtered,
        "total_phonebook": total_phonebook,
        "untagged_count": untagged_count,
        "available_suffixes": available_suffixes,
    }


@protected.post("/phonebook/bulk-action")
def phonebook_bulk_action(
    payload: schemas.PhonebookBulkActionRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    unique_ids = list(dict.fromkeys(payload.business_ids))
    if not unique_ids:
        return {"ok": True, "updated_count": 0}

    q = (
        db.query(models.Business)
        .options(selectinload(models.Business.tags))
        .filter(
            models.Business.id.in_(unique_ids),
            models.Business.stage == "phonebook",
        )
    )
    if current_user.role != "admin":
        q = q.filter(
            or_(
                models.Business.owner_id.is_(None),
                models.Business.owner_id == current_user.id,
            )
        )
    businesses = q.with_for_update().all()
    if not businesses:
        return {"ok": True, "updated_count": 0}

    allowed_ids = [b.id for b in businesses]

    # Tag management
    tag_map: dict[str, models.Tag] = {t.name: t for t in db.query(models.Tag).all()}
    add_tag_objs: list[models.Tag] = []
    for raw_t in payload.add_tags:
        t_clean = (raw_t or "").strip()[:95]
        if not t_clean:
            continue
        t_obj = tag_map.get(t_clean)
        if not t_obj:
            t_obj = models.Tag(name=t_clean, category="product", color="#3b82f6")
            db.add(t_obj)
            db.flush()
            tag_map[t_clean] = t_obj
        add_tag_objs.append(t_obj)

    remove_tag_names = {(t or "").strip() for t in payload.remove_tags if (t or "").strip()}

    # Folder management
    _assign_business_folders(
        db,
        allowed_ids,
        add_folder_ids=payload.add_folder_ids,
        remove_folder_ids=payload.remove_folder_ids,
    )

    now_utc = datetime.now(timezone.utc)
    now_teh = now_utc.astimezone(TEHRAN_TZ)
    followup_dt = (
        now_teh.replace(hour=10, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        if now_teh.hour < 10
        else now_utc
    )

    clean_lead_source = (payload.lead_source or "").strip()[:100] or None

    for biz in businesses:
        if payload.set_lead_source or clean_lead_source is not None:
            biz.lead_source = clean_lead_source
        if payload.set_customer_grade or payload.customer_grade is not None:
            biz.customer_grade = payload.customer_grade
        if payload.set_customer_role or payload.customer_role is not None:
            biz.customer_role = payload.customer_role
        if payload.set_preferred_channel or payload.preferred_channel is not None:
            biz.preferred_channel = payload.preferred_channel

        if add_tag_objs:
            cur_ids = {t.id for t in (biz.tags or [])}
            for t_obj in add_tag_objs:
                if t_obj.id not in cur_ids:
                    biz.tags.append(t_obj)
                    cur_ids.add(t_obj.id)
        if remove_tag_names and biz.tags:
            biz.tags = [t for t in biz.tags if t.name not in remove_tag_names]

        if payload.action == "promote_active":
            biz.stage = "active"
            biz.owner_id = current_user.id
            if payload.schedule_for_today:
                db.add(
                    models.Interaction(
                        business_id=biz.id,
                        status="followup",
                        summary="انتقال از مخاطبین گوشی برای پیگیری امروز",
                        next_followup_at=followup_dt,
                        created_by_id=current_user.id,
                        created_by_name=current_user.full_name or current_user.username,
                    )
                )
            else:
                db.query(models.Interaction).filter(
                    models.Interaction.business_id == biz.id,
                    models.Interaction.next_followup_at.isnot(None),
                ).update({"next_followup_at": None}, synchronize_session=False)
        elif payload.action == "move_to_pool":
            biz.stage = "pool"
        elif payload.action == "archive":
            biz.stage = "archived"
            if biz.owner_id is None:
                biz.owner_id = current_user.id

    db.commit()
    return {"ok": True, "updated_count": len(businesses)}


# ==================== LIVE READ-ONLY WHATSAPP SYNC BRIDGE ====================

WA_BRIDGE_BASE_URL = os.getenv("WA_BRIDGE_URL", "http://blackbook_wa_bridge:3000").rstrip("/")


def _get_wa_sync_secret() -> str:
    explicit = (os.getenv("WA_SYNC_SECRET") or "").strip()
    if explicit:
        return explicit
    return hmac.new(
        APP_SECRET_KEY.encode("utf-8"),
        b"blackbook-wa-bridge-v1",
        hashlib.sha256,
    ).hexdigest()


def _require_wa_sync_secret(request: Request) -> None:
    provided = (request.headers.get("x-wa-sync-secret") or "").strip()
    expected = _get_wa_sync_secret()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=401, detail="Unauthorized WhatsApp bridge request.")


def _compute_wa_db_watermark(db: Session) -> dict:
    max_biz_dt = db.query(func.max(models.Business.wa_last_msg_date)).scalar()
    max_msg_ts_str = db.query(func.max(models.WhatsAppMessage.ts)).scalar()
    total_msgs = int(db.query(func.count(models.WhatsAppMessage.id)).scalar() or 0)

    candidates: list[datetime] = []
    if max_biz_dt is not None:
        if max_biz_dt.tzinfo is None:
            max_biz_dt = max_biz_dt.replace(tzinfo=timezone.utc)
        candidates.append(max_biz_dt.astimezone(timezone.utc))
    if max_msg_ts_str:
        parsed_ts = _parse_wa_datetime(max_msg_ts_str)
        if parsed_ts is not None:
            candidates.append(parsed_ts.astimezone(timezone.utc))

    latest_dt = max(candidates) if candidates else None
    if latest_dt is not None:
        teh_dt = latest_dt.astimezone(TEHRAN_TZ)
        return {
            "watermark_unix": int(latest_dt.timestamp()),
            "watermark_iso": latest_dt.isoformat(),
            "watermark_tehran": teh_dt.strftime("%Y-%m-%d %H:%M"),
            "total_wa_messages": total_msgs,
        }
    return {
        "watermark_unix": 0,
        "watermark_iso": None,
        "watermark_tehran": None,
        "total_wa_messages": total_msgs,
    }


@app.get("/internal/wa-sync/watermark")
def wa_sync_get_watermark(request: Request, db: Session = Depends(get_db)):
    _require_wa_sync_secret(request)
    return _compute_wa_db_watermark(db)


@app.post("/internal/wa-sync/ingest")
async def wa_sync_ingest_messages(
    request: Request,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    _require_wa_sync_secret(request)
    raw_messages = payload.get("messages")
    if not isinstance(raw_messages, list) or not raw_messages:
        return {
            "ok": True,
            "inserted_messages": 0,
            "skipped_duplicates": 0,
            "created_businesses": 0,
            "updated_businesses": 0,
        }

    # Normalize & group valid messages by phone (preserve chronological order)
    grouped: dict[str, list[dict]] = {}
    incoming_uids: set[str] = set()
    for raw in raw_messages:
        if not isinstance(raw, dict):
            continue
        raw_phone = str(raw.get("phone") or "").strip()
        norm_phone = normalize_iran_phone(raw_phone)
        if not norm_phone:
            extracted = extract_iran_phones(raw_phone)
            norm_phone = extracted[0] if extracted else None
        if not norm_phone:
            continue

        try:
            ts_unix = int(raw.get("ts_unix") or 0)
        except (TypeError, ValueError):
            ts_unix = 0
        if ts_unix <= 0:
            continue

        dt_utc = datetime.fromtimestamp(ts_unix, tz=timezone.utc)
        dt_teh = dt_utc.astimezone(TEHRAN_TZ)
        ts_str = dt_teh.strftime("%Y-%m-%d %H:%M")

        uid = str(raw.get("uid") or "").strip()[:120] or None
        if uid and uid in incoming_uids:
            continue
        if uid:
            incoming_uids.add(uid)

        msg_type = str(raw.get("msg_type") or "text").strip()[:32] or "text"
        msg_text = str(raw.get("text") or "").strip()[:4000]
        if not msg_text and msg_type == "text":
            continue

        grouped.setdefault(norm_phone, []).append(
            {
                "uid": uid,
                "phone": norm_phone,
                "push_name": (raw.get("push_name") or "").strip()[:180] or None,
                "dt_utc": dt_utc,
                "ts_str": ts_str,
                "from_me": bool(raw.get("from_me")),
                "msg_type": msg_type,
                "text": msg_text,
            }
        )

    if not grouped:
        return {
            "ok": True,
            "inserted_messages": 0,
            "skipped_duplicates": 0,
            "created_businesses": 0,
            "updated_businesses": 0,
        }

    # Pre-check existing wa_msg_uids in a single query
    existing_uids: set[str] = set()
    if incoming_uids:
        existing_uids = {
            r[0]
            for r in db.query(models.WhatsAppMessage.wa_msg_uid)
            .filter(models.WhatsAppMessage.wa_msg_uid.in_(list(incoming_uids)))
            .all()
            if r[0]
        }

    # Lookup existing businesses for all phones in this batch
    all_variants: set[str] = set()
    for p in grouped.keys():
        all_variants.update(phone_lookup_variants(p))

    phone_to_biz_id: dict[str, int] = {}
    if all_variants:
        variant_list = list(all_variants)
        for bid, b_phone in (
            db.query(models.Business.id, models.Business.phone_normalized)
            .filter(models.Business.phone_normalized.in_(variant_list))
            .all()
        ):
            for v in phone_lookup_variants(b_phone):
                phone_to_biz_id.setdefault(v, bid)

        for c_bid, c_mobile in (
            db.query(models.Contact.business_id, models.Contact.mobile_normalized)
            .filter(models.Contact.mobile_normalized.in_(variant_list))
            .all()
        ):
            for v in phone_lookup_variants(c_mobile):
                phone_to_biz_id.setdefault(v, c_bid)

    # Lazy Google Contact cache lookup (only used when creating brand-new businesses)
    google_lookup: dict[str, tuple[str | None, str | None]] | None = None
    now_utc = datetime.now(timezone.utc)

    inserted_messages = 0
    skipped_duplicates = 0
    created_businesses = 0
    updated_businesses = 0
    newly_created_ids: list[int] = []

    for norm_phone, msgs in grouped.items():
        msgs.sort(key=lambda m: m["dt_utc"])

        existing_biz_id = None
        for v in phone_lookup_variants(norm_phone):
            if v in phone_to_biz_id:
                existing_biz_id = phone_to_biz_id[v]
                break

        if existing_biz_id is not None:
            biz = db.query(models.Business).filter(models.Business.id == existing_biz_id).first()
            if not biz:
                continue

            # Build fuzzy dedup set from recent stored messages of this business
            # (prevents duplicates across the 120s overlap around the initial JSON import watermark)
            recent_stored = (
                db.query(
                    models.WhatsAppMessage.ts,
                    models.WhatsAppMessage.from_me,
                    models.WhatsAppMessage.msg_type,
                    models.WhatsAppMessage.text,
                )
                .filter(models.WhatsAppMessage.business_id == biz.id)
                .order_by(models.WhatsAppMessage.id.desc())
                .limit(80)
                .all()
            )
            recent_sigs = {
                (r[0] or "", bool(r[1]), r[2] or "text", (r[3] or "").strip()[:80])
                for r in recent_stored
            }

            to_insert: list[dict] = []
            for m in msgs:
                if m["uid"] and m["uid"] in existing_uids:
                    skipped_duplicates += 1
                    continue
                sig = (m["ts_str"], m["from_me"], m["msg_type"], m["text"][:80])
                if sig in recent_sigs:
                    skipped_duplicates += 1
                    continue
                recent_sigs.add(sig)
                if m["uid"]:
                    existing_uids.add(m["uid"])
                to_insert.append(m)

            if not to_insert:
                continue

            for m in to_insert:
                db.add(
                    models.WhatsAppMessage(
                        business_id=biz.id,
                        ts=m["ts_str"],
                        from_me=m["from_me"],
                        msg_type=m["msg_type"],
                        text=m["text"],
                        wa_msg_uid=m["uid"],
                    )
                )

            # STRICT NON-DESTRUCTIVE UPDATE FOR EXISTING BUSINESSES:
            # Never touch stage, owner_id, folders, tags, customer_grade, customer_role,
            # wa_classification, wa_classification_manual, lead_source, or interactions!
            biz.wa_msg_count = int(biz.wa_msg_count or 0) + len(to_insert)
            earliest_new = to_insert[0]["dt_utc"]
            latest_new = to_insert[-1]["dt_utc"]

            if biz.wa_first_msg_date is None or earliest_new < biz.wa_first_msg_date:
                biz.wa_first_msg_date = earliest_new
            if biz.wa_last_msg_date is None or latest_new >= biz.wa_last_msg_date:
                biz.wa_last_msg_date = latest_new
                biz.wa_last_sender = "ما" if to_insert[-1]["from_me"] else "مشتری"
                if to_insert[-1]["from_me"]:
                    biz.wa_needs_reply = False
                else:
                    last_in_norm = _normalize_wa_analysis_text(to_insert[-1]["text"])
                    last_in_auto = bool(last_in_norm and WA_AUTO_REPLY_RE.search(last_in_norm))
                    if not last_in_auto and not _is_closing_or_courtesy_only(last_in_norm, to_insert[-1]["msg_type"]):
                        biz.wa_needs_reply = True

            in_dates = [m["dt_utc"] for m in to_insert if not m["from_me"]]
            if in_dates:
                max_in = max(in_dates)
                if biz.wa_last_customer_date is None or max_in > biz.wa_last_customer_date:
                    biz.wa_last_customer_date = max_in

            out_dates = [m["dt_utc"] for m in to_insert if m["from_me"]]
            if out_dates:
                max_out = max(out_dates)
                if biz.wa_last_out_msg_date is None or max_out > biz.wa_last_out_msg_date:
                    biz.wa_last_out_msg_date = max_out

            ref_dt = biz.wa_last_customer_date or biz.wa_last_msg_date
            if ref_dt is not None:
                biz.wa_days_inactive = max(0, (now_utc - ref_dt).days)

            # Refresh 2-line preview using newest messages
            preview_candidates = [(m["from_me"], m["msg_type"], m["text"]) for m in to_insert[-2:]]
            if len(preview_candidates) == 1 and recent_stored:
                prev_one = (bool(recent_stored[0][1]), recent_stored[0][2], recent_stored[0][3])
                preview_candidates = [prev_one, preview_candidates[0]]
            biz.wa_last_preview = _format_wa_preview_lines(preview_candidates)

            inserted_messages += len(to_insert)
            updated_businesses += 1
        else:
            # Brand-new phone number -> create in pool (بایگانی واتساپ)
            to_insert = [m for m in msgs if not (m["uid"] and m["uid"] in existing_uids)]
            if not to_insert:
                skipped_duplicates += len(msgs)
                continue

            if google_lookup is None:
                google_lookup = _build_google_lookup(db)

            google_match = None
            for v in phone_lookup_variants(norm_phone):
                if v in google_lookup:
                    google_match = google_lookup[v]
                    break
            g_display_name = google_match[0] if google_match else None
            g_resource_name = google_match[1] if google_match else None

            raw_push = next((m["push_name"] for m in reversed(to_insert) if m["push_name"]), None)
            sanitized_push = _sanitize_wa_detected_name(raw_push)

            if g_display_name:
                resolved_name = g_display_name[:250]
            elif sanitized_push:
                resolved_name = sanitized_push
            else:
                resolved_name = f"مشتری واتساپ {norm_phone[-4:]}"

            has_incoming = any(not m["from_me"] for m in to_insert)
            new_biz = models.Business(
                name=resolved_name,
                contact_suffix=extract_contact_suffix(resolved_name),
                phone_normalized=norm_phone,
                source="whatsapp_live",
                stage="pool",
                preferred_channel="whatsapp",
                wa_tier="warm_inquiry" if has_incoming else "no_reply",
                wa_classification="potential_buyer" if has_incoming else "unresponsive",
                wa_classification_manual=False,
                wa_first_msg_date=to_insert[0]["dt_utc"],
                wa_last_msg_date=to_insert[-1]["dt_utc"],
                wa_last_customer_date=max((m["dt_utc"] for m in to_insert if not m["from_me"]), default=None),
                wa_last_out_msg_date=max((m["dt_utc"] for m in to_insert if m["from_me"]), default=None),
                wa_last_sender="ما" if to_insert[-1]["from_me"] else "مشتری",
                wa_msg_count=len(to_insert),
                wa_days_inactive=max(0, (now_utc - to_insert[-1]["dt_utc"]).days),
                wa_last_preview=_format_wa_preview_lines(
                    [(m["from_me"], m["msg_type"], m["text"]) for m in to_insert[-2:]]
                ),
                google_resource_name=g_resource_name,
                google_sync_status="linked_existing" if g_resource_name else "none",
                owner_id=None,
                extra_data={"whatsapp_live_synced": True},
            )
            db.add(new_biz)
            db.flush()

            for v in phone_lookup_variants(norm_phone):
                phone_to_biz_id[v] = new_biz.id

            for m in to_insert:
                if m["uid"]:
                    existing_uids.add(m["uid"])
                db.add(
                    models.WhatsAppMessage(
                        business_id=new_biz.id,
                        ts=m["ts_str"],
                        from_me=m["from_me"],
                        msg_type=m["msg_type"],
                        text=m["text"],
                        wa_msg_uid=m["uid"],
                    )
                )

            newly_created_ids.append(new_biz.id)
            inserted_messages += len(to_insert)
            created_businesses += 1

    db.commit()

    # Compute full metrics ONLY for brand-new businesses (NEVER touch existing/sorted businesses)
    if newly_created_ids:
        try:
            recompute_whatsapp_metrics(db, business_ids=newly_created_ids)
        except Exception:
            pass

    if (inserted_messages > 0 or created_businesses > 0) and realtime_manager.active_count > 0:
        asyncio.create_task(
            realtime_manager.broadcast(
                "crm_changed",
                {
                    "entity": "pool",
                    "business_id": None,
                    "method": "POST",
                },
                origin_client_id="",
            )
        )

    return {
        "ok": True,
        "inserted_messages": inserted_messages,
        "skipped_duplicates": skipped_duplicates,
        "created_businesses": created_businesses,
        "updated_businesses": updated_businesses,
    }


async def _wa_bridge_proxy(method: str, path: str, body: dict | None = None) -> dict:
    headers = {"X-WA-Sync-Secret": _get_wa_sync_secret()}
    url = f"{WA_BRIDGE_BASE_URL}{path}"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.request(method, url, json=body, headers=headers)
        if res.status_code >= 400:
            detail = None
            try:
                detail = res.json().get("detail")
            except Exception:
                detail = res.text[:200]
            raise HTTPException(status_code=502, detail=detail or "خطا در ارتباط با سرویس واتساپ.")
        return res.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"سرویس پل واتساپ (wa-bridge) در دسترس نیست: {exc}",
        )


@protected.get("/wa-live/status")
async def get_wa_live_status(
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    wm = _compute_wa_db_watermark(db)
    try:
        bridge = await _wa_bridge_proxy("GET", "/status")
        available = True
        bridge_error = None
    except HTTPException as exc:
        bridge = {
            "state": "unavailable",
            "paused": False,
            "connected_phone": None,
            "connected_name": None,
            "qr_data_url": None,
            "qr_updated_at": None,
            "last_error": exc.detail,
            "pending_queue": 0,
            "read_only": True,
            "stats": {},
        }
        available = False
        bridge_error = exc.detail

    is_admin = current_user.role == "admin"
    return {
        "available": available,
        "bridge_error": bridge_error,
        "state": bridge.get("state", "disconnected"),
        "has_session": bool(bridge.get("has_session")),
        "paused": bool(bridge.get("paused")),
        "session_mode": bridge.get("session_mode"),
        "auto_sleep_at": bridge.get("auto_sleep_at"),
        "last_sync_finished_at": bridge.get("last_sync_finished_at"),
        "next_sync_tehran": bridge.get("next_sync_tehran"),
        "now_tehran": bridge.get("now_tehran"),
        "schedule": bridge.get("schedule"),
        "read_only": True,
        "connected_phone": bridge.get("connected_phone"),
        "connected_name": bridge.get("connected_name"),
        "qr_data_url": bridge.get("qr_data_url") if is_admin else None,
        "qr_updated_at": bridge.get("qr_updated_at") if is_admin else None,
        "last_error": bridge.get("last_error"),
        "pending_queue": bridge.get("pending_queue", 0),
        "stats": bridge.get("stats") or {},
        "db_watermark": wm,
    }


@admin_router.post("/admin/wa-live/connect")
async def admin_wa_live_connect(
    request: Request,
    payload: dict = Body(default={}),
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = await _wa_bridge_proxy("POST", "/connect", payload if isinstance(payload, dict) else {})
    write_audit_log(
        db,
        user=current_user,
        action="wa_live_connect",
        detail="شروع اتصال پل فقط‌خواندنی واتساپ",
        ip_address=get_client_ip(request),
    )
    return res


@admin_router.post("/admin/wa-live/sync-now")
async def admin_wa_live_sync_now(
    request: Request,
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = await _wa_bridge_proxy("POST", "/sync-now", {})
    write_audit_log(
        db,
        user=current_user,
        action="wa_live_sync_now",
        detail="شروع سینک لحظه‌ای واتساپ (با خاموشی خودکار پس از اتمام)",
        ip_address=get_client_ip(request),
    )
    return res


@admin_router.post("/admin/wa-live/sleep")
async def admin_wa_live_sleep(
    request: Request,
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = await _wa_bridge_proxy("POST", "/sleep", {})
    write_audit_log(
        db,
        user=current_user,
        action="wa_live_sleep",
        detail="خاموش کردن دستی پل واتساپ (حفظ سشن در حالت خواب)",
        ip_address=get_client_ip(request),
    )
    return res


@admin_router.post("/admin/wa-live/schedule")
async def admin_wa_live_schedule(
    request: Request,
    payload: dict = Body(default={}),
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = await _wa_bridge_proxy("POST", "/schedule", payload if isinstance(payload, dict) else {})
    write_audit_log(
        db,
        user=current_user,
        action="wa_live_schedule",
        detail="بروزرسانی زمان‌بندی سینک خودکار واتساپ",
        ip_address=get_client_ip(request),
    )
    return res


@admin_router.post("/admin/wa-live/pause")
async def admin_wa_live_pause(
    payload: dict = Body(default={}),
    current_user: models.User = Depends(require_admin),
):
    paused = bool(payload.get("paused"))
    return await _wa_bridge_proxy("POST", "/pause", {"paused": paused})


@admin_router.post("/admin/wa-live/logout")
async def admin_wa_live_logout(
    request: Request,
    current_user: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = await _wa_bridge_proxy("POST", "/logout")
    write_audit_log(
        db,
        user=current_user,
        action="wa_live_logout",
        detail="قطع اتصال پل فقط‌خواندنی واتساپ",
        ip_address=get_client_ip(request),
    )
    return res


# ==================== INTERACTIVE PRODUCT SHOWROOM, CALCULATOR & SHORT TRACKED LINKS ====================

_LEGACY_DEFAULT_IDS = {
    "emax-pumps",
    "sand-filters",
    "heaters-exchangers",
    "chlorinators-accessories",
    "maxpower-generators",
}

_V1_PLACEHOLDER_IDS = {
    "emax-eph-pumps",
    "emax-epv-pumps",
    "emax-sand-filters",
    "emax-heat-exchangers",
    "emax-chlorinators-lights",
    "emax-sauna-jacuzzi",
    "maxpower-generators",
}


def _get_or_create_catalog_site_setting(db: Session) -> models.CatalogSiteSetting:
    setting = (
        db.query(models.CatalogSiteSetting)
        .order_by(models.CatalogSiteSetting.id.asc())
        .first()
    )
    if setting:
        changed = False
        if not isinstance(setting.categories_json, list) or len(setting.categories_json) == 0:
            setting.categories_json = list(catalog_web.DEFAULT_CATALOG_CATEGORIES)
            changed = True
        raw_prods = setting.products_json if isinstance(setting.products_json, list) else []
        if len(raw_prods) == 0:
            setting.categories_json = list(catalog_web.DEFAULT_CATALOG_CATEGORIES)
            setting.products_json = list(catalog_web.DEFAULT_CATALOG_PRODUCTS)
            setting.seed_revision = catalog_seed_data.CATALOG_SEED_REVISION
            changed = True
        else:
            existing_ids = {str(p.get("id") or "") for p in raw_prods if isinstance(p, dict)}
            if existing_ids == _LEGACY_DEFAULT_IDS or existing_ids == _V1_PLACEHOLDER_IDS:
                setting.brand_name = catalog_web.DEFAULT_BRAND_NAME
                setting.tagline = catalog_web.DEFAULT_TAGLINE
                setting.hero_note = catalog_web.DEFAULT_HERO_NOTE
                setting.whatsapp_phone = catalog_web.DEFAULT_WA_PHONE
                setting.call_phone = catalog_web.DEFAULT_CALL_PHONE
                setting.categories_json = list(catalog_web.DEFAULT_CATALOG_CATEGORIES)
                setting.products_json = list(catalog_web.DEFAULT_CATALOG_PRODUCTS)
                setting.seed_revision = catalog_seed_data.CATALOG_SEED_REVISION
                changed = True
            else:
                if (setting.call_phone or "").strip() in ("", "02100000001", "02100000004", "09120000001"):
                    setting.call_phone = catalog_web.DEFAULT_CALL_PHONE
                    changed = True
                if (setting.whatsapp_phone or "").strip() in ("", "09120000001"):
                    setting.whatsapp_phone = catalog_web.DEFAULT_WA_PHONE
                    changed = True
                if setting.hero_note and (
                    ("(فروش)" in setting.hero_note and "تیم فروش" not in setting.hero_note)
                    or "۰۹۱۲" in setting.hero_note
                    or "0912" in setting.hero_note
                ):
                    setting.hero_note = catalog_web.DEFAULT_HERO_NOTE
                    changed = True
                if any(
                    isinstance(p, dict) and "سلام و وقت بخیر" in str(p.get("wa_text") or "")
                    for p in raw_prods
                ):
                    updated_prods = []
                    for p in raw_prods:
                        if isinstance(p, dict) and "سلام و وقت بخیر" in str(p.get("wa_text") or ""):
                            p_copy = dict(p)
                            p_copy["wa_text"] = str(p_copy["wa_text"]).replace(
                                "سلام و وقت بخیر", "سلام و وقت بخیر (تیم فروش)"
                            )
                            updated_prods.append(p_copy)
                        else:
                            updated_prods.append(p)
                    setting.products_json = updated_prods
                    raw_prods = updated_prods
                    changed = True

                # Safe V2 catalog split migration: split combined products & refine categories
                # while preserving 100% of existing user-uploaded studio images.
                split_parent_ids = set(catalog_seed_data.SPLIT_PARENT_MAP.values())
                required_v2_cats = {"sauna-dry", "sauna-steam", "cleaning"}
                existing_cat_ids = {
                    str(c.get("id") or "")
                    for c in (setting.categories_json or [])
                    if isinstance(c, dict)
                }
                needs_v2_split = bool(existing_ids & split_parent_ids) or not required_v2_cats.issubset(
                    existing_cat_ids
                )
                if needs_v2_split:
                    old_by_id = {
                        str(p.get("id") or ""): p
                        for p in raw_prods
                        if isinstance(p, dict) and str(p.get("id") or "").strip()
                    }
                    default_cat_ids = {str(c.get("id") or "") for c in catalog_web.DEFAULT_CATALOG_CATEGORIES}
                    migrated_cats = [copy.deepcopy(c) for c in catalog_web.DEFAULT_CATALOG_CATEGORIES]
                    for old_c in (setting.categories_json or []):
                        if not isinstance(old_c, dict):
                            continue
                        cid = str(old_c.get("id") or "").strip()
                        if cid and cid not in ("sauna", "media-chemicals") and cid not in default_cat_ids:
                            c_copy = copy.deepcopy(old_c)
                            c_copy["sort_order"] = len(migrated_cats) + 1
                            migrated_cats.append(c_copy)

                    migrated_prods = []
                    seed_ids: set[str] = set()
                    for seed_p in catalog_web.DEFAULT_CATALOG_PRODUCTS:
                        p_new = copy.deepcopy(seed_p)
                        pid = str(p_new.get("id") or "")
                        seed_ids.add(pid)
                        if pid in old_by_id:
                            old_p = old_by_id[pid]
                            if isinstance(old_p.get("images"), list):
                                p_new["images"] = [str(u).strip() for u in old_p["images"] if str(u).strip()]
                            p_new["active"] = bool(old_p.get("active", True))
                        else:
                            parent_id = catalog_seed_data.SPLIT_PARENT_MAP.get(pid)
                            if parent_id and parent_id in old_by_id:
                                old_parent = old_by_id[parent_id]
                                if isinstance(old_parent.get("images"), list):
                                    p_new["images"] = [
                                        str(u).strip() for u in old_parent["images"] if str(u).strip()
                                    ]
                                p_new["active"] = bool(old_parent.get("active", True))
                        migrated_prods.append(p_new)

                    # Preserve any manually added custom products outside seed & old parent IDs
                    for old_p in raw_prods:
                        if not isinstance(old_p, dict):
                            continue
                        old_pid = str(old_p.get("id") or "").strip()
                        if not old_pid or old_pid in seed_ids or old_pid in split_parent_ids:
                            continue
                        custom_copy = copy.deepcopy(old_p)
                        if custom_copy.get("category_id") == "sauna":
                            custom_copy["category_id"] = "sauna-dry"
                        custom_copy["sort_order"] = len(migrated_prods) + 1
                        migrated_prods.append(custom_copy)

                    setting.categories_json = migrated_cats
                    setting.products_json = migrated_prods
                    raw_prods = migrated_prods
                    existing_ids = {str(p.get("id") or "") for p in raw_prods if isinstance(p, dict)}
                    existing_cat_ids = {str(c.get("id") or "") for c in migrated_cats if isinstance(c, dict)}
                    if setting.tagline and "(EMAX •" in setting.tagline:
                        setting.tagline = catalog_web.DEFAULT_TAGLINE
                    changed = True

                # Surgical V2.1 refinement: separate silica/perlite from chlorine categories
                # and split COMPACT vs WG booster pumps without touching any other products/images.
                if "media-chemicals" in existing_cat_ids or "mrpool-pump-compact-wg" in existing_ids:
                    seed_cat_by_id = {
                        str(c.get("id") or ""): c
                        for c in catalog_web.DEFAULT_CATALOG_CATEGORIES
                        if isinstance(c, dict)
                    }
                    seed_prod_by_id = {
                        str(p.get("id") or ""): p
                        for p in catalog_web.DEFAULT_CATALOG_PRODUCTS
                        if isinstance(p, dict)
                    }
                    if "media-chemicals" in existing_cat_ids:
                        new_cats = []
                        seen_cids: set[str] = set()
                        for c in (setting.categories_json or []):
                            if not isinstance(c, dict):
                                continue
                            cid = str(c.get("id") or "").strip()
                            if cid == "media-chemicals":
                                for rep_id in ("filter-media", "chemicals"):
                                    if rep_id not in seen_cids and rep_id in seed_cat_by_id:
                                        new_cats.append(copy.deepcopy(seed_cat_by_id[rep_id]))
                                        seen_cids.add(rep_id)
                            elif cid and cid not in seen_cids:
                                new_cats.append(copy.deepcopy(c))
                                seen_cids.add(cid)
                        for idx_c, c_item in enumerate(new_cats, start=1):
                            c_item["sort_order"] = idx_c
                        setting.categories_json = new_cats

                    v21_cat_remap = {
                        "emaux-perlite": "filter-media",
                        "mrpool-crystal-silica": "filter-media",
                        "mrpool-chlorine-tablets": "chemicals",
                        "mrpool-chlorine-powder": "chemicals",
                    }
                    new_prods_v21 = []
                    for p in raw_prods:
                        if not isinstance(p, dict):
                            continue
                        pid = str(p.get("id") or "").strip()
                        if pid == "mrpool-pump-compact-wg":
                            compact_p = copy.deepcopy(seed_prod_by_id["mrpool-pump-compact"])
                            if isinstance(p.get("images"), list):
                                compact_p["images"] = [str(u).strip() for u in p["images"] if str(u).strip()]
                            compact_p["active"] = bool(p.get("active", True))
                            wg_p = copy.deepcopy(seed_prod_by_id["mrpool-pump-wg"])
                            wg_p["images"] = []
                            wg_p["active"] = bool(p.get("active", True))
                            new_prods_v21.append(compact_p)
                            new_prods_v21.append(wg_p)
                        else:
                            p_copy = copy.deepcopy(p)
                            if pid in v21_cat_remap:
                                p_copy["category_id"] = v21_cat_remap[pid]
                            elif p_copy.get("category_id") == "media-chemicals":
                                p_copy["category_id"] = "chemicals"
                            new_prods_v21.append(p_copy)
                    for idx_p, p_item in enumerate(new_prods_v21, start=1):
                        p_item["sort_order"] = idx_p
                    setting.products_json = new_prods_v21
                    raw_prods = new_prods_v21
                    existing_ids = {str(p.get("id") or "") for p in raw_prods if isinstance(p, dict)}
                    changed = True

                # One-time V2.2 catalog expansion & website-parity sync (guarded by seed_revision
                # so any products the user deletes later will NEVER be re-added).
                if (setting.seed_revision or 0) < catalog_seed_data.CATALOG_SEED_REVISION:
                    seed_cat_by_id = {
                        str(c.get("id") or ""): c
                        for c in catalog_web.DEFAULT_CATALOG_CATEGORIES
                        if isinstance(c, dict)
                    }
                    seed_prod_by_id = {
                        str(p.get("id") or ""): p
                        for p in catalog_web.DEFAULT_CATALOG_PRODUCTS
                        if isinstance(p, dict)
                    }
                    updated_cats = []
                    for c in (setting.categories_json or []):
                        if not isinstance(c, dict):
                            continue
                        cid = str(c.get("id") or "").strip()
                        if cid in seed_cat_by_id:
                            c_new = copy.deepcopy(seed_cat_by_id[cid])
                            c_new["active"] = bool(c.get("active", True))
                            updated_cats.append(c_new)
                        else:
                            updated_cats.append(copy.deepcopy(c))
                    for idx_c, c_item in enumerate(updated_cats, start=1):
                        c_item["sort_order"] = idx_c
                    setting.categories_json = updated_cats

                    v22_prods = []
                    present_ids: set[str] = set()
                    for p in raw_prods:
                        if not isinstance(p, dict):
                            continue
                        pid = str(p.get("id") or "").strip()
                        if pid in catalog_seed_data.V22_SPLIT_REPLACERS:
                            repl_ids = catalog_seed_data.V22_SPLIT_REPLACERS[pid]
                            old_imgs = [str(u).strip() for u in (p.get("images") or []) if str(u).strip()]
                            old_active = bool(p.get("active", True))
                            for r_idx, r_pid in enumerate(repl_ids):
                                if r_pid in present_ids or r_pid not in seed_prod_by_id:
                                    continue
                                rp = copy.deepcopy(seed_prod_by_id[r_pid])
                                rp["images"] = list(old_imgs) if r_idx == 0 else []
                                rp["active"] = old_active
                                v22_prods.append(rp)
                                present_ids.add(r_pid)
                        else:
                            p_copy = copy.deepcopy(p)
                            if pid in catalog_seed_data.V22_UPDATED_MODEL_IDS and pid in seed_prod_by_id:
                                sp = seed_prod_by_id[pid]
                                p_copy["models"] = copy.deepcopy(sp.get("models") or [])
                                p_copy["spec_columns"] = copy.deepcopy(sp.get("spec_columns") or [])
                                p_copy["quick_specs"] = copy.deepcopy(sp.get("quick_specs") or [])
                                p_copy["highlights"] = copy.deepcopy(sp.get("highlights") or [])
                                p_copy["subtitle"] = sp.get("subtitle") or p_copy.get("subtitle")
                                p_copy["description"] = sp.get("description") or p_copy.get("description")
                                p_copy["badge"] = sp.get("badge") or p_copy.get("badge")
                            if isinstance(p_copy.get("series_code"), str) and "EMAX •" in p_copy["series_code"]:
                                p_copy["series_code"] = p_copy["series_code"].replace("EMAX •", "EMAUX •")
                            v22_prods.append(p_copy)
                            if pid:
                                present_ids.add(pid)

                    seed_order_map = {
                        str(p.get("id") or ""): i
                        for i, p in enumerate(catalog_web.DEFAULT_CATALOG_PRODUCTS)
                    }
                    for new_pid in catalog_seed_data.V22_NEW_PRODUCT_IDS:
                        if new_pid in present_ids or new_pid not in seed_prod_by_id:
                            continue
                        np_copy = copy.deepcopy(seed_prod_by_id[new_pid])
                        np_copy["images"] = []
                        v22_prods.append(np_copy)
                        present_ids.add(new_pid)

                    v22_prods.sort(
                        key=lambda item: (
                            0 if str(item.get("id") or "") in seed_order_map else 1,
                            seed_order_map.get(str(item.get("id") or ""), 9999),
                            int(item.get("sort_order") or 0),
                        )
                    )
                    for idx_p, p_item in enumerate(v22_prods, start=1):
                        p_item["sort_order"] = idx_p

                    setting.products_json = v22_prods
                    if setting.tagline and "(EMAX •" in setting.tagline:
                        setting.tagline = catalog_web.DEFAULT_TAGLINE
                    setting.seed_revision = catalog_seed_data.CATALOG_SEED_REVISION
                    changed = True
        if changed:
            db.commit()
            db.refresh(setting)
        return setting

    setting = models.CatalogSiteSetting(
        brand_name=catalog_web.DEFAULT_BRAND_NAME,
        tagline=catalog_web.DEFAULT_TAGLINE,
        hero_note=catalog_web.DEFAULT_HERO_NOTE,
        whatsapp_phone=catalog_web.DEFAULT_WA_PHONE,
        call_phone=catalog_web.DEFAULT_CALL_PHONE,
        default_file_id=None,
        categories_json=list(catalog_web.DEFAULT_CATALOG_CATEGORIES),
        products_json=list(catalog_web.DEFAULT_CATALOG_PRODUCTS),
        seed_revision=catalog_seed_data.CATALOG_SEED_REVISION,
    )
    db.add(setting)
    db.commit()
    db.refresh(setting)
    return setting


def _serialize_catalog_site_setting(setting: models.CatalogSiteSetting) -> schemas.CatalogSiteSettingOut:
    raw_cats = setting.categories_json if isinstance(setting.categories_json, list) else []
    clean_cats = []
    for idx, c in enumerate(raw_cats):
        if not isinstance(c, dict):
            continue
        ctitle = str(c.get("title") or "").strip()
        if not ctitle:
            continue
        clean_cats.append(
            schemas.CatalogCategoryItem(
                id=str(c.get("id") or f"cat-{idx + 1}")[:48],
                title=ctitle[:100],
                subtitle=str(c.get("subtitle") or "")[:200],
                icon=str(c.get("icon") or "pump")[:32],
                sort_order=int(c.get("sort_order") if c.get("sort_order") is not None else idx + 1),
                active=bool(c.get("active", True)),
            )
        )

    raw_products = setting.products_json if isinstance(setting.products_json, list) else []
    clean_products = []
    for idx, item in enumerate(raw_products):
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        quick_specs = []
        for qs in (item.get("quick_specs") or []):
            if isinstance(qs, dict) and str(qs.get("label") or "").strip() and str(qs.get("value") or "").strip():
                quick_specs.append(
                    schemas.CatalogQuickSpec(
                        label=str(qs["label"]).strip()[:48],
                        value=str(qs["value"]).strip()[:64],
                    )
                )
        models_out = []
        for m in (item.get("models") or []):
            if not isinstance(m, dict):
                continue
            m_cells = [str(x).strip()[:80] for x in (m.get("cells") or [])]
            m_code = str(m.get("code") or (m_cells[0] if m_cells else "")).strip()[:64]
            if m_code:
                models_out.append(schemas.CatalogModelRow(code=m_code, cells=m_cells))

        clean_products.append(
            schemas.CatalogProductItem(
                id=str(item.get("id") or f"prod-{idx + 1}")[:48],
                category_id=str(item.get("category_id") or "")[:48],
                title=title[:140],
                series_code=str(item.get("series_code") or "")[:80],
                brand=str(item.get("brand") or "EMAX")[:60],
                badge=str(item.get("badge") or "")[:60],
                subtitle=str(item.get("subtitle") or "")[:320],
                description=str(item.get("description") or "")[:2500],
                images=[str(u).strip()[:300] for u in (item.get("images") or []) if str(u).strip()][:8],
                highlights=[str(h).strip()[:240] for h in (item.get("highlights") or []) if str(h).strip()][:16],
                quick_specs=quick_specs[:6],
                spec_columns=[str(col).strip()[:48] for col in (item.get("spec_columns") or []) if str(col).strip()][:12],
                models=models_out[:60],
                calc_tags=[str(t).strip()[:32] for t in (item.get("calc_tags") or []) if str(t).strip()][:12],
                wa_text=str(item.get("wa_text") or "")[:320],
                active=bool(item.get("active", True)),
                sort_order=int(item.get("sort_order") if item.get("sort_order") is not None else idx + 1),
            )
        )
    return schemas.CatalogSiteSettingOut(
        brand_name=setting.brand_name or catalog_web.DEFAULT_BRAND_NAME,
        tagline=setting.tagline or catalog_web.DEFAULT_TAGLINE,
        hero_note=setting.hero_note,
        whatsapp_phone=setting.whatsapp_phone,
        call_phone=setting.call_phone,
        default_file_id=None,
        categories=clean_cats,
        products=clean_products,
        updated_at=setting.updated_at,
    )


def _record_catalog_event(
    db: Session,
    link: models.CatalogLink,
    event_type: str,
    request: Request,
    detail: str | None = None,
) -> bool:
    ua = (request.headers.get("user-agent") or "").strip()
    if event_type == "open" and catalog_web.is_bot_user_agent(ua):
        return False

    ip_addr = get_client_ip(request)
    now_utc = datetime.now(timezone.utc)
    clean_detail = (detail or "").strip()[:160] or None

    # Deduplicate rapid open refreshes from same IP within 45 seconds
    if event_type == "open":
        recent_cutoff = now_utc - timedelta(seconds=45)
        recent = (
            db.query(models.CatalogLinkEvent.id)
            .filter(
                models.CatalogLinkEvent.link_id == link.id,
                models.CatalogLinkEvent.event_type == "open",
                models.CatalogLinkEvent.ip_address == ip_addr,
                models.CatalogLinkEvent.created_at >= recent_cutoff,
            )
            .first()
        )
        if recent:
            return False
    elif event_type in ("product", "calc"):
        recent_cutoff = now_utc - timedelta(seconds=60)
        recent = (
            db.query(models.CatalogLinkEvent.id)
            .filter(
                models.CatalogLinkEvent.link_id == link.id,
                models.CatalogLinkEvent.event_type == event_type,
                models.CatalogLinkEvent.detail == clean_detail,
                models.CatalogLinkEvent.ip_address == ip_addr,
                models.CatalogLinkEvent.created_at >= recent_cutoff,
            )
            .first()
        )
        if recent:
            return False

    ev = models.CatalogLinkEvent(
        link_id=link.id,
        business_id=link.business_id,
        event_type=event_type,
        detail=clean_detail,
        ip_address=ip_addr[:64] if ip_addr else None,
        user_agent=ua[:240] if ua else None,
    )
    db.add(ev)

    if event_type == "open":
        link.open_count = int(link.open_count or 0) + 1
    elif event_type == "download":
        link.download_count = int(link.download_count or 0) + 1
    elif event_type == "product":
        link.product_view_count = int(link.product_view_count or 0) + 1
    elif event_type == "calc":
        link.calc_count = int(link.calc_count or 0) + 1
    elif event_type == "whatsapp":
        link.whatsapp_click_count = int(link.whatsapp_click_count or 0) + 1
    elif event_type == "call":
        link.call_click_count = int(link.call_click_count or 0) + 1

    link.last_opened_at = now_utc
    link.last_event_type = event_type
    if clean_detail:
        link.last_event_detail = clean_detail
    db.commit()
    return True


def _render_catalog_not_found_html() -> HTMLResponse:
    body = """<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>لینک نامعتبر است</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#12161f; color:#f1f5f9; font-family:Tahoma, -apple-system, sans-serif; padding:20px; box-sizing:border-box; }
  .card { max-width:420px; width:100%; background:#1a202d; border:1px solid rgba(148,163,184,0.18); border-radius:20px; padding:26px 20px; text-align:center; }
  h1 { margin:0 0 10px; font-size:18px; }
  p { margin:0 0 16px; font-size:13px; color:#94a3b8; line-height:1.8; }
  a { display:inline-block; padding:10px 18px; border-radius:12px; background:#4f7df3; color:#fff; text-decoration:none; font-size:13px; font-weight:700; }
</style>
</head>
<body>
  <div class="card">
    <h1>لینک اختصاصی پیدا نشد</h1>
    <p>ممکن است آدرس لینک ناقص وارد شده باشد. می‌توانید ویترین عمومی محصولات و محاسبه‌گر را مشاهده کنید.</p>
    <a href="/c">مشاهده ویترین محصولات</a>
  </div>
</body>
</html>"""
    return HTMLResponse(content=body, status_code=404)


SAFE_HEX32_RE = re.compile(r"^[a-f0-9]{32}$")
SAFE_BRANDED_WEBP_RE = re.compile(r"^rahab-[a-z0-9-]{2,80}\.webp$")


@app.get("/public/catalog-media/{hex32}/{download_name}")
@app.get("/api/public/catalog-media/{hex32}/{download_name}")
def serve_public_rahab_branded_image(hex32: str, download_name: str):
    clean_hex = (hex32 or "").strip().lower()
    clean_dl = Path(download_name or "").name.lower()
    if not SAFE_HEX32_RE.fullmatch(clean_hex) or not SAFE_BRANDED_WEBP_RE.fullmatch(clean_dl):
        raise HTTPException(status_code=404, detail="تصویر پیدا نشد.")
    products_root = (UPLOAD_ROOT / "products").resolve()
    target = (products_root / f"{clean_hex}.webp").resolve()
    if not target.is_relative_to(products_root) or not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="تصویر پیدا نشد.")
    return FileResponse(
        target,
        media_type="image/webp",
        headers={
            "Content-Disposition": f'inline; filename="{clean_dl}"',
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/public/product-images/{filename}")
@app.get("/api/public/product-images/{filename}")
def serve_public_product_image(filename: str):
    safe_name = Path(filename).name
    if not SAFE_WEBP_FILENAME_RE.fullmatch(safe_name):
        raise HTTPException(status_code=404, detail="تصویر پیدا نشد.")
    products_root = (UPLOAD_ROOT / "products").resolve()
    target = (products_root / safe_name).resolve()
    if not target.is_relative_to(products_root) or not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="تصویر پیدا نشد.")
    return FileResponse(
        target,
        media_type="image/webp",
        headers={
            "Content-Disposition": 'inline; filename="rahab-product.webp"',
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


@protected.post("/catalog-site/upload-image")
async def upload_catalog_product_image(
    file: UploadFile = File(...),
    current_user: models.User = Depends(require_auth),
):
    raw = await file.read()
    rel_path = save_image_as_webp(raw, "products", max_size=1400)
    filename = Path(rel_path).name
    return {"url": f"/api/public/product-images/{filename}", "filename": filename}


_ALLOWED_CATALOG_HOSTS = {PUBLIC_CATALOG_DOMAIN, PUBLIC_CATALOG_WWW_DOMAIN, "crm.example.com"}


def _catalog_request_ctx(request: Request) -> tuple[str, str]:
    raw_host = (request.headers.get("host") or "").split(":")[0].strip().lower()
    raw_proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip().lower()
    proto = "https" if raw_proto == "https" else "http"
    is_root = request.headers.get("x-catalog-root") == "1" or raw_host in (PUBLIC_CATALOG_DOMAIN, PUBLIC_CATALOG_WWW_DOMAIN)
    base_path = "" if is_root else "/c"
    if raw_host in _ALLOWED_CATALOG_HOSTS:
        public_origin = f"{proto}://{raw_host}"
    else:
        public_origin = PUBLIC_CATALOG_ORIGIN
    return base_path, public_origin


@app.get("/public/catalog", response_class=HTMLResponse)
@app.get("/c", response_class=HTMLResponse)
def render_public_catalog_general(
    request: Request,
    db: Session = Depends(get_db),
):
    setting = _get_or_create_catalog_site_setting(db)
    base_path, public_origin = _catalog_request_ctx(request)
    page_html = catalog_web.render_catalog_landing_html(
        brand_name=setting.brand_name,
        tagline=setting.tagline,
        hero_note=setting.hero_note,
        categories=setting.categories_json if isinstance(setting.categories_json, list) else [],
        products=setting.products_json if isinstance(setting.products_json, list) else [],
        whatsapp_phone=setting.whatsapp_phone,
        call_phone=setting.call_phone,
        code=None,
        customer_name=None,
        base_path=base_path,
        public_origin=public_origin,
    )
    return HTMLResponse(
        content=page_html,
        headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/public/catalog/p/{product_id}", response_class=HTMLResponse)
@app.get("/public/catalog-product/{product_id}", response_class=HTMLResponse)
@app.get("/c/p/{product_id}", response_class=HTMLResponse)
@app.get("/p/{product_id}", response_class=HTMLResponse)
def render_public_catalog_product_general(
    product_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    setting = _get_or_create_catalog_site_setting(db)
    prods = setting.products_json if isinstance(setting.products_json, list) else []
    target_pid = (product_id or "").strip()
    if not any(isinstance(p, dict) and str(p.get("id") or "") == target_pid and p.get("active", True) for p in prods):
        return _render_catalog_not_found_html()
    base_path, public_origin = _catalog_request_ctx(request)
    page_html = catalog_web.render_catalog_landing_html(
        brand_name=setting.brand_name,
        tagline=setting.tagline,
        hero_note=setting.hero_note,
        categories=setting.categories_json if isinstance(setting.categories_json, list) else [],
        products=prods,
        whatsapp_phone=setting.whatsapp_phone,
        call_phone=setting.call_phone,
        code=None,
        customer_name=None,
        initial_product_id=target_pid,
        base_path=base_path,
        public_origin=public_origin,
    )
    return HTMLResponse(
        content=page_html,
        headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/public/catalog/{code}/p/{product_id}", response_class=HTMLResponse)
@app.get("/c/{code}/p/{product_id}", response_class=HTMLResponse)
def render_public_catalog_product_tracked(
    code: str,
    product_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    clean_code = (code or "").strip().lower()
    if not catalog_web.SHORT_CODE_RE.match(clean_code):
        return _render_catalog_not_found_html()
    link = (
        db.query(models.CatalogLink)
        .options(joinedload(models.CatalogLink.business))
        .filter(models.CatalogLink.code == clean_code)
        .first()
    )
    if not link:
        return _render_catalog_not_found_html()
    setting = _get_or_create_catalog_site_setting(db)
    prods = setting.products_json if isinstance(setting.products_json, list) else []
    target_pid = (product_id or "").strip()
    matched = next((p for p in prods if isinstance(p, dict) and str(p.get("id") or "") == target_pid and p.get("active", True)), None)
    if not matched:
        return _render_catalog_not_found_html()
    try:
        prod_title = str(matched.get("title") or target_pid).strip()
        _record_catalog_event(db, link, "product", request, detail=f"مشاهده محصول: {prod_title}"[:160])
    except Exception:
        db.rollback()
    base_path, public_origin = _catalog_request_ctx(request)
    customer_name = link.business.name if link.business else None
    page_html = catalog_web.render_catalog_landing_html(
        brand_name=setting.brand_name,
        tagline=setting.tagline,
        hero_note=setting.hero_note,
        categories=setting.categories_json if isinstance(setting.categories_json, list) else [],
        products=prods,
        whatsapp_phone=setting.whatsapp_phone,
        call_phone=setting.call_phone,
        code=link.code,
        customer_name=customer_name,
        initial_product_id=target_pid,
        base_path=base_path,
        public_origin=public_origin,
    )
    return HTMLResponse(
        content=page_html,
        headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/public/catalog/{code}", response_class=HTMLResponse)
@app.get("/c/{code}", response_class=HTMLResponse)
def render_public_catalog_tracked(
    code: str,
    request: Request,
    db: Session = Depends(get_db),
):
    clean_code = (code or "").strip().lower()
    if not catalog_web.SHORT_CODE_RE.match(clean_code):
        return _render_catalog_not_found_html()

    link = (
        db.query(models.CatalogLink)
        .options(joinedload(models.CatalogLink.business))
        .filter(models.CatalogLink.code == clean_code)
        .first()
    )
    if not link:
        return _render_catalog_not_found_html()

    try:
        _record_catalog_event(db, link, "open", request, detail="باز کردن ویترین محصولات")
    except Exception:
        db.rollback()

    setting = _get_or_create_catalog_site_setting(db)
    base_path, public_origin = _catalog_request_ctx(request)
    customer_name = link.business.name if link.business else None
    page_html = catalog_web.render_catalog_landing_html(
        brand_name=setting.brand_name,
        tagline=setting.tagline,
        hero_note=setting.hero_note,
        categories=setting.categories_json if isinstance(setting.categories_json, list) else [],
        products=setting.products_json if isinstance(setting.products_json, list) else [],
        whatsapp_phone=setting.whatsapp_phone,
        call_phone=setting.call_phone,
        code=link.code,
        customer_name=customer_name,
        base_path=base_path,
        public_origin=public_origin,
    )
    return HTMLResponse(
        content=page_html,
        headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/public/catalog/{code}/go/{action}")
@app.get("/c/{code}/go/{action}")
def redirect_public_catalog_action(
    code: str,
    action: str,
    request: Request,
    p: str | None = Query(default=None, max_length=140),
    m: str | None = Query(default=None, max_length=320),
    db: Session = Depends(get_db),
):
    clean_code = (code or "").strip().lower()
    if not catalog_web.SHORT_CODE_RE.match(clean_code):
        return _render_catalog_not_found_html()

    link = (
        db.query(models.CatalogLink)
        .filter(models.CatalogLink.code == clean_code)
        .first()
    )
    if not link:
        return _render_catalog_not_found_html()

    setting = _get_or_create_catalog_site_setting(db)

    if action == "wa":
        try:
            _record_catalog_event(db, link, "whatsapp", request, detail=p or "کلیک روی دکمه واتساپ")
        except Exception:
            db.rollback()
        msg = (m or "").strip() or f"سلام و وقت بخیر (تیم فروش)، از ویترین محصولات {setting.brand_name} برای لیست قیمت همکاری پیام می‌دم."
        wa_url = catalog_web.build_whatsapp_redirect_url(setting.whatsapp_phone, msg)
        if not wa_url:
            raise HTTPException(status_code=404, detail="شماره واتساپ در تنظیمات ثبت نشده است.")
        return RedirectResponse(url=wa_url, status_code=302)

    if action in ("dl", "view"):
        return RedirectResponse(url=f"/c/{quote(link.code)}", status_code=302)

    if action == "call":
        clean_call = re.sub(r"[^\d+]", "", str(setting.call_phone or "")).strip()
        if not clean_call:
            raise HTTPException(status_code=404, detail="شماره تماس ثبت نشده است.")
        try:
            _record_catalog_event(db, link, "call", request, detail="تماس با دفتر فروش")
        except Exception:
            db.rollback()
        return RedirectResponse(url=f"tel:{clean_call}", status_code=302)

    raise HTTPException(status_code=400, detail="عملیات نامعتبر است.")


@app.post("/public/catalog/{code}/ping")
@app.post("/c/{code}/ping")
def ping_public_catalog_event(
    code: str,
    request: Request,
    a: str = Query(default="call", max_length=24),
    p: str | None = Query(default=None, max_length=140),
    db: Session = Depends(get_db),
):
    clean_code = (code or "").strip().lower()
    if not catalog_web.SHORT_CODE_RE.match(clean_code):
        return {"ok": False}
    link = db.query(models.CatalogLink).filter(models.CatalogLink.code == clean_code).first()
    if not link:
        return {"ok": False}
    if a == "call":
        try:
            _record_catalog_event(db, link, "call", request, detail="تماس با خط فروش")
        except Exception:
            db.rollback()
    elif a == "sms":
        try:
            _record_catalog_event(db, link, "whatsapp", request, detail="ارسال پیامک به خط فروش")
        except Exception:
            db.rollback()
    elif a == "product":
        try:
            clean_p = (p or "").strip()
            if clean_p.startswith("مشاهده محصول:"):
                detail_txt = clean_p
            elif clean_p:
                detail_txt = f"مشاهده محصول: {clean_p}"
            else:
                detail_txt = "مشاهده جزئیات محصول"
            _record_catalog_event(db, link, "product", request, detail=detail_txt[:160])
        except Exception:
            db.rollback()
    elif a == "calc":
        try:
            detail_txt = f"محاسبه‌گر: {p.strip()}" if p and p.strip() else "استفاده از محاسبه‌گر"
            _record_catalog_event(db, link, "calc", request, detail=detail_txt)
        except Exception:
            db.rollback()
    return {"ok": True}


@protected.get("/catalog-site/pdf-extractor/batches")
def get_catalog_pdf_extractor_batches(
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    setting = _get_or_create_catalog_site_setting(db)
    raw_products = setting.products_json if isinstance(setting.products_json, list) else []
    prod_by_id = {
        str(p.get("id") or ""): p
        for p in raw_products
        if isinstance(p, dict) and str(p.get("id") or "").strip()
    }

    pdf_files = (
        db.query(models.SharedFile)
        .filter(
            or_(
                models.SharedFile.mime_type == "application/pdf",
                models.SharedFile.filename.ilike("%.pdf"),
            )
        )
        .order_by(models.SharedFile.id.desc())
        .all()
    )
    available_pdfs = []
    for f in pdf_files:
        if not f.file_path or not f.file_path.startswith("/uploads/catalogs/"):
            continue
        target = (UPLOAD_ROOT / f.file_path.removeprefix("/uploads/")).resolve()
        if target.exists() and target.is_file():
            available_pdfs.append(
                {
                    "id": f.id,
                    "title": f.title,
                    "filename": f.filename,
                    "file_size": f.file_size,
                }
            )

    batches_out = []
    for batch in catalog_pdf_extractor.EXTRACTION_BATCHES:
        pids = [pid for pid in batch["product_ids"] if pid in prod_by_id]
        with_images = sum(
            1
            for pid in pids
            if isinstance(prod_by_id[pid].get("images"), list)
            and any(str(u).strip() for u in prod_by_id[pid].get("images"))
        )
        batches_out.append(
            {
                "id": batch["id"],
                "title": batch["title"],
                "subtitle": batch["subtitle"],
                "total_products": len(pids),
                "with_images": with_images,
                "remaining": max(0, len(pids) - with_images),
                "product_ids": pids,
            }
        )

    return {
        "pymupdf_available": catalog_pdf_extractor.fitz is not None,
        "available_pdfs": available_pdfs,
        "batches": batches_out,
        "mapped_product_ids": list(catalog_pdf_extractor.PRODUCT_PDF_PAGES.keys()),
    }


@protected.post("/catalog-site/pdf-extractor/run")
def run_catalog_pdf_extractor(
    request: Request,
    payload: dict,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    batch_id = str(payload.get("batch_id") or "").strip()
    single_product_id = str(payload.get("product_id") or "").strip()
    file_id = payload.get("file_id")
    replace_existing = bool(payload.get("replace_existing", False))
    max_per_product = int(payload.get("max_per_product") or 3)

    if single_product_id:
        if single_product_id not in catalog_pdf_extractor.PRODUCT_PDF_PAGES:
            raise HTTPException(status_code=400, detail="برای این محصول شماره صفحه کاتالوگ تعریف نشده است.")
        target_pids = [single_product_id]
    elif batch_id == "missing_only":
        target_pids = []  # populated after loading current catalog settings
    elif batch_id:
        batch = catalog_pdf_extractor.BATCH_MAP.get(batch_id)
        if not batch:
            raise HTTPException(status_code=404, detail="بسته انتخاب‌شده یافت نشد.")
        target_pids = list(batch["product_ids"])
    else:
        raise HTTPException(status_code=400, detail="لطفاً یک بخش یا محصول را برای استخراج انتخاب کنید.")

    pdf_record = None
    if file_id:
        pdf_record = db.query(models.SharedFile).filter(models.SharedFile.id == int(file_id)).first()
    else:
        pdf_record = (
            db.query(models.SharedFile)
            .filter(
                or_(
                    models.SharedFile.mime_type == "application/pdf",
                    models.SharedFile.filename.ilike("%.pdf"),
                )
            )
            .order_by(models.SharedFile.id.desc())
            .first()
        )
    if not pdf_record or not pdf_record.file_path or not pdf_record.file_path.startswith("/uploads/catalogs/"):
        raise HTTPException(status_code=404, detail="فایل PDF کاتالوگ در کتابخانه فایل‌ها پیدا نشد.")

    catalogs_root = (UPLOAD_ROOT / "catalogs").resolve()
    pdf_path = (UPLOAD_ROOT / pdf_record.file_path.removeprefix("/uploads/")).resolve()
    if not pdf_path.is_relative_to(catalogs_root) or not pdf_path.exists() or not pdf_path.is_file():
        raise HTTPException(status_code=404, detail="فایل PDF روی دیسک سرور موجود نیست.")

    setting = _get_or_create_catalog_site_setting(db)
    raw_products = setting.products_json if isinstance(setting.products_json, list) else []
    prod_by_id = {
        str(p.get("id") or ""): p
        for p in raw_products
        if isinstance(p, dict) and str(p.get("id") or "").strip()
    }

    if batch_id == "missing_only":
        target_pids = [
            pid
            for pid, p in prod_by_id.items()
            if pid in catalog_pdf_extractor.PRODUCT_PDF_PAGES
            and not (isinstance(p.get("images"), list) and any(str(u).strip() for u in p.get("images")))
        ]
        if not target_pids:
            return {
                "ok": True,
                "batch_id": "missing_only",
                "product_id": None,
                "total_images_saved": 0,
                "updated_products_count": 0,
                "items": [],
            }

    try:
        report = catalog_pdf_extractor.extract_catalog_images_from_pdf(
            pdf_path=pdf_path,
            dest_products_dir=UPLOAD_ROOT / "products",
            target_product_ids=target_pids,
            existing_products_by_id=prod_by_id,
            replace_existing=replace_existing,
            max_per_product=max_per_product,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"خطا در استخراج تصاویر از PDF: {exc}")

    updated_map = report.get("updated_map") or {}
    if updated_map:
        new_products = []
        for p in raw_products:
            if isinstance(p, dict):
                pid = str(p.get("id") or "")
                if pid in updated_map:
                    p_copy = dict(p)
                    p_copy["images"] = updated_map[pid]
                    new_products.append(p_copy)
                    continue
            new_products.append(p)
        setting.products_json = new_products
        setting.updated_by = current_user.id
        db.commit()
        db.refresh(setting)

        write_audit_log(
            db,
            user=current_user,
            action="catalog_pdf_images_extracted",
            detail=f"استخراج {report.get('total_images_saved', 0)} تصویر برای {len(updated_map)} محصول ({batch_id or single_product_id})",
            ip_address=get_client_ip(request),
        )

    return {
        "ok": True,
        "batch_id": batch_id or None,
        "product_id": single_product_id or None,
        "total_images_saved": report.get("total_images_saved", 0),
        "updated_products_count": report.get("updated_products_count", 0),
        "items": report.get("items", []),
    }


@protected.post("/catalog-site/resolve-duplicate-image")
def resolve_catalog_duplicate_image(
    request: Request,
    payload: dict,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    image_url = str(payload.get("image_url") or "").strip()
    keep_product_id = str(payload.get("keep_product_id") or "").strip()
    if not image_url:
        raise HTTPException(status_code=400, detail="آدرس تصویر الزامی است.")

    target_name = Path(image_url.split("?")[0]).name
    setting = _get_or_create_catalog_site_setting(db)
    raw_products = setting.products_json if isinstance(setting.products_json, list) else []

    def _same_img(u: str) -> bool:
        clean = str(u or "").strip()
        if not clean:
            return False
        if clean == image_url:
            return True
        return bool(target_name) and Path(clean.split("?")[0]).name == target_name

    removed_from = 0
    kept_on = None
    new_products = []
    for p in raw_products:
        if not isinstance(p, dict):
            new_products.append(p)
            continue
        pid = str(p.get("id") or "").strip()
        imgs = [str(u).strip() for u in (p.get("images") or []) if str(u).strip()]
        has_match = any(_same_img(u) for u in imgs)
        if not has_match:
            new_products.append(p)
            continue
        p_copy = dict(p)
        if keep_product_id and pid == keep_product_id:
            matched = [u for u in imgs if _same_img(u)]
            others = [u for u in imgs if not _same_img(u)]
            p_copy["images"] = [matched[0]] + others
            kept_on = pid
        else:
            p_copy["images"] = [u for u in imgs if not _same_img(u)]
            removed_from += 1
        new_products.append(p_copy)

    if removed_from > 0 or kept_on:
        setting.products_json = new_products
        setting.updated_by = current_user.id
        db.commit()
        db.refresh(setting)
        write_audit_log(
            db,
            user=current_user,
            action="catalog_duplicate_image_resolved",
            detail=f"اصلاح تصویر مشترک: نگه‌داری روی {kept_on or 'هیچ‌کدام'} و حذف از {removed_from} محصول",
            ip_address=get_client_ip(request),
        )

    return {"ok": True, "kept_on": kept_on, "removed_from": removed_from}


@protected.post("/catalog-site/cleanup-duplicate-galleries")
def cleanup_catalog_duplicate_galleries(
    request: Request,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    """Remove shared non-cover gallery images (index >= 1, e.g. duplicated PDF charts) across products."""
    setting = _get_or_create_catalog_site_setting(db)
    raw_products = setting.products_json if isinstance(setting.products_json, list) else []

    def _img_key(u: str) -> str:
        clean = str(u or "").strip()
        return Path(clean.split("?")[0]).name if clean else ""

    # Count across how many distinct products each image filename appears
    usage_map: dict[str, set[str]] = {}
    for p in raw_products:
        if not isinstance(p, dict):
            continue
        pid = str(p.get("id") or "").strip()
        if not pid:
            continue
        for u in (p.get("images") or []):
            k = _img_key(u)
            if k:
                usage_map.setdefault(k, set()).add(pid)

    dup_keys = {k for k, pids in usage_map.items() if len(pids) > 1}
    if not dup_keys:
        return {"ok": True, "removed_refs": 0, "updated_products": 0}

    removed_refs = 0
    updated_products = 0
    new_products = []
    for p in raw_products:
        if not isinstance(p, dict):
            new_products.append(p)
            continue
        imgs = [str(u).strip() for u in (p.get("images") or []) if str(u).strip()]
        if len(imgs) <= 1:
            new_products.append(p)
            continue
        # Keep index 0 (cover) intact; drop any duplicated gallery images (index >= 1)
        kept = [imgs[0]]
        dropped_here = 0
        for extra in imgs[1:]:
            if _img_key(extra) in dup_keys:
                dropped_here += 1
            else:
                kept.append(extra)
        if dropped_here > 0:
            p_copy = dict(p)
            p_copy["images"] = kept
            new_products.append(p_copy)
            removed_refs += dropped_here
            updated_products += 1
        else:
            new_products.append(p)

    if removed_refs > 0:
        setting.products_json = new_products
        setting.updated_by = current_user.id
        db.commit()
        db.refresh(setting)
        write_audit_log(
            db,
            user=current_user,
            action="catalog_duplicate_galleries_cleaned",
            detail=f"پاکسازی {removed_refs} تصویر گالری تکراری (غیرکاور) از {updated_products} محصول",
            ip_address=get_client_ip(request),
        )

    return {"ok": True, "removed_refs": removed_refs, "updated_products": updated_products}


@protected.get("/catalog-site/export-images-zip")
def export_catalog_product_images_zip(
    fmt: str = Query(default="png", pattern="^(png|webp)$"),
    only_cover: bool = Query(default=False),
    only_split: bool = Query(default=False),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    setting = _get_or_create_catalog_site_setting(db)
    raw_products = setting.products_json if isinstance(setting.products_json, list) else []
    split_ids = set(catalog_seed_data.SPLIT_PARENT_MAP.keys())
    sorted_products = sorted(
        [
            p
            for p in raw_products
            if isinstance(p, dict)
            and str(p.get("title") or "").strip()
            and (not only_split or str(p.get("id") or "").strip() in split_ids)
        ],
        key=lambda x: int(x.get("sort_order") or 0),
    )

    products_root = (UPLOAD_ROOT / "products").resolve()
    tmp_file = tempfile.NamedTemporaryFile(prefix="rahab_imgs_", suffix=".zip", delete=False)
    tmp_path = tmp_file.name
    tmp_file.close()

    exported_count = 0
    manifest_buf = io.StringIO()
    manifest_buf.write("\ufeff")
    writer = csv.writer(manifest_buf)
    writer.writerow(["ردیف", "مسیر فایل در زیپ", "برند", "کد محصول", "نام محصول", "نوع تصویر"])

    try:
        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for p_idx, prod in enumerate(sorted_products, start=1):
                pid = re.sub(r"[^A-Za-z0-9_-]", "_", str(prod.get("id") or f"prod-{p_idx}")).strip("_") or f"prod_{p_idx}"
                brand_raw = str(prod.get("brand") or "OTHER").strip()
                brand_folder = re.sub(r"[^A-Za-z0-9._-]", "_", brand_raw).strip("_") or "OTHER"
                title = str(prod.get("title") or pid).strip()
                imgs = [str(u).strip() for u in (prod.get("images") or []) if str(u).strip()]
                if not imgs:
                    continue
                if only_cover:
                    imgs = imgs[:1]

                for im_idx, url in enumerate(imgs, start=1):
                    fname = Path(url.split("?")[0]).name
                    if not SAFE_WEBP_FILENAME_RE.fullmatch(fname):
                        continue
                    src_path = (products_root / fname).resolve()
                    if not src_path.is_relative_to(products_root) or not src_path.exists() or not src_path.is_file():
                        continue

                    suffix_tag = "cover" if im_idx == 1 else f"img{im_idx}"
                    arcname = f"{brand_folder}/{p_idx:02d}_rahab-{pid}-{suffix_tag}.{fmt}"

                    if fmt == "png":
                        try:
                            with Image.open(src_path) as pil_im:
                                out_buf = io.BytesIO()
                                pil_im.save(out_buf, format="PNG", optimize=True)
                                zf.writestr(arcname, out_buf.getvalue())
                        except Exception:
                            continue
                    else:
                        zf.write(src_path, arcname=arcname)

                    exported_count += 1
                    writer.writerow([
                        p_idx,
                        arcname,
                        brand_raw,
                        str(prod.get("id") or ""),
                        title,
                        "عکس اصلی (کاور)" if im_idx == 1 else f"گالری #{im_idx}",
                    ])

            if exported_count > 0:
                zf.writestr("00_products_index.csv", manifest_buf.getvalue().encode("utf-8"))
    except Exception as exc:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise HTTPException(status_code=500, detail=f"خطا در ساخت فایل ZIP تصاویر: {exc}")

    if exported_count == 0:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise HTTPException(status_code=404, detail="هیچ تصویر استخراج‌شده‌ای برای دانلود وجود ندارد.")

    stamp = datetime.now(TEHRAN_TZ).strftime("%Y%m%d-%H%M")
    scope_tag = ("split-" if only_split else "") + ("covers" if only_cover else "all")
    dl_name = f"rahab-products-{scope_tag}-{fmt}-{stamp}.zip"
    return FileResponse(
        tmp_path,
        media_type="application/zip",
        filename=dl_name,
        background=BackgroundTask(os.unlink, tmp_path),
        headers={"Cache-Control": "no-store"},
    )


@protected.get("/catalog-site", response_model=schemas.CatalogSiteSettingOut)
def get_catalog_site_settings(
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    setting = _get_or_create_catalog_site_setting(db)
    return _serialize_catalog_site_setting(setting)


@protected.put("/catalog-site", response_model=schemas.CatalogSiteSettingOut)
def update_catalog_site_settings(
    request: Request,
    payload: schemas.CatalogSiteSettingUpdate,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    setting = _get_or_create_catalog_site_setting(db)
    setting.brand_name = payload.brand_name.strip()
    setting.tagline = payload.tagline.strip()
    setting.hero_note = (payload.hero_note or "").strip() or None
    setting.whatsapp_phone = (payload.whatsapp_phone or "").strip() or None
    setting.call_phone = (payload.call_phone or "").strip() or None
    setting.default_file_id = None
    setting.categories_json = [c.model_dump() for c in payload.categories]
    setting.products_json = [p.model_dump() for p in payload.products]
    setting.updated_by = current_user.id
    db.commit()
    db.refresh(setting)

    write_audit_log(
        db,
        user=current_user,
        action="catalog_site_updated",
        detail=f"بروزرسانی ویترین محصولات و دسته‌بندی‌ها ({setting.brand_name})",
        ip_address=get_client_ip(request),
    )
    return _serialize_catalog_site_setting(setting)


@protected.post("/catalog-links/bulk-create", response_model=schemas.CatalogLinkBulkCreateResponse)
def bulk_create_catalog_links(
    payload: schemas.CatalogLinkBulkCreateRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    unique_ids = []
    seen = set()
    for bid in payload.business_ids:
        if isinstance(bid, int) and bid > 0 and bid not in seen:
            seen.add(bid)
            unique_ids.append(bid)

    if not unique_ids:
        return schemas.CatalogLinkBulkCreateResponse(links={})

    valid_biz_ids = {
        row[0]
        for row in db.query(models.Business.id).filter(models.Business.id.in_(unique_ids)).all()
    }
    if not valid_biz_ids:
        return schemas.CatalogLinkBulkCreateResponse(links={})

    existing_rows = (
        db.query(models.CatalogLink)
        .filter(models.CatalogLink.business_id.in_(list(valid_biz_ids)))
        .order_by(models.CatalogLink.id.desc())
        .all()
    )
    by_biz: dict[int, models.CatalogLink] = {}
    for row in existing_rows:
        if row.business_id not in by_biz:
            by_biz[row.business_id] = row

    existing_codes = set()
    to_create = [bid for bid in unique_ids if bid in valid_biz_ids and bid not in by_biz]
    if to_create:
        campaign_clean = (payload.campaign_label or "").strip()[:120] or None
        for bid in to_create:
            code = None
            for _ in range(12):
                cand = catalog_web.generate_short_code(6)
                if cand in existing_codes:
                    continue
                exists = db.query(models.CatalogLink.id).filter(models.CatalogLink.code == cand).first()
                if not exists:
                    code = cand
                    existing_codes.add(cand)
                    break
            if not code:
                code = catalog_web.generate_short_code(8)
            new_link = models.CatalogLink(
                code=code,
                business_id=bid,
                file_id=None,
                created_by_id=current_user.id,
                campaign_label=campaign_clean,
            )
            db.add(new_link)
            by_biz[bid] = new_link
        db.commit()

    result_map: dict[str, schemas.CatalogLinkItemOut] = {}
    for bid in unique_ids:
        link = by_biz.get(bid)
        if not link:
            continue
        result_map[str(bid)] = schemas.CatalogLinkItemOut(
            business_id=bid,
            code=link.code,
            path=f"/c/{link.code}",
            open_count=int(link.open_count or 0),
            whatsapp_click_count=int(link.whatsapp_click_count or 0),
            download_count=int(link.download_count or 0),
            product_view_count=int(link.product_view_count or 0),
            calc_count=int(link.calc_count or 0),
            call_click_count=int(link.call_click_count or 0),
            last_opened_at=link.last_opened_at,
        )
    return schemas.CatalogLinkBulkCreateResponse(links=result_map)


@protected.get("/catalog-links/radar", response_model=schemas.CatalogRadarResponse)
def get_catalog_links_radar(
    only_opened: bool = Query(True),
    limit: int = Query(80, ge=1, le=200),
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    totals = db.query(
        func.count(models.CatalogLink.id),
        func.count(case((models.CatalogLink.open_count > 0, 1))),
        func.coalesce(func.sum(models.CatalogLink.open_count), 0),
        func.coalesce(func.sum(models.CatalogLink.download_count), 0),
        func.coalesce(func.sum(models.CatalogLink.product_view_count), 0),
        func.coalesce(func.sum(models.CatalogLink.calc_count), 0),
        func.coalesce(func.sum(models.CatalogLink.whatsapp_click_count), 0),
        func.coalesce(func.sum(models.CatalogLink.call_click_count), 0),
    ).first()

    now_tehran = datetime.now(TEHRAN_TZ)
    start_of_today_utc = now_tehran.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    today_opens = (
        db.query(func.count(models.CatalogLinkEvent.id))
        .filter(
            models.CatalogLinkEvent.event_type == "open",
            models.CatalogLinkEvent.created_at >= start_of_today_utc,
        )
        .scalar()
        or 0
    )

    q = db.query(models.CatalogLink).options(joinedload(models.CatalogLink.business))
    if only_opened:
        q = q.filter(
            or_(
                models.CatalogLink.open_count > 0,
                models.CatalogLink.product_view_count > 0,
                models.CatalogLink.calc_count > 0,
                models.CatalogLink.whatsapp_click_count > 0,
                models.CatalogLink.call_click_count > 0,
            )
        )
        q = q.order_by(models.CatalogLink.last_opened_at.desc().nullslast(), models.CatalogLink.id.desc())
    else:
        q = q.order_by(models.CatalogLink.last_opened_at.desc().nullslast(), models.CatalogLink.id.desc())

    rows = q.limit(limit).all()
    link_ids = [r.id for r in rows]
    events_by_link: dict[int, list[models.CatalogLinkEvent]] = {}
    if link_ids:
        all_events = (
            db.query(models.CatalogLinkEvent)
            .filter(models.CatalogLinkEvent.link_id.in_(link_ids))
            .order_by(models.CatalogLinkEvent.created_at.desc(), models.CatalogLinkEvent.id.desc())
            .all()
        )
        for ev in all_events:
            events_by_link.setdefault(ev.link_id, []).append(ev)

    hot_leads = []
    for row in rows:
        biz = row.business
        link_events = events_by_link.get(row.id, [])
        prod_map: dict[str, dict] = {}
        for ev in link_events:
            if ev.event_type != "product":
                continue
            raw_d = (ev.detail or "").strip()
            for pref in ("مشاهده محصول:", "مشاهده جزئیات محصول:"):
                if raw_d.startswith(pref):
                    raw_d = raw_d[len(pref):].strip()
                    break
            if not raw_d or raw_d == "مشاهده جزئیات محصول":
                continue
            bucket = prod_map.get(raw_d)
            if bucket is None:
                prod_map[raw_d] = {
                    "title": raw_d,
                    "view_count": 1,
                    "last_viewed_at": ev.created_at,
                }
            else:
                bucket["view_count"] += 1
        viewed_products = [
            schemas.CatalogViewedProductOut(**item)
            for item in prod_map.values()
        ]
        recent_events = [
            schemas.CatalogLinkEventOut.model_validate(ev)
            for ev in link_events[:15]
        ]
        hot_leads.append(
            schemas.CatalogHotLeadOut(
                link_id=row.id,
                code=row.code,
                business_id=row.business_id,
                business_name=biz.name if biz else None,
                phone_normalized=biz.phone_normalized if biz else None,
                stage=(biz.stage or "active") if biz else "active",
                campaign_label=row.campaign_label,
                open_count=int(row.open_count or 0),
                download_count=int(row.download_count or 0),
                product_view_count=int(row.product_view_count or 0),
                calc_count=int(row.calc_count or 0),
                whatsapp_click_count=int(row.whatsapp_click_count or 0),
                call_click_count=int(row.call_click_count or 0),
                last_opened_at=row.last_opened_at,
                last_event_type=row.last_event_type,
                last_event_detail=row.last_event_detail,
                viewed_products=viewed_products,
                recent_events=recent_events,
                created_at=row.created_at,
            )
        )

    return schemas.CatalogRadarResponse(
        total_links=int(totals[0] or 0) if totals else 0,
        opened_links=int(totals[1] or 0) if totals else 0,
        total_opens=int(totals[2] or 0) if totals else 0,
        total_downloads=int(totals[3] or 0) if totals else 0,
        total_product_views=int(totals[4] or 0) if totals else 0,
        total_calc_uses=int(totals[5] or 0) if totals else 0,
        total_whatsapp_clicks=int(totals[6] or 0) if totals else 0,
        total_call_clicks=int(totals[7] or 0) if totals else 0,
        today_opens=int(today_opens),
        hot_leads=hot_leads,
    )



_MOBILE_CAPTURE_IGNORED_NAMES = {
    "whatsapp",
    "whatsapp business",
    "messages",
    "messaging",
    "sms",
    "پیام‌ها",
    "پیام ها",
    "پیامک",
    "واتساپ",
    "irancell",
    "mci",
    "hamrah aval",
    "همراه اول",
    "ایرانسل",
    "رایتل",
    "rightel",
    "bank",
    "بانک",
}


def _norm_mobile_sender_name(raw: str | None) -> str:
    txt = str(raw or "").strip().lower()
    if not txt:
        return ""
    txt = re.sub(r"[._\-–—،,|/()\[\]]+", " ", txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    txt = re.sub(r"\s+[a-z]$", "", txt).strip()
    return txt


@protected.post("/mobile-capture/ingest", response_model=schemas.MobileCaptureIngestResponse)
async def ingest_mobile_captured_messages(
    payload: schemas.MobileCaptureIngestRequest,
    current_user: models.User = Depends(require_auth),
    db: Session = Depends(get_db),
):
    items = payload.items or []
    if not items:
        return schemas.MobileCaptureIngestResponse(ok=True)

    # Preload accessible businesses + contacts + social phones for fast batch matching
    scoped_biz_q = scope_business_query(db.query(models.Business), current_user)
    accessible_biz_rows = scoped_biz_q.with_entities(
        models.Business.id,
        models.Business.name,
        models.Business.phone_normalized,
    ).all()

    phone_to_biz_id: dict[str, int] = {}
    name_to_biz_id: dict[str, int] = {}
    ambiguous_names: set[str] = set()
    accessible_ids: set[int] = set()

    def _register_name(raw_name: str | None, bid: int):
        norm = _norm_mobile_sender_name(raw_name)
        if not norm or len(norm) < 4 or norm in _MOBILE_CAPTURE_IGNORED_NAMES:
            return
        if norm in ambiguous_names:
            return
        prev = name_to_biz_id.get(norm)
        if prev is None:
            name_to_biz_id[norm] = bid
        elif prev != bid:
            ambiguous_names.add(norm)
            name_to_biz_id.pop(norm, None)

    for bid, bname, bphone in accessible_biz_rows:
        accessible_ids.add(bid)
        if bphone:
            for v in phone_lookup_variants(bphone):
                phone_to_biz_id.setdefault(v, bid)
        _register_name(bname, bid)

    if accessible_ids:
        contact_rows = (
            db.query(
                models.Contact.business_id,
                models.Contact.full_name,
                models.Contact.mobile_normalized,
            )
            .filter(models.Contact.business_id.in_(accessible_ids))
            .all()
        )
        for bid, cname, cphone in contact_rows:
            if cphone:
                for v in phone_lookup_variants(cphone):
                    phone_to_biz_id.setdefault(v, bid)
            _register_name(cname, bid)

        social_rows = (
            db.query(models.BusinessSocialContact.business_id, models.BusinessSocialContact.value)
            .filter(models.BusinessSocialContact.business_id.in_(accessible_ids))
            .all()
        )
        for bid, sval in social_rows:
            if sval:
                for v in phone_lookup_variants(sval):
                    phone_to_biz_id.setdefault(v, bid)

    matched = 0
    saved = 0
    duplicates = 0
    unmatched = 0
    touched_biz_ids: set[int] = set()
    now_utc = datetime.now(timezone.utc)

    for item in items:
        body_clean = (item.body or "").strip()
        if not body_clean:
            continue

        # 1. Try matching by phone (item.phone or phone-like sender_name)
        biz_id = None
        for raw_candidate in (item.phone, item.sender_name):
            if not raw_candidate:
                continue
            digits_only = re.sub(r"[^\d+]", "", raw_candidate.translate(PERSIAN_ARABIC_TO_EN))
            if len(re.sub(r"\D", "", digits_only)) >= 9:
                for v in phone_lookup_variants(digits_only):
                    if v in phone_to_biz_id:
                        biz_id = phone_to_biz_id[v]
                        break
            if biz_id is not None:
                break

        # 2. Fallback: exact/normalized contact or business display name match
        if biz_id is None and item.sender_name:
            norm_s = _norm_mobile_sender_name(item.sender_name)
            if norm_s and norm_s not in _MOBILE_CAPTURE_IGNORED_NAMES:
                biz_id = name_to_biz_id.get(norm_s)
                if biz_id is None and " - " in item.sender_name:
                    for part in item.sender_name.split(" - "):
                        pn = _norm_mobile_sender_name(part)
                        if pn and pn in name_to_biz_id:
                            biz_id = name_to_biz_id[pn]
                            break

        if biz_id is None:
            unmatched += 1
            continue

        matched += 1
        ts_dt = now_utc
        if item.timestamp_ms and item.timestamp_ms > 1_000_000_000_000:
            try:
                candidate_dt = datetime.fromtimestamp(item.timestamp_ms / 1000.0, tz=timezone.utc)
                if candidate_dt <= now_utc + timedelta(minutes=10):
                    ts_dt = candidate_dt
            except Exception:
                ts_dt = now_utc

        minute_bucket = int(ts_dt.timestamp() // 120)
        if item.external_uid and item.external_uid.strip():
            uid_seed = f"{item.channel}:{biz_id}:{item.external_uid.strip()}"
        else:
            uid_seed = f"{item.channel}:{item.direction}:{biz_id}:{minute_bucket}:{body_clean[:140]}"
        req_hash = hashlib.sha1(uid_seed.encode("utf-8")).hexdigest()[:24]
        client_req_id = f"mc_{req_hash}"

        exists_int = (
            db.query(models.Interaction.id)
            .filter(
                models.Interaction.business_id == biz_id,
                models.Interaction.client_request_id == client_req_id,
            )
            .first()
        )
        if exists_int:
            duplicates += 1
            continue

        if item.channel == "sms":
            prefix = "📥 پیامک از مشتری" if item.direction == "incoming" else "📤 پیامک به مشتری"
            source_label = "ثبت خودکار گوشی (پیامک)"
        else:
            prefix = "📥 پیام واتساپ از مشتری" if item.direction == "incoming" else "📤 پیام واتساپ به مشتری"
            source_label = "ثبت خودکار گوشی (واتساپ)"

        summary_txt = f"{prefix}: {body_clean}"[:4800]

        interaction = models.Interaction(
            business_id=biz_id,
            contact_id=None,
            status="answered",
            summary=summary_txt,
            next_followup_at=None,
            client_request_id=client_req_id,
            created_by_id=current_user.id,
            created_by_name=source_label,
            created_at=ts_dt,
        )
        db.add(interaction)
        saved += 1
        touched_biz_ids.add(biz_id)

        # Mirror WhatsApp messages into WhatsAppMessage table (deduplicated against wa-bridge)
        if item.channel == "whatsapp":
            wa_uid = f"mobile_{req_hash}"
            wa_exists = (
                db.query(models.WhatsAppMessage.id)
                .filter(
                    models.WhatsAppMessage.business_id == biz_id,
                    or_(
                        models.WhatsAppMessage.wa_msg_uid == wa_uid,
                        models.WhatsAppMessage.text == body_clean,
                    ),
                )
                .first()
            )
            if not wa_exists:
                is_from_me = item.direction == "outgoing"
                db.add(
                    models.WhatsAppMessage(
                        business_id=biz_id,
                        ts=ts_dt.astimezone(TEHRAN_TZ).strftime("%Y-%m-%d %H:%M:%S"),
                        from_me=is_from_me,
                        msg_type="text",
                        text=body_clean[:4000],
                        wa_msg_uid=wa_uid,
                    )
                )
                biz_obj = db.query(models.Business).filter(models.Business.id == biz_id).first()
                if biz_obj:
                    biz_obj.wa_msg_count = int(biz_obj.wa_msg_count or 0) + 1
                    if biz_obj.wa_last_msg_date is None or ts_dt >= biz_obj.wa_last_msg_date:
                        biz_obj.wa_last_msg_date = ts_dt
                        biz_obj.wa_last_preview = body_clean[:300]
                        biz_obj.wa_last_sender = "ما" if is_from_me else "مشتری"
                        biz_obj.wa_needs_reply = not is_from_me
                        if is_from_me:
                            biz_obj.wa_last_out_msg_date = ts_dt
                        else:
                            biz_obj.wa_last_customer_date = ts_dt

    if saved > 0:
        db.commit()
        for bid in list(touched_biz_ids)[:20]:
            try:
                await realtime_manager.broadcast(
                    {"type": "crm_changed", "entity": "interaction", "business_id": bid}
                )
            except Exception:
                pass

    return schemas.MobileCaptureIngestResponse(
        ok=True,
        received=len(items),
        matched=matched,
        saved=saved,
        duplicates=duplicates,
        unmatched=unmatched,
    )


app.include_router(protected)
app.include_router(admin_router)
app.include_router(team_chat.router)
