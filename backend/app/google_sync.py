import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlencode, urlparse

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from . import models
from .database import SessionLocal
from .utils import (
    canonicalize_iran_phone,
    format_google_contact_name,
    phone_lookup_variants,
)

APP_SECRET_KEY = os.getenv("APP_SECRET_KEY", "replace-this-with-a-long-random-secret")

GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v2/userinfo"
GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke"
PEOPLE_BASE = "https://people.googleapis.com/v1"

GOOGLE_SCOPES = "https://www.googleapis.com/auth/contacts https://www.googleapis.com/auth/userinfo.email"
CRM_GROUP_NAME = "BlackBook CRM"


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_oauth_state(user_id: int) -> str:
    payload = {
        "uid": int(user_id),
        "iat": int(time.time()),
        "nonce": secrets.token_hex(8),
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(APP_SECRET_KEY.encode("utf-8"), payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_oauth_state(state: str, max_age_seconds: int = 900) -> int | None:
    try:
        parts = state.split(".")
        if len(parts) != 2:
            return None
        payload_b64, sig_b64 = parts
        expected = hmac.new(
            APP_SECRET_KEY.encode("utf-8"),
            payload_b64.encode("ascii"),
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(_b64url_encode(expected), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(time.time()) - int(payload.get("iat", 0)) > max_age_seconds:
            return None
        return int(payload["uid"])
    except Exception:
        return None


def extract_auth_code(raw_input: str) -> str:
    cleaned = (raw_input or "").strip()
    if cleaned.startswith("http://") or cleaned.startswith("https://"):
        parsed = urlparse(cleaned)
        qs = parse_qs(parsed.query)
        code_list = qs.get("code")
        if code_list:
            return code_list[0].strip()
    return cleaned


def get_or_create_integration(db: Session) -> models.GoogleIntegration:
    row = db.query(models.GoogleIntegration).order_by(models.GoogleIntegration.id.asc()).first()
    if not row:
        row = models.GoogleIntegration(is_active=False)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def is_google_sync_active(integration: models.GoogleIntegration | None) -> bool:
    return bool(
        integration
        and integration.is_active
        and integration.client_id
        and integration.client_secret
        and integration.refresh_token
    )


def build_google_auth_url(integration: models.GoogleIntegration, admin_user_id: int) -> str:
    if not integration.client_id or not integration.redirect_uri:
        raise HTTPException(
            status_code=400,
            detail="ابتدا Client ID، Client Secret و Redirect URI را ذخیره کنید.",
        )
    params = {
        "client_id": integration.client_id,
        "redirect_uri": integration.redirect_uri,
        "response_type": "code",
        "scope": GOOGLE_SCOPES,
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": create_oauth_state(admin_user_id),
    }
    return f"{GOOGLE_AUTH_ENDPOINT}?{urlencode(params)}"


def format_phone_for_google(raw_phone: str | None) -> str:
    canon = canonicalize_iran_phone(raw_phone)
    if not canon:
        return (raw_phone or "").strip()
    if canon.startswith("98") and len(canon) >= 11:
        return f"+{canon}"
    return canon


def _extract_person_fields(person: dict) -> tuple[str | None, str | None, str | None, str | None]:
    names = person.get("names") or []
    display_name = None
    for n in names:
        if n.get("displayName"):
            display_name = str(n["displayName"]).strip()[:255]
            break

    orgs = person.get("organizations") or []
    organization = None
    for o in orgs:
        if o.get("name"):
            organization = str(o["name"]).strip()[:255]
            break

    phones = person.get("phoneNumbers") or []
    raw_list = []
    canon_candidates = []
    for p in phones:
        val = (p.get("value") or p.get("canonicalForm") or "").strip()
        if not val:
            continue
        raw_list.append(val)
        canon = canonicalize_iran_phone(val)
        if canon:
            canon_candidates.append(canon)

    raw_phone = " / ".join(raw_list)[:120] if raw_list else None
    normalized_phone = None
    for c in canon_candidates:
        if c.startswith("989") and len(c) == 12:
            normalized_phone = c
            break
    if not normalized_phone and canon_candidates:
        normalized_phone = canon_candidates[0]

    return display_name, raw_phone, normalized_phone, organization


def _upsert_cache_entry(
    db: Session,
    resource_name: str,
    display_name: str | None,
    raw_phone: str | None,
    normalized_phone: str | None,
    organization: str | None,
) -> models.GoogleContactCache:
    existing = (
        db.query(models.GoogleContactCache)
        .filter(models.GoogleContactCache.resource_name == resource_name)
        .first()
    )
    if existing:
        existing.display_name = display_name
        existing.raw_phone = raw_phone
        existing.normalized_phone = normalized_phone
        existing.organization = organization
        return existing

    row = models.GoogleContactCache(
        resource_name=resource_name,
        display_name=display_name,
        raw_phone=raw_phone,
        normalized_phone=normalized_phone,
        organization=organization,
    )
    db.add(row)
    return row


def exchange_code_and_connect(
    db: Session,
    integration: models.GoogleIntegration,
    code_or_url: str,
    connected_by_user_id: int | None = None,
) -> models.GoogleIntegration:
    code = extract_auth_code(code_or_url)
    if not code:
        raise HTTPException(status_code=400, detail="کد تایید گوگل ارسال نشده است.")
    if not integration.client_id or not integration.client_secret or not integration.redirect_uri:
        raise HTTPException(status_code=400, detail="تنظیمات Client ID و Client Secret کامل نیست.")

    with httpx.Client(timeout=20.0) as client:
        token_resp = client.post(
            GOOGLE_TOKEN_ENDPOINT,
            data={
                "code": code,
                "client_id": integration.client_id,
                "client_secret": integration.client_secret,
                "redirect_uri": integration.redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise HTTPException(
                status_code=400,
                detail=f"خطا در دریافت توکن از گوگل: {token_resp.text[:250]}",
            )
        token_data = token_resp.json()
        access_token = token_data.get("access_token")
        refresh_token = token_data.get("refresh_token") or integration.refresh_token
        expires_in = int(token_data.get("expires_in", 3600))
        if not access_token or not refresh_token:
            raise HTTPException(
                status_code=400,
                detail="گوگل Refresh Token برنگرداند. لطفاً دوباره اتصال را تایید کنید.",
            )

        email = integration.account_email
        ui_resp = client.get(
            GOOGLE_USERINFO_ENDPOINT,
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if ui_resp.status_code == 200:
            email = ui_resp.json().get("email") or email

        group_res = ensure_crm_contact_group(client, access_token, integration.contact_group_resource)

    integration.access_token = access_token
    integration.refresh_token = refresh_token
    integration.token_expiry = datetime.now(timezone.utc) + timedelta(seconds=expires_in)
    integration.account_email = email
    integration.contact_group_resource = group_res
    integration.connected_by_user_id = connected_by_user_id
    integration.is_active = True
    integration.sync_token = None
    db.commit()
    db.refresh(integration)
    return integration


def ensure_crm_contact_group(
    client: httpx.Client,
    access_token: str,
    existing_resource: str | None = None,
) -> str | None:
    headers = {"Authorization": f"Bearer {access_token}"}
    try:
        resp = client.get(f"{PEOPLE_BASE}/contactGroups?pageSize=100", headers=headers)
        if resp.status_code == 200:
            groups = resp.json().get("contactGroups") or []
            for g in groups:
                if existing_resource and g.get("resourceName") == existing_resource:
                    return existing_resource
                if g.get("groupType") == "USER_CONTACT_GROUP" and (g.get("name") or "").strip() == CRM_GROUP_NAME:
                    return g.get("resourceName")

        create_resp = client.post(
            f"{PEOPLE_BASE}/contactGroups",
            headers=headers,
            json={"contactGroup": {"name": CRM_GROUP_NAME}},
        )
        if create_resp.status_code in (200, 201):
            return create_resp.json().get("resourceName")
    except Exception:
        pass
    return existing_resource


def get_valid_access_token(db: Session, integration: models.GoogleIntegration, client: httpx.Client) -> str:
    if not is_google_sync_active(integration):
        raise RuntimeError("Google integration is not active.")

    now = datetime.now(timezone.utc)
    if integration.access_token and integration.token_expiry:
        expiry = integration.token_expiry
        if expiry.tzinfo is None:
            expiry = expiry.replace(tzinfo=timezone.utc)
        if expiry > now + timedelta(seconds=120):
            return integration.access_token

    resp = client.post(
        GOOGLE_TOKEN_ENDPOINT,
        data={
            "client_id": integration.client_id,
            "client_secret": integration.client_secret,
            "refresh_token": integration.refresh_token,
            "grant_type": "refresh_token",
        },
    )
    if resp.status_code != 200:
        raise RuntimeError(f"Google token refresh failed: {resp.status_code} {resp.text[:200]}")
    data = resp.json()
    integration.access_token = data["access_token"]
    integration.token_expiry = now + timedelta(seconds=int(data.get("expires_in", 3600)))
    db.commit()
    return integration.access_token


def sync_google_contacts_cache(db: Session) -> dict:
    integration = get_or_create_integration(db)
    if not is_google_sync_active(integration):
        raise HTTPException(status_code=400, detail="اتصال گوگل شرکت فعال نیست.")

    with httpx.Client(timeout=30.0) as client:
        access_token = get_valid_access_token(db, integration, client)
        headers = {"Authorization": f"Bearer {access_token}"}

        def run_fetch(use_sync_token: str | None) -> tuple[bool, int]:
            is_incremental = bool(use_sync_token)
            page_token = None
            next_sync_token = None
            seen_resources: set[str] = set()
            processed = 0

            while True:
                params = {
                    "personFields": "names,phoneNumbers,organizations,metadata",
                    "pageSize": 1000,
                    "requestSyncToken": "true",
                }
                if use_sync_token:
                    params["syncToken"] = use_sync_token
                if page_token:
                    params["pageToken"] = page_token

                resp = client.get(f"{PEOPLE_BASE}/people/me/connections", headers=headers, params=params)
                if resp.status_code == 410 or (resp.status_code == 400 and use_sync_token):
                    return False, 0
                if resp.status_code != 200:
                    raise HTTPException(
                        status_code=502,
                        detail=f"خطا در دریافت مخاطبین از گوگل: {resp.text[:220]}",
                    )

                body = resp.json()
                for person in body.get("connections") or []:
                    res_name = person.get("resourceName")
                    if not res_name:
                        continue
                    deleted = bool((person.get("metadata") or {}).get("deleted"))
                    if deleted:
                        db.query(models.GoogleContactCache).filter(
                            models.GoogleContactCache.resource_name == res_name
                        ).delete()
                        processed += 1
                        continue

                    seen_resources.add(res_name)
                    display_name, raw_phone, norm_phone, org = _extract_person_fields(person)
                    if raw_phone or display_name:
                        _upsert_cache_entry(db, res_name, display_name, raw_phone, norm_phone, org)
                        processed += 1

                page_token = body.get("nextPageToken")
                if body.get("nextSyncToken"):
                    next_sync_token = body["nextSyncToken"]
                if not page_token:
                    break

            if not is_incremental and seen_resources:
                db.query(models.GoogleContactCache).filter(
                    ~models.GoogleContactCache.resource_name.in_(seen_resources)
                ).delete(synchronize_session=False)

            if next_sync_token:
                integration.sync_token = next_sync_token
            integration.last_synced_at = datetime.now(timezone.utc)
            db.commit()
            return True, processed

        ok, count = run_fetch(integration.sync_token)
        if not ok:
            integration.sync_token = None
            db.commit()
            _, count = run_fetch(None)

    total_cached = db.query(models.GoogleContactCache).count()
    return {"synced_events": count, "total_cached": total_cached}


def find_google_match_by_phone(
    db: Session,
    raw_phone: str | None,
    allow_live_search: bool = False,
) -> models.GoogleContactCache | None:
    canon = canonicalize_iran_phone(raw_phone)
    variants = phone_lookup_variants(raw_phone)
    if not canon and not variants:
        return None

    lookup_set = list({*(variants or []), *([canon] if canon else [])})
    cached = (
        db.query(models.GoogleContactCache)
        .filter(models.GoogleContactCache.normalized_phone.in_(lookup_set))
        .first()
    )
    if cached or not allow_live_search:
        return cached

    integration = get_or_create_integration(db)
    if not is_google_sync_active(integration):
        return None

    try:
        with httpx.Client(timeout=15.0) as client:
            access_token = get_valid_access_token(db, integration, client)
            headers = {"Authorization": f"Bearer {access_token}"}
            for q_term in lookup_set[:2]:
                resp = client.get(
                    f"{PEOPLE_BASE}/people:searchContacts",
                    headers=headers,
                    params={
                        "query": q_term,
                        "readMask": "names,phoneNumbers,organizations",
                        "pageSize": 10,
                    },
                )
                if resp.status_code != 200:
                    continue
                for item in resp.json().get("results") or []:
                    person = item.get("person") or {}
                    res_name = person.get("resourceName")
                    if not res_name:
                        continue
                    display_name, raw_p, norm_p, org = _extract_person_fields(person)
                    if norm_p in lookup_set:
                        entry = _upsert_cache_entry(db, res_name, display_name, raw_p, norm_p, org)
                        db.commit()
                        db.refresh(entry)
                        return entry
    except Exception:
        return None
    return None


def _get_owner_suffix(db: Session, user_id: int | None) -> str | None:
    if not user_id:
        return None
    user = db.query(models.User).filter(models.User.id == user_id).first()
    return user.contact_suffix if user else None


def _build_people_payload(
    formatted_name: str,
    raw_phone: str,
    business_name: str | None,
    group_resource: str | None = None,
    is_mobile: bool = True,
) -> dict:
    payload: dict = {
        "names": [{"givenName": formatted_name}],
        "phoneNumbers": [
            {
                "value": format_phone_for_google(raw_phone),
                "type": "mobile" if is_mobile else "work",
            }
        ],
    }
    if business_name and business_name.strip():
        payload["organizations"] = [{"name": business_name.strip()[:200]}]
    if group_resource:
        payload["memberships"] = [{"contactGroupMembership": {"contactGroupResourceName": group_resource}}]
    return payload


def sync_record_to_google(
    db: Session,
    record: models.Business | models.Contact,
    raw_phone: str | None,
    business_name: str | None,
    contact_name: str | None,
    owner_user_id: int | None,
) -> str:
    integration = get_or_create_integration(db)
    if not is_google_sync_active(integration):
        return "inactive"

    canon = canonicalize_iran_phone(raw_phone)
    if not canon:
        return "no_phone"

    suffix = _get_owner_suffix(db, owner_user_id)
    formatted_name = format_google_contact_name(business_name, contact_name, suffix)
    is_mobile = canon.startswith("989") and len(canon) == 12

    try:
        with httpx.Client(timeout=20.0) as client:
            access_token = get_valid_access_token(db, integration, client)
            headers = {"Authorization": f"Bearer {access_token}"}

            # اگر قبلاً توسط CRM ساخته شده، آپدیتش کن
            if record.google_resource_name and record.google_created_by_crm:
                etag = record.google_etag
                if not etag:
                    get_resp = client.get(
                        f"{PEOPLE_BASE}/{record.google_resource_name}",
                        headers=headers,
                        params={"personFields": "names,phoneNumbers,organizations"},
                    )
                    if get_resp.status_code == 200:
                        etag = get_resp.json().get("etag")
                    elif get_resp.status_code == 404:
                        record.google_resource_name = None
                        record.google_etag = None
                        record.google_created_by_crm = False
                        record.google_sync_status = "none"
                        db.commit()

                if record.google_resource_name:
                    patch_payload = _build_people_payload(formatted_name, raw_phone, business_name, None, is_mobile)
                    if etag:
                        patch_payload["etag"] = etag
                    upd_resp = client.patch(
                        f"{PEOPLE_BASE}/{record.google_resource_name}:updateContact",
                        headers=headers,
                        params={"updatePersonFields": "names,phoneNumbers,organizations"},
                        json=patch_payload,
                    )
                    if upd_resp.status_code in (400, 412):
                        refetch = client.get(
                            f"{PEOPLE_BASE}/{record.google_resource_name}",
                            headers=headers,
                            params={"personFields": "names,phoneNumbers,organizations"},
                        )
                        if refetch.status_code == 200:
                            patch_payload["etag"] = refetch.json().get("etag")
                            upd_resp = client.patch(
                                f"{PEOPLE_BASE}/{record.google_resource_name}:updateContact",
                                headers=headers,
                                params={"updatePersonFields": "names,phoneNumbers,organizations"},
                                json=patch_payload,
                            )
                    if upd_resp.status_code == 200:
                        person = upd_resp.json()
                        record.google_etag = person.get("etag")
                        record.google_sync_status = "synced"
                        _upsert_cache_entry(
                            db,
                            record.google_resource_name,
                            formatted_name,
                            format_phone_for_google(raw_phone),
                            canon,
                            business_name,
                        )
                        db.commit()
                        return "synced"

            # بررسی وجود شماره در مخاطبین فعلی دفتر قبل از ساخت مخاطب جدید
            existing = find_google_match_by_phone(db, raw_phone, allow_live_search=True)
            if existing and not record.google_created_by_crm:
                record.google_resource_name = existing.resource_name
                record.google_etag = None
                record.google_created_by_crm = False
                record.google_sync_status = "linked_existing"
                db.commit()
                return "linked_existing"

            if not integration.contact_group_resource:
                integration.contact_group_resource = ensure_crm_contact_group(client, access_token, None)
                db.commit()

            create_payload = _build_people_payload(
                formatted_name,
                raw_phone,
                business_name,
                integration.contact_group_resource,
                is_mobile,
            )
            create_resp = client.post(
                f"{PEOPLE_BASE}/people:createContact",
                headers=headers,
                json=create_payload,
            )
            if create_resp.status_code not in (200, 201):
                record.google_sync_status = "error"
                db.commit()
                return "error"

            created = create_resp.json()
            res_name = created.get("resourceName")
            record.google_resource_name = res_name
            record.google_etag = created.get("etag")
            record.google_created_by_crm = True
            record.google_sync_status = "synced"
            if res_name:
                _upsert_cache_entry(
                    db,
                    res_name,
                    formatted_name,
                    format_phone_for_google(raw_phone),
                    canon,
                    business_name,
                )
            db.commit()
            return "synced"
    except Exception:
        record.google_sync_status = "error"
        db.commit()
        return "error"


def delete_google_resource(db: Session, resource_name: str) -> bool:
    integration = get_or_create_integration(db)
    if not is_google_sync_active(integration) or not resource_name:
        return False
    try:
        with httpx.Client(timeout=15.0) as client:
            access_token = get_valid_access_token(db, integration, client)
            resp = client.delete(
                f"{PEOPLE_BASE}/{resource_name}:deleteContact",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if resp.status_code in (200, 204, 404):
                db.query(models.GoogleContactCache).filter(
                    models.GoogleContactCache.resource_name == resource_name
                ).delete()
                db.commit()
                return True
    except Exception:
        return False
    return False


def disconnect_google_integration(db: Session) -> None:
    integration = get_or_create_integration(db)
    token_to_revoke = integration.refresh_token or integration.access_token
    if token_to_revoke:
        try:
            with httpx.Client(timeout=10.0) as client:
                client.post(GOOGLE_REVOKE_ENDPOINT, data={"token": token_to_revoke})
        except Exception:
            pass

    integration.access_token = None
    integration.refresh_token = None
    integration.token_expiry = None
    integration.sync_token = None
    integration.account_email = None
    integration.contact_group_resource = None
    integration.last_synced_at = None
    integration.is_active = False
    db.commit()


# ==================== BACKGROUND TASK WRAPPERS ====================

def bg_initial_google_sync() -> None:
    with SessionLocal() as db:
        try:
            sync_google_contacts_cache(db)
        except Exception:
            pass


def bg_sync_business_to_google(business_id: int) -> None:
    with SessionLocal() as db:
        try:
            biz = db.query(models.Business).filter(models.Business.id == business_id).first()
            if not biz or not biz.phone_normalized:
                return
            first_contact = (
                db.query(models.Contact)
                .filter(models.Contact.business_id == biz.id)
                .order_by(models.Contact.id.asc())
                .first()
            )
            sync_record_to_google(
                db=db,
                record=biz,
                raw_phone=biz.phone_normalized,
                business_name=biz.name,
                contact_name=first_contact.full_name if first_contact else None,
                owner_user_id=biz.owner_id or biz.created_by_id,
            )
        except Exception:
            pass


def bg_sync_contact_to_google(contact_id: int) -> None:
    with SessionLocal() as db:
        try:
            contact = db.query(models.Contact).filter(models.Contact.id == contact_id).first()
            if not contact or not contact.mobile_normalized:
                return
            biz = db.query(models.Business).filter(models.Business.id == contact.business_id).first()
            if not biz:
                return
            sync_record_to_google(
                db=db,
                record=contact,
                raw_phone=contact.mobile_normalized,
                business_name=biz.name,
                contact_name=contact.full_name,
                owner_user_id=biz.owner_id or biz.created_by_id,
            )
        except Exception:
            pass


def bg_sync_business_bulk(business_ids: list[int]) -> None:
    for bid in business_ids:
        bg_sync_business_to_google(bid)


def bg_delete_google_resources(resource_names: list[str]) -> None:
    if not resource_names:
        return
    with SessionLocal() as db:
        for res_name in resource_names:
            delete_google_resource(db, res_name)


def bg_cleanup_irrelevant_business(business_id: int) -> None:
    with SessionLocal() as db:
        try:
            biz = db.query(models.Business).filter(models.Business.id == business_id).first()
            if not biz:
                return
            if biz.google_resource_name and biz.google_created_by_crm:
                if delete_google_resource(db, biz.google_resource_name):
                    biz.google_resource_name = None
                    biz.google_etag = None
                    biz.google_created_by_crm = False
                    biz.google_sync_status = "none"

            contacts = db.query(models.Contact).filter(models.Contact.business_id == business_id).all()
            for c in contacts:
                if c.google_resource_name and c.google_created_by_crm:
                    if delete_google_resource(db, c.google_resource_name):
                        c.google_resource_name = None
                        c.google_etag = None
                        c.google_created_by_crm = False
                        c.google_sync_status = "none"
            db.commit()
        except Exception:
            pass
