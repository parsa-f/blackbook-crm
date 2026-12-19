import json
import os
import re
import urllib.request
import urllib.error
from datetime import datetime, timezone, timedelta
from sqlalchemy import or_, and_
from sqlalchemy.orm import Session

from . import models
from .utils import extract_iran_phones, escape_like, PERSIAN_ARABIC_TO_EN

TEHRAN_TZ = timezone(timedelta(hours=3, minutes=30))

PERSIAN_NUM_WORDS = {
    "یک": 1, "یه": 1,
    "دو": 2,
    "سه": 3,
    "چهار": 4,
    "پنج": 5,
    "شش": 6, "شیش": 6,
    "هفت": 7,
    "هشت": 8,
    "نه": 9,
    "ده": 10,
    "یازده": 11,
    "دوازده": 12,
    "پانزده": 15,
    "بیست": 20,
    "سی": 30,
}

# Python weekday(): Monday=0 ... Sunday=6
WEEKDAY_MAP = {
    "دوشنبه": 0,
    "دو شنبه": 0,
    "سه‌شنبه": 1,
    "سه شنبه": 1,
    "چهارشنبه": 2,
    "چهار شنبه": 2,
    "پنج‌شنبه": 3,
    "پنجشنبه": 3,
    "پنج شنبه": 3,
    "جمعه": 4,
    "شنبه": 5,
    "یکشنبه": 6,
    "یک‌شنبه": 6,
    "یک شنبه": 6,
}

TEHRAN_DISTRICTS = [
    "سعدی", "لاله‌زار", "لاله زار", "شادآباد", "شاد آباد", "پامنار",
    "امیرآباد", "تهرانپارس", "اتحاد", "آزادی", "جمهوری", "مولوی",
    "شوش", "خاوران", "فتح", "جاده مخصوص", "فردوسی", "ولیعصر", "ونک", "میدان امام",
]

IRAN_CITIES = [
    "تهران", "کرج", "اصفهان", "شیراز", "مشهد", "تبریز", "ارومیه",
    "رشت", "ساری", "بابل", "آمل", "اهواز", "قم", "قزوین", "همدان",
    "سنندج", "کرمانشاه", "بوکان", "مهاباد", "خوی", "پیرانشهر",
    "میاندوآب", "یزد", "کرمان", "بندرعباس", "بوشهر", "زنجان", "اردبیل", "گرگان",
]

DOMAIN_TAG_LEXICON = [
    # Products
    (["پمپ", "پمپ آب", "الکتروپمپ"], "پمپ", "product", "#3b82f6"),
    (["موتوربرق", "موتور برق"], "موتوربرق", "product", "#3b82f6"),
    (["دیزل ژنراتور", "ژنراتور"], "دیزل ژنراتور", "product", "#3b82f6"),
    (["کفکش", "کف‌کش", "لجن‌کش", "لجن کش"], "کفکش", "product", "#06b6d4"),
    (["بوستر پمپ", "بوستر"], "بوستر پمپ", "product", "#3b82f6"),
    (["استخر", "استخری"], "تجهیزات استخر", "product", "#06b6d4"),
    (["سونا", "جکوزی"], "سونا و جکوزی", "product", "#06b6d4"),
    (["موتورخانه", "دیگ", "مشعل", "شوفاژ"], "موتورخانه", "product", "#3b82f6"),
    (["تصفیه", "فیلتر شنی", "کلرزن"], "تصفیه آب", "product", "#06b6d4"),
    (["ادوات کشاورزی", "کشاورزی"], "ادوات کشاورزی", "product", "#3b82f6"),
    (["ابزار", "ابزارآلات"], "ابزارآلات", "product", "#3b82f6"),
    # Roles
    (["عمده‌فروش", "عمده فروش", "عمده", "پخش"], "عمده‌فروش", "role", "#10b981"),
    (["همکار"], "همکار", "role", "#10b981"),
    (["پیمانکار", "پیمانکاری"], "پیمانکار", "role", "#10b981"),
    (["خرده‌فروش", "خرده فروش", "مغازه‌دار"], "خرده‌فروش", "role", "#10b981"),
    (["تاسیساتی", "مجری"], "مجری تاسیسات", "role", "#10b981"),
    (["نماینده", "نمایندگی"], "نمایندگی", "role", "#10b981"),
    # Vibe / Financial
    (["خوش‌برخورد", "خوش برخورد", "پایه", "مودب", "خوش‌اخلاق", "عالی بود"], "خوش‌برخورد", "vibe", "#f59e0b"),
    (["چکی", "چک"], "چکی‌کار", "vibe", "#8b5cf6"),
    (["نقدی", "نقد"], "نقدی‌کار", "vibe", "#10b981"),
    (["حساس به قیمت", "قیمت براش مهمه", "دنبال ارزون"], "حساس‌به‌قیمت", "vibe", "#ef4444"),
    (["پیگیر", "مشتاق", "جدی بود"], "پیگیر", "vibe", "#f59e0b"),
]

