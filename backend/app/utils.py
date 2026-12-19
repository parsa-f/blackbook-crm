import re
from datetime import datetime, timedelta, timezone

TEHRAN_TZ = timezone(timedelta(hours=3, minutes=30))

PERSIAN_ARABIC_TO_EN = str.maketrans(
    "۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩",
    "01234567890123456789"
)

MEANINGLESS_VALUES = {
    "",
    "-",
    "—",
    "–",
    "_",
    "ثبت نشده",
    "ندارد",
    "نامشخص",
    "موجود نیست",
    "خالی",
    "none",
    "null",
    "nan",
    "n/a",
    "na",
}


def is_meaningless_value(raw: str | None) -> bool:
    if raw is None:
        return True
    cleaned = str(raw).strip().lower()
    return cleaned in MEANINGLESS_VALUES


def escape_like(value: str) -> str:
    """اسکیپ کاراکترهای خاص LIKE/ILIKE برای جلوگیری از سوءاستفاده از وایلدکاردها."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def add_business_days_tehran(
    base_dt: datetime | None = None,
    days: int = 1,
    hour: int = 10,
    minute: int = 0,
) -> datetime:
    """
    افزودن روز کاری به زمان تهران با رد کردن آخر هفته ایران (پنج‌شنبه=3 و جمعه=4).
    """
    now_teh = (base_dt or datetime.now(timezone.utc)).astimezone(TEHRAN_TZ)
    current_date = now_teh.date()
    remaining = max(0, int(days))

    if remaining == 0:
        while current_date.weekday() in (3, 4):
            current_date += timedelta(days=1)
    else:
        while remaining > 0:
            current_date += timedelta(days=1)
            if current_date.weekday() not in (3, 4):
                remaining -= 1

    target_teh = datetime(
        current_date.year,
        current_date.month,
        current_date.day,
        hour,
        minute,
        0,
        tzinfo=TEHRAN_TZ,
    )
    return target_teh.astimezone(timezone.utc)


def normalize_iran_phone(raw: str | None) -> str | None:
    """نرمال‌سازی یک شماره تلفن ایران. شماره‌های ماسک‌شده (*) یا نامعتبر None برمی‌گردانند."""
    if not raw or is_meaningless_value(raw):
        return None

    text = str(raw).translate(PERSIAN_ARABIC_TO_EN).strip()

    # رد کردن شماره‌های ماسک‌شده مثل 0914*******
    if "*" in text or "×" in text:
        return None

    digits = re.sub(r"[^\d+]", "", text)
    if not digits:
        return None

    if digits.startswith("+98"):
        digits = "0" + digits[3:]
    elif digits.startswith("0098"):
        digits = "0" + digits[4:]
    elif digits.startswith("98") and len(digits) >= 11:
        digits = "0" + digits[2:]
    elif digits.startswith("9") and len(digits) == 10:
        digits = "0" + digits

    digits = digits.replace("+", "")

    # اعتبارسنجی طول منطقی شماره تلفن در ایران (حداقل 7 رقم و حداکثر 15 رقم)
    if len(digits) < 7 or len(digits) > 15:
        return None

    return digits


def extract_iran_phones(raw: str | None) -> list[str]:
    """استخراج چند شماره از یک سلول (جداشده با Enter، ویرگول، اسلش، نقطه و...)."""
    if not raw or is_meaningless_value(raw):
        return []

    text = str(raw).translate(PERSIAN_ARABIC_TO_EN).strip()
    # جداکردن بر اساس خط جدید، ویرگول، سمی‌کالن، اسلش، پایپ و نقطه میانی
    parts = re.split(r"[\r\n,،;/|·]+", text)

    result = []
    seen = set()
    for part in parts:
        part = part.strip()
        if not part:
            continue
        norm = normalize_iran_phone(part)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
        elif not norm and "*" not in part:
            # اگر دو شماره با فاصله در یک خط نوشته شده باشند
            sub_matches = re.findall(r"(?:\+98|0098|0)?(?:9\d{9}|[1-8]\d{9}|\d{8})", part)
            for m in sub_matches:
                sub_norm = normalize_iran_phone(m)
                if sub_norm and sub_norm not in seen:
                    seen.add(sub_norm)
                    result.append(sub_norm)

    return result


def canonicalize_iran_phone(raw: str | None) -> str | None:
    """
    نرمال‌سازی کانونیکال شماره تماس ایران برای مقایسه و همگام‌سازی گوگل کانتکتس:
    - موبایل‌های ایران (09..., 989..., 00989..., 9...) -> 989xxxxxxxxx
    - تلفن‌های ثابت 11 رقمی با کد شهر (021..., +9821...) -> 9821...
    - سایر شماره‌ها به صورت ارقام تمیز برگردانده می‌شوند.
    """
    if not raw or is_meaningless_value(raw):
        return None

    text = str(raw).translate(PERSIAN_ARABIC_TO_EN).strip()
    if "*" in text or "×" in text:
        return None

    digits = re.sub(r"\D", "", text)
    if len(digits) < 7 or len(digits) > 15:
        return None

    if digits.startswith("0098") and len(digits) >= 13:
        digits = "98" + digits[4:]
    elif digits.startswith("98") and len(digits) >= 11:
        pass
    elif digits.startswith("09") and len(digits) == 11:
        digits = "98" + digits[1:]
    elif digits.startswith("9") and len(digits) == 10:
        digits = "98" + digits
    elif digits.startswith("0") and len(digits) == 11 and digits[1] in "12345678":
        digits = "98" + digits[1:]

    if len(digits) < 7 or len(digits) > 15:
        return None
    return digits


def phone_lookup_variants(raw: str | None) -> list[str]:
    """تولید صورت‌های معادل شماره (0-prefix و 98-prefix) برای جستجو در CRM و کش گوگل."""
    variants = []
    seen = set()

    def add(v: str | None):
        if v and v not in seen:
            seen.add(v)
            variants.append(v)

    add(normalize_iran_phone(raw))
    canon = canonicalize_iran_phone(raw)
    add(canon)
    if canon and canon.startswith("98") and len(canon) >= 11:
        add("0" + canon[2:])
    return variants


def _norm_contact_cmp(raw: str) -> str:
    cleaned = re.sub(r"[._\-–—،,|/()\[\]]+", " ", (raw or "").lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def format_google_contact_name(
    business_name: str | None,
    contact_name: str | None,
    suffix: str | None = None,
) -> str:
    """
    فرمت نام مخاطب در گوگل با اولویت نام فروشگاه و حذف نام‌های تکراری:
    {business_name} - {contact_name} {suffix}
    """
    b = (business_name or "").strip()
    c = (contact_name or "").strip()
    s = (suffix or "").strip()

    if b and c:
        nb = _norm_contact_cmp(b)
        nc = _norm_contact_cmp(c)
        cb = re.sub(r"\s+[a-z]$", "", nb).replace(" ", "")
        cc = re.sub(r"\s+[a-z]$", "", nc).replace(" ", "")
        if nb == nc or nb in nc or nc in nb or (len(cb) >= 3 and len(cc) >= 3 and (cb == cc or cb in cc or cc in cb)):
            base = b if len(b) >= len(c) else c
        else:
            base = f"{b} - {c}"
    else:
        base = b or c or "مشتری دفترچه سیاه"

    if s:
        esc_s = re.escape(s)
        if not re.search(rf"(?:^|[\s._\-–—]){esc_s}$", base, flags=re.IGNORECASE):
            return f"{base} {s}".strip()
    return base
