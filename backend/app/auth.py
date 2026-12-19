import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from . import models
from .database import get_db

APP_USERNAME = os.getenv("APP_USERNAME", "admin")
APP_PASSWORD = os.getenv("APP_PASSWORD", "changeme123")
APP_SECRET_KEY = os.getenv("APP_SECRET_KEY", "replace-this-with-a-long-random-secret")
TOKEN_EXPIRE_DAYS = max(1, min(int(os.getenv("TOKEN_EXPIRE_DAYS", "30")), 90))

USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
COMMON_WEAK_PASSWORDS = {
    "12345678",
    "123456789",
    "1234567890",
    "password",
    "password123",
    "qwerty123",
    "changeme123",
    "admin123",
    "11111111",
    "00000000",
}

IP_MAX_FAILS = 15
IP_WINDOW_MINUTES = 15
USER_MAX_FAILS = 7
USER_LOCK_MINUTES = 15

bearer_scheme = HTTPBearer(auto_error=False)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    n, r, p = 16384, 8, 1
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32)
    return f"scrypt${n}${r}${p}${_b64url_encode(salt)}${_b64url_encode(dk)}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        parts = stored_hash.split("$")
        if len(parts) != 6 or parts[0] != "scrypt":
            return False
        n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
        salt = _b64url_decode(parts[4])
        expected_dk = _b64url_decode(parts[5])
        actual_dk = hashlib.scrypt(
            (password or "").encode("utf-8"),
            salt=salt,
            n=n,
            r=r,
            p=p,
            dklen=len(expected_dk),
        )
        return hmac.compare_digest(actual_dk, expected_dk)
    except Exception:
        return False


_DUMMY_PASSWORD_HASH = hash_password("BlackBook-Timing-Dummy-Secret-Value!")


def normalize_username(raw: str) -> str:
    cleaned = (raw or "").strip().lower()
    if not USERNAME_RE.fullmatch(cleaned):
        raise HTTPException(
            status_code=400,
            detail="نام کاربری باید بین ۳ تا ۳۲ کاراکتر و فقط شامل حروف انگلیسی، اعداد، نقطه، خط تیره یا آندرلاین باشد.",
        )
    return cleaned


def validate_password_strength(password: str, username: str | None = None) -> str:
    if not password or len(password) < 8:
        raise HTTPException(status_code=400, detail="رمز عبور باید حداقل ۸ کاراکتر باشد.")
    if len(password) > 128:
        raise HTTPException(status_code=400, detail="رمز عبور نباید بیشتر از ۱۲۸ کاراکتر باشد.")
    lower_pw = password.strip().lower()
    if username and lower_pw == username.strip().lower():
        raise HTTPException(status_code=400, detail="رمز عبور نمی‌تواند با نام کاربری یکسان باشد.")
    if lower_pw in COMMON_WEAK_PASSWORDS:
        raise HTTPException(status_code=400, detail="این رمز عبور بسیار ساده است. لطفاً رمز قوی‌تری انتخاب کنید.")
    return password


def get_client_ip(request: Request) -> str:
    peer_ip = request.client.host if request.client else "unknown"
    try:
        ip_obj = ipaddress.ip_address(peer_ip)
        is_trusted_proxy = ip_obj.is_private or ip_obj.is_loopback
    except ValueError:
        is_trusted_proxy = False

    if is_trusted_proxy:
        real_ip = (request.headers.get("x-real-ip") or "").strip()
        if real_ip:
            return real_ip[:64]
        xff = (request.headers.get("x-forwarded-for") or "").strip()
        if xff:
            return xff.split(",")[0].strip()[:64]
    return peer_ip[:64]


def create_access_token(user: models.User) -> str:
    now = int(time.time())
    payload = {
        "uid": user.id,
        "sub": user.username,
        "role": user.role,
        "ver": user.token_version,
        "jti": secrets.token_hex(8),
        "iat": now,
        "exp": now + TOKEN_EXPIRE_DAYS * 86400,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(APP_SECRET_KEY.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict | None:
    try:
        parts = token.split(".")
        if len(parts) != 2:
            return None
        payload_b64, sig_b64 = parts
        expected_sig = hmac.new(
            APP_SECRET_KEY.encode("utf-8"),
            payload_b64.encode("ascii"),
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if not payload.get("uid") or not payload.get("sub") or payload.get("ver") is None:
            return None
        return payload
    except Exception:
        return None


def require_auth(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    token: str | None = Query(None),
    db: Session = Depends(get_db),
) -> models.User:
    raw_token = credentials.credentials if credentials else token
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="لطفاً وارد حساب کاربری شوید.",
        )
    payload = decode_access_token(raw_token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست شما منقضی شده یا نامعتبر است. دوباره وارد شوید.",
        )
    user = (
        db.query(models.User)
        .filter(
            models.User.id == int(payload["uid"]),
            models.User.username == str(payload["sub"]),
        )
        .first()
    )
    if not user or not user.is_active or user.token_version != int(payload["ver"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="نشست شما باطل شده یا حساب کاربری غیرفعال است.",
        )
    return user


def require_admin(current_user: models.User = Depends(require_auth)) -> models.User:
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این بخش فقط برای مدیر سیستم (ادمین) مجاز است.",
        )
    return current_user


def assert_business_access(biz: models.Business | None, current_user: models.User) -> models.Business:
    if not biz:
        raise HTTPException(status_code=404, detail="مشتری پیدا نشد.")
    # سرنخ‌های مخزن/بایگانی و مخاطبین گوشی مشترک (owner_id IS NULL) برای همه کارشناسان قابل مشاهده است
    if biz.stage in ("pool", "phonebook") and biz.owner_id is None:
        return biz
    if current_user.role != "admin" and biz.owner_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما اجازه دسترسی به این مشتری را ندارید.",
        )
    return biz


def scope_business_query(
    query,
    current_user: models.User,
    owner_filter: int | None = None,
    scope: str | None = None,
    stage: str | None = "active",
):
    if stage:
        query = query.filter(models.Business.stage == stage)
    if current_user.role != "admin":
        return query.filter(models.Business.owner_id == current_user.id)
    if owner_filter is not None:
        return query.filter(models.Business.owner_id == owner_filter)
    if scope == "all":
        return query
    return query.filter(models.Business.owner_id == current_user.id)


def check_login_rate_limit(db: Session, ip_address: str, user: models.User | None) -> None:
    now = datetime.now(timezone.utc)
    ip_row = db.query(models.LoginRateLimit).filter(models.LoginRateLimit.ip_address == ip_address).first()
    if ip_row and ip_row.blocked_until and ip_row.blocked_until > now:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="تعداد تلاش‌های ناموفق از این آی‌پی بیش از حد مجاز بوده است. لطفاً چند دقیقه دیگر تلاش کنید.",
        )
    if user and user.locked_until and user.locked_until > now:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="این حساب کاربری به دلیل تلاش‌های ناموفق موقتاً قفل شده است. چند دقیقه دیگر امتحان کنید.",
        )