HONORIFICS = ["آقای", "خانم", "مهندس", "دکتر", "حاج آقا", "حاج", "استاد"]
PERSON_STOP_WORDS = {
    "از", "در", "به", "با", "که", "هم", "بود", "گفت", "فرمود", "میگه",
    "کار", "پمپ", "موتور", "موتوربرق", "تلفن", "شماره", "سعدی", "لاله‌زار",
    "تهران", "ارومیه", "فروشگاه", "شرکت", "بازرگانی", "صحبت", "تماس", "زنگ",
    "فردا", "پس‌فردا", "شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه",
    "آدم", "خیلی", "روی", "برای", "واسه", "این", "اون", "مغازه", "استخر", "سونا",
    "مسئول", "مدیر", "مالک", "فروشنده",
}

BUSINESS_NAME_STOP_WORDS = {
    "از", "در", "به", "با", "که", "هم", "بود", "گفت", "فرمود", "میگه",
    "صحبت", "تماس", "زنگ", "فردا", "پس‌فردا", "آدم", "خیلی", "روی", "برای", "واسه",
    "آقای", "خانم", "مهندس", "دکتر", "حاج", "استاد", "مسئول", "مدیر", "مالک",
}

ROLE_KEYWORDS = [
    ("مسئول خرید", "مسئول خرید"),
    ("تدارکات", "مسئول تدارکات"),
    ("مدیر فروش", "مدیر فروش"),
    ("مدیر عامل", "مدیرعامل"),
    ("مدیرعامل", "مدیرعامل"),
    ("مالک", "مالک"),
    ("صاحب مغازه", "مالک"),
    ("فروشنده", "فروشنده"),
    ("انباردار", "انباردار"),
]


def _parse_number_token(token: str) -> int | None:
    t = token.translate(PERSIAN_ARABIC_TO_EN).strip()
    if t.isdigit():
        return int(t)
    return PERSIAN_NUM_WORDS.get(t)


def _extract_time_of_day(text: str) -> tuple[int, int]:
    """استخراج ساعت و دقیقه از متن؛ پیش‌فرض 10:00 صبح."""
    t = text.translate(PERSIAN_ARABIC_TO_EN)
    m = re.search(r"ساعت\s*(\d{1,2})(?:[:.](\d{2}))?", t)
    if m:
        hour = int(m.group(1))
        minute = int(m.group(2)) if m.group(2) else 0
        if ("بعدازظهر" in t or "بعد از ظهر" in t or "عصر" in t) and 1 <= hour <= 11:
            hour += 12
        elif 1 <= hour <= 7 and "صبح" not in t:
            hour += 12
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return hour, minute
    if "عصر" in t or "بعدازظهر" in t or "بعد از ظهر" in t:
        return 16, 0
    if "ظهر" in t:
        return 12, 30
    return 10, 0


def extract_persian_followup(text: str, now_utc: datetime | None = None) -> tuple[datetime | None, str | None]:
    """تشخیص تاریخ و ساعت یادآور از متن فارسی نسبت به زمان فعلی تهران."""
    now_utc = now_utc or datetime.now(timezone.utc)
    now_teh = now_utc.astimezone(TEHRAN_TZ)
    norm = text.translate(PERSIAN_ARABIC_TO_EN)
    hour, minute = _extract_time_of_day(norm)

    target_date = None
    label = None

    if re.search(r"پس[\s‌]*فردا", norm):
        target_date = (now_teh + timedelta(days=2)).date()
        label = "پس‌فردا"
    elif "فردا" in norm:
        target_date = (now_teh + timedelta(days=1)).date()
        label = "فردا"
    elif "امروز" in norm:
        target_date = now_teh.date()
        if hour <= now_teh.hour:
            hour = min(now_teh.hour + 2, 20)
        label = "امروز"

    if target_date is None:
        m_days = re.search(
            r"(\d+|یک|یه|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه|ده|پانزده|بیست|سی)\s*روز\s*(?:دیگه|دیگر|بعد|آینده)",
            norm,
        )
        if m_days:
            n = _parse_number_token(m_days.group(1))
            if n and 1 <= n <= 180:
                target_date = (now_teh + timedelta(days=n)).date()
                label = f"{n} روز دیگه"

    if target_date is None:
        m_weeks = re.search(r"(?:(\d+|یک|یه|دو|سه|چهار)\s*)?هفته\s*(?:دیگه|دیگر|بعد|آینده)", norm)
        if m_weeks:
            n = _parse_number_token(m_weeks.group(1)) if m_weeks.group(1) else 1
            n = n or 1
            target_date = (now_teh + timedelta(days=7 * n)).date()
            label = "هفته دیگه" if n == 1 else f"{n} هفته دیگه"

    if target_date is None and re.search(r"(?:یک|یه|1)?\s*ماه\s*(?:دیگه|دیگر|بعد|آینده)", norm):
        target_date = (now_teh + timedelta(days=30)).date()
        label = "ماه دیگه"

    if target_date is None:
        for w_name, w_idx in sorted(WEEKDAY_MAP.items(), key=lambda x: -len(x[0])):
            if w_name in norm:
                days_ahead = (w_idx - now_teh.weekday()) % 7
                if days_ahead == 0:
                    days_ahead = 7
                if "هفته دیگه" in norm or "هفته آینده" in norm:
                    if days_ahead < 7:
                        days_ahead += 7
                target_date = (now_teh + timedelta(days=days_ahead)).date()
                label = w_name
                break

    if target_date is None:
        return None, None

    dt_teh = datetime(
        target_date.year, target_date.month, target_date.day,
        hour, minute, 0, tzinfo=TEHRAN_TZ
    )
    full_label = f"{label} ساعت {hour:02d}:{minute:02d}"
    return dt_teh.astimezone(timezone.utc), full_label


def _extract_person_and_role(text: str) -> tuple[str | None, str | None]:
    person_name = None
    for hon in HONORIFICS:
        pattern = rf"(?:^|[\s،,.(])({re.escape(hon)})\s+([آ-ی]+)(?:\s+([آ-ی]+))?"
        m = re.search(pattern, text)
        if m:
            title = m.group(1)
            w1 = m.group(2)
            w2 = m.group(3)
            if w1 in PERSON_STOP_WORDS:
                continue
            parts = [title, w1]
            if w2 and w2 not in PERSON_STOP_WORDS and w2 not in TEHRAN_DISTRICTS and w2 not in IRAN_CITIES:
                parts.append(w2)
            person_name = " ".join(parts)
            break

    role = None
    for kw, role_label in ROLE_KEYWORDS:
        if kw in text:
            role = role_label
            break

    return person_name, role


def _extract_business_name(text: str) -> str | None:
    prefixes = ["فروشگاه", "بازرگانی", "شرکت", "تاسیسات", "مجموعه", "نمایشگاه", "کلینیک", "پخش"]
    for pref in prefixes:
        m = re.search(rf"({pref}\s+[آ-ی0-9‌]+(?:\s+[آ-ی0-9‌]+)?)", text)
        if m:
            candidate = m.group(1).strip()
            words = candidate.split()
            cleaned_words = [words[0]]
            for w in words[1:]:
                if w in BUSINESS_NAME_STOP_WORDS or w in TEHRAN_DISTRICTS or w in IRAN_CITIES:
                    break
                cleaned_words.append(w)
            if len(cleaned_words) >= 2:
                return " ".join(cleaned_words)
    return None