def record_failed_login(db: Session, ip_address: str, user: models.User | None) -> None:
    now = datetime.now(timezone.utc)
    ip_row = db.query(models.LoginRateLimit).filter(models.LoginRateLimit.ip_address == ip_address).first()
    if not ip_row:
        ip_row = models.LoginRateLimit(
            ip_address=ip_address,
            failed_count=1,
            window_started_at=now,
        )
        db.add(ip_row)
    else:
        if ip_row.window_started_at + timedelta(minutes=IP_WINDOW_MINUTES) < now:
            ip_row.failed_count = 1
            ip_row.window_started_at = now
            ip_row.blocked_until = None
        else:
            ip_row.failed_count += 1
        if ip_row.failed_count >= IP_MAX_FAILS:
            ip_row.blocked_until = now + timedelta(minutes=IP_WINDOW_MINUTES)

    if user:
        user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        if user.failed_login_attempts >= USER_MAX_FAILS:
            user.locked_until = now + timedelta(minutes=USER_LOCK_MINUTES)

    db.commit()


def clear_login_failures(db: Session, ip_address: str, user: models.User) -> None:
    now = datetime.now(timezone.utc)
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    ip_row = db.query(models.LoginRateLimit).filter(models.LoginRateLimit.ip_address == ip_address).first()
    if ip_row:
        db.delete(ip_row)
    db.commit()


def verify_user_login(db: Session, username: str, password: str, ip_address: str) -> models.User:
    cleaned_username = (username or "").strip().lower()
    user = db.query(models.User).filter(models.User.username == cleaned_username).first()

    check_login_rate_limit(db, ip_address, user)

    if not user:
        verify_password(password or "", _DUMMY_PASSWORD_HASH)
        record_failed_login(db, ip_address, None)
        write_audit_log(db, action="login_failed", username=cleaned_username[:50], detail="کاربر نامعتبر", ip_address=ip_address)
        raise HTTPException(status_code=401, detail="نام کاربری یا رمز عبور اشتباه است.")

    if not verify_password(password or "", user.password_hash):
        record_failed_login(db, ip_address, user)
        write_audit_log(db, action="login_failed", user=user, detail="رمز عبور اشتباه", ip_address=ip_address)
        raise HTTPException(status_code=401, detail="نام کاربری یا رمز عبور اشتباه است.")

    if not user.is_active:
        write_audit_log(db, action="login_blocked_inactive", user=user, detail="ورود با حساب غیرفعال", ip_address=ip_address)
        raise HTTPException(status_code=403, detail="این حساب کاربری توسط مدیر غیرفعال شده است.")

    clear_login_failures(db, ip_address, user)
    write_audit_log(db, action="login_success", user=user, detail="ورود موفق به سیستم", ip_address=ip_address)
    return user


def write_audit_log(
    db: Session,
    action: str,
    user: models.User | None = None,
    username: str | None = None,
    detail: str | None = None,
    ip_address: str | None = None,
) -> None:
    entry = models.AuditLog(
        user_id=user.id if user else None,
        username=(user.username if user else username) or None,
        action=action[:64],
        detail=detail[:490] if detail else None,
        ip_address=ip_address[:64] if ip_address else None,
    )
    db.add(entry)
    db.commit()


def bootstrap_admin_user(db: Session) -> None:
    admin_username = (APP_USERNAME or "admin").strip().lower() or "admin"
    existing = db.query(models.User).filter(models.User.username == admin_username).first()
    if not existing:
        admin = models.User(
            username=admin_username,
            full_name="مدیر سیستم",
            password_hash=hash_password(APP_PASSWORD),
            role="admin",
            is_active=True,
            token_version=1,
        )
        db.add(admin)
        db.commit()
    else:
        changed = False
        if existing.role != "admin":
            existing.role = "admin"
            changed = True
        if not existing.is_active:
            existing.is_active = True
            changed = True
        if changed:
            db.commit()