def _extract_location(text: str) -> tuple[str | None, str | None]:
    city = None
    district = None

    for d in TEHRAN_DISTRICTS:
        if d in text:
            district = d
            break

    for c in IRAN_CITIES:
        if c in text:
            city = c
            break

    if district and not city:
        city = "تهران"

    return city, district


def _infer_status(text: str, has_followup: bool) -> str:
    if any(k in text for k in ["جواب نداد", "برنداشت", "اشغال بود", "در دسترس نبود", "خاموش بود", "پاسخ نداد"]):
        return "no_answer"
    if any(k in text for k in ["نیاز نداره", "نیاز ندارد", "نمی‌خواد", "نمیخواد", "موجود داره", "کار نمی‌کنه", "کار نمیکنه"]):
        return "not_interested"
    if has_followup or any(k in text for k in ["پیگیری", "زنگ بزن", "بفرست", "ارسال", "خبر بده", "قرار شد", "لیست قیمت", "پیش‌فاکتور", "پیش فاکتور"]):
        return "followup"
    return "answered"


def _match_and_suggest_tags(text: str, db_tags: list) -> list[dict]:
    results = []
    seen_names = set()

    for t in db_tags:
        if t.name and t.name in text:
            results.append({
                "id": t.id,
                "name": t.name,
                "category": t.category,
                "color": t.color,
                "is_new": False,
            })
            seen_names.add(t.name)

    db_by_name = {t.name: t for t in db_tags}
    for keywords, tag_name, category, color in DOMAIN_TAG_LEXICON:
        if tag_name in seen_names:
            continue
        if any(kw in text for kw in keywords):
            existing = db_by_name.get(tag_name)
            if existing:
                results.append({
                    "id": existing.id,
                    "name": existing.name,
                    "category": existing.category,
                    "color": existing.color,
                    "is_new": False,
                })
            else:
                results.append({
                    "id": None,
                    "name": tag_name,
                    "category": category,
                    "color": color,
                    "is_new": True,
                })
            seen_names.add(tag_name)

    return results


def _optional_llm_enhance(text: str, base_result: dict, existing_tag_names: list[str], now_teh_iso: str) -> dict:
    api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY")
    if not api_key:
        base_result["engine"] = "پردازشگر هوشمند فارسی (آفلاین)"
        return base_result

    base_url = (os.getenv("LLM_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    model = os.getenv("LLM_MODEL") or "gpt-4o-mini"

    system_prompt = (
        "You are a Persian B2B sales CRM assistant. Extract structured entities from a messy Persian sales note. "
        f"Current Tehran time (ISO): {now_teh_iso}. "
        f"Existing tags in DB: {json.dumps(existing_tag_names, ensure_ascii=False)}. "
        "Return ONLY a JSON object with keys: "
        "business_name (string|null), contact_name (string|null), contact_role (string|null), "
        "city (string|null), district (string|null), status ('answered'|'followup'|'no_answer'|'not_interested'), "
        "summary (clean concise Persian call summary), next_followup_iso (ISO 8601 string with timezone or null), "
        "suggested_tags (list of objects: {name, category: 'product'|'role'|'vibe'})."
    )

    payload = {
        "model": model,
        "temperature": 0.1,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": text},
        ],
    }

    req = urllib.request.Request(
        f"{base_url}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            content = body["choices"][0]["message"]["content"]
            parsed = json.loads(content)

            if parsed.get("business_name"):
                base_result["business_name"] = parsed["business_name"]
            if parsed.get("contact_name"):
                base_result["contact_name"] = parsed["contact_name"]
            if parsed.get("contact_role"):
                base_result["contact_role"] = parsed["contact_role"]
            if parsed.get("city"):
                base_result["city"] = parsed["city"]
            if parsed.get("district"):
                base_result["district"] = parsed["district"]
            if parsed.get("status") in ("answered", "followup", "no_answer", "not_interested"):
                base_result["status"] = parsed["status"]
            if parsed.get("summary"):
                base_result["summary"] = parsed["summary"]
            if parsed.get("next_followup_iso"):
                base_result["next_followup_at"] = parsed["next_followup_iso"]

            if isinstance(parsed.get("suggested_tags"), list):
                existing_map = {t["name"]: t for t in base_result["tags"]}
                cat_colors = {"product": "#3b82f6", "role": "#10b981", "vibe": "#f59e0b"}
                for item in parsed["suggested_tags"]:
                    tname = (item.get("name") or "").strip()
                    if tname and tname not in existing_map:
                        cat = item.get("category") if item.get("category") in cat_colors else "product"
                        base_result["tags"].append({
                            "id": None,
                            "name": tname,
                            "category": cat,
                            "color": cat_colors[cat],
                            "is_new": True,
                        })
            base_result["engine"] = f"LLM ({model})"
    except Exception:
        base_result["engine"] = "پردازشگر هوشمند فارسی (آفلاین)"

    return base_result


def parse_smart_note(
    text: str,
    db: Session,
    current_user: models.User,
    business_id: int | None = None,
) -> dict:
    raw_text = (text or "").strip()
    now_utc = datetime.now(timezone.utc)
    now_teh = now_utc.astimezone(TEHRAN_TZ)

    phones = extract_iran_phones(raw_text)
    primary_phone = phones[0] if phones else None

    person_name, role = _extract_person_and_role(raw_text)
    business_name = _extract_business_name(raw_text)
    city, district = _extract_location(raw_text)
    followup_dt, followup_label = extract_persian_followup(raw_text, now_utc=now_utc)
    status = _infer_status(raw_text, has_followup=followup_dt is not None)

    db_tags = db.query(models.Tag).all()
    matched_tags = _match_and_suggest_tags(raw_text, db_tags)

    matched_business = None
    owner_scope = db.query(models.Business)
    if current_user.role != "admin":
        owner_scope = owner_scope.filter(
            or_(
                models.Business.owner_id == current_user.id,
                and_(models.Business.stage.in_(["pool", "phonebook"]), models.Business.owner_id.is_(None)),
            )
        )

    if business_id:
        biz = owner_scope.filter(models.Business.id == business_id).first()
        if biz:
            matched_business = {
                "id": biz.id,
                "name": biz.name,
                "phone_normalized": biz.phone_normalized,
                "city": biz.city,
                "district": biz.district,
            }
    elif primary_phone:
        biz = owner_scope.filter(models.Business.phone_normalized == primary_phone).first()
        if biz:
            matched_business = {
                "id": biz.id,
                "name": biz.name,
                "phone_normalized": biz.phone_normalized,
                "city": biz.city,
                "district": biz.district,
            }
    elif business_name:
        safe_name = escape_like(business_name)
        biz = owner_scope.filter(models.Business.name.ilike(f"%{safe_name}%", escape="\\")).first()
        if biz:
            matched_business = {
                "id": biz.id,
                "name": biz.name,
                "phone_normalized": biz.phone_normalized,
                "city": biz.city,
                "district": biz.district,
            }

    if not business_name and person_name and not matched_business:
        business_name = person_name

    result = {
        "matched_business": matched_business,
        "business_name": business_name,
        "phone": primary_phone,
        "extra_phones": phones[1:] if len(phones) > 1 else [],
        "city": city,
        "district": district,
        "contact_name": person_name,
        "contact_role": role,
        "status": status,
        "summary": raw_text,
        "next_followup_at": followup_dt.isoformat() if followup_dt else None,
        "followup_label": followup_label,
        "tags": matched_tags,
        "engine": "پردازشگر هوشمند فارسی (آفلاین)",
    }

    return _optional_llm_enhance(
        raw_text,
        result,
        existing_tag_names=[t.name for t in db_tags],
        now_teh_iso=now_teh.isoformat(),
    )
