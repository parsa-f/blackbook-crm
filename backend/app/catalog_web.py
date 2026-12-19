import html
import json
import re
import secrets
from urllib.parse import quote

from .catalog_seed_data import (
    DEFAULT_BRAND_NAME,
    DEFAULT_CALL_PHONE,
    DEFAULT_CATALOG_CATEGORIES,
    DEFAULT_CATALOG_PRODUCTS,
    DEFAULT_HERO_NOTE,
    DEFAULT_TAGLINE,
    DEFAULT_WA_PHONE,
    OFFICE_ADDRESS,
    OFFICE_PHONES_LIST,
    OFFICE_WEBSITES,
)

SHORT_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
SHORT_CODE_RE = re.compile(r"^[a-z0-9]{4,16}$")
PERSIAN_CHAR_RE = re.compile(r"[\u0600-\u06FF]")
TRAILING_SUFFIX_RE = re.compile(r"(?:\s+[-–—]?\s*[A-Za-z]{1,2}\s*)+$")
_FA_TRANS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")

BOT_UA_RE = re.compile(
    r"whatsapp|telegrambot|facebookexternalhit|facebot|twitterbot|slackbot|discordbot|"
    r"linkedinbot|googlebot|bingbot|yandexbot|baiduspider|applebot|crawler|spider|"
    r"headlesschrome|curl/|wget/|python-requests|httpx|postmanruntime|preview",
    re.IGNORECASE,
)


def to_fa_digits(val: object) -> str:
    return str(val).translate(_FA_TRANS)


def generate_short_code(length: int = 6) -> str:
    return "".join(secrets.choice(SHORT_CODE_ALPHABET) for _ in range(length))


def is_bot_user_agent(user_agent: str | None) -> bool:
    if not user_agent:
        return True
    ua = user_agent.strip()
    if len(ua) < 10:
        return True
    return bool(BOT_UA_RE.search(ua))


def normalize_intl_iran_mobile(raw: str | None) -> str | None:
    if not raw:
        return None
    digits = re.sub(r"\D", "", str(raw))
    if not digits:
        return None
    if re.fullmatch(r"09\d{9}", digits):
        return f"98{digits[1:]}"
    if re.fullmatch(r"989\d{9}", digits):
        return digits
    if re.fullmatch(r"00989\d{9}", digits):
        return digits[2:]
    if re.fullmatch(r"9\d{9}", digits):
        return f"98{digits}"
    return None


def normalize_local_iran_phone(raw: str | None) -> str:
    digits = re.sub(r"\D", "", str(raw or ""))
    if not digits:
        return ""
    if digits.startswith("0098") and len(digits) >= 13:
        digits = f"0{digits[4:]}"
    elif digits.startswith("98") and len(digits) == 12:
        digits = f"0{digits[2:]}"
    elif len(digits) == 10 and digits.startswith("9"):
        digits = f"0{digits}"
    return digits


def format_iran_phone_display(raw: str | None) -> str:
    digits = normalize_local_iran_phone(raw)
    if not digits:
        return ""
    if len(digits) == 11 and digits.startswith("021"):
        formatted = f"{digits[:3]}-{digits[3:]}"
    elif len(digits) == 11 and digits.startswith("09"):
        formatted = f"{digits[:4]} {digits[4:7]} {digits[7:]}"
    else:
        formatted = digits
    return to_fa_digits(formatted)


_PHONE_INLINE_RE = re.compile(
    r"(?:\+98\d{10}|[0-9۰-۹]{3}-[0-9۰-۹]{7,8}|[0-9۰-۹]{4}\s+[0-9۰-۹]{3}\s+[0-9۰-۹]{4})"
)
_PRODUCT_IMG_HEX_RE = re.compile(r"^/(?:api/)?public/product-images/([a-f0-9]{32})\.webp(?:\?.*)?$")


def _format_hero_note_html(raw_note: str | None) -> str:
    escaped = html.escape(str(raw_note or ""))
    if not escaped:
        return ""
    return _PHONE_INLINE_RE.sub(
        lambda m: f'<span class="num-ltr" dir="ltr">{m.group(0)}</span>',
        escaped,
    )


def _branded_product_image_url(raw_url: str, product_id: str, idx: int = 1) -> str:
    clean = str(raw_url or "").strip()
    if not clean:
        return ""
    m = _PRODUCT_IMG_HEX_RE.match(clean)
    if not m:
        return clean
    hex32 = m.group(1)
    slug = re.sub(r"[^a-z0-9]+", "-", str(product_id or "product").lower()).strip("-")[:52] or "product"
    return f"/api/public/catalog-media/{hex32}/item-{slug}-{idx}.webp"


def clean_customer_greeting_name(raw_name: str | None) -> str | None:
    if not raw_name:
        return None
    cleaned = TRAILING_SUFFIX_RE.sub("", str(raw_name).strip()).strip(" -–—_،,.")
    if not cleaned or len(cleaned) < 2:
        return None
    if not PERSIAN_CHAR_RE.search(cleaned):
        return None
    if len(cleaned) > 48:
        cleaned = cleaned[:48].rstrip() + "…"
    return cleaned


def build_whatsapp_redirect_url(
    wa_phone: str | None,
    message: str,
) -> str | None:
    intl = normalize_intl_iran_mobile(wa_phone)
    if not intl:
        return None
    encoded = quote(message.strip())
    return f"https://wa.me/{intl}?text={encoded}"


def _category_icon_svg(icon_key: str) -> str:
    k = (icon_key or "").strip().lower()
    if k == "filter":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10l2 4v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8l2-4z"/><path d="M5 9h14"/><path d="M9 14h6"/><path d="M12 2v2"/></svg>'
    if k == "heating":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2c1.6 2.6 4.2 4.4 4.2 8.2a4.2 4.2 0 1 1-8.4 0c0-1.7.6-3.1 1.5-4.3.2 1.7 1.2 2.2 1.6 2.2-.4-2.3.2-4.3 1.1-6.1Z"/><path d="M4 19h16"/><path d="M6 22h12"/></svg>'
    if k in ("chlorine", "light"):
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.7l5.7 5.7a8 8 0 1 1-11.4 0z"/><path d="M9.5 14.5a3.5 3.5 0 0 0 5 0"/></svg>'
    if k == "sauna":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3c0 2 2 2 2 4s-2 2-2 4"/><path d="M14 3c0 2 2 2 2 4s-2 2-2 4"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 16h8"/></svg>'
    if k == "generator":
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7"/><path d="M12 5v4"/><path d="M12 15v4"/><path d="M5 12h4"/><path d="M15 12h4"/><circle cx="12" cy="12" r="2.2"/></svg>'


def _technical_illustration_svg(icon_key: str, brand: str, series_code: str) -> str:
    """Clean technical vector schematic when no product photo is uploaded yet."""
    k = (icon_key or "pump").strip().lower()
    safe_brand = html.escape((brand or "EMAUX").upper()[:14])
    safe_series = html.escape((series_code or "PRO SERIES")[:22])
    if k == "filter":
        shape = '''
        <rect x="88" y="34" width="64" height="86" rx="26" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <path d="M104 34V22h32v12" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <path d="M96 26h48" stroke="currentColor" stroke-width="2.2"/>
        <line x1="92" y1="68" x2="148" y2="68" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 3"/>
        <line x1="92" y1="92" x2="148" y2="92" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 3"/>
        <path d="M82 124h76" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
        '''
    elif k == "heating":
        shape = '''
        <rect x="52" y="48" width="136" height="52" rx="14" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <path d="M68 64h104M68 74h104M68 84h104" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4"/>
        <path d="M76 48V34M164 48V34M76 100v14M164 100v14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        '''
    elif k in ("chlorine", "light"):
        shape = '''
        <rect x="92" y="32" width="56" height="86" rx="14" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <rect x="102" y="46" width="36" height="22" rx="5" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <circle cx="120" cy="92" r="10" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <path d="M62 76h30M148 76h30" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        '''
    elif k == "sauna":
        shape = '''
        <rect x="76" y="44" width="88" height="72" rx="12" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <path d="M90 60h60M90 74h60M90 88h60" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M98 34c0-5 4-5 4-10M120 34c0-5 4-5 4-10M142 34c0-5 4-5 4-10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        '''
    elif k == "generator":
        shape = '''
        <rect x="54" y="42" width="132" height="70" rx="12" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <circle cx="82" cy="116" r="10" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <circle cx="158" cy="116" r="10" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <polygon points="124 54 106 78 120 78 116 100 134 76 120 76 124 54" fill="none" stroke="currentColor" stroke-width="1.8"/>
        '''
    else:
        shape = '''
        <rect x="52" y="48" width="52" height="58" rx="10" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <circle cx="144" cy="77" r="32" fill="none" stroke="currentColor" stroke-width="2.2"/>
        <circle cx="144" cy="77" r="13" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <path d="M144 45V28h22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M176 77h18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M46 112h148" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
        '''
    return f'''<svg viewBox="0 0 240 135" class="tech-svg" aria-hidden="true">
      <defs>
        <pattern id="grid-{html.escape(k)}" width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M 16 0 L 0 0 0 16" fill="none" stroke="currentColor" stroke-opacity="0.1" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="240" height="135" fill="url(#grid-{html.escape(k)})"/>
      {shape}
      <text x="14" y="20" fill="currentColor" fill-opacity="0.65" font-size="9" font-weight="700" font-family="monospace">{safe_brand}</text>
      <text x="226" y="125" text-anchor="end" fill="currentColor" fill-opacity="0.5" font-size="8.5" font-family="monospace">{safe_series}</text>
    </svg>'''


_ICO_PHONE = '<svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>'
_ICO_SMS = '<svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
_ICO_WA = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>'
_ICO_WA_SM = '<svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>'
_ICO_SHARE = '<svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>'
_ICO_GLOBE = '<svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'


_CATALOG_CSS = """
  *, *::before, *::after { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  :root {
    --bg: #f4f6fa;
    --surface: #ffffff;
    --surface-2: #f7f9fc;
    --surface-3: #edf1f7;
    --border: rgba(15, 23, 42, 0.08);
    --border-strong: rgba(15, 23, 42, 0.14);
    --text: #0f172a;
    --text-2: #334155;
    --muted: #64748b;
    --wa: #128c63;
    --wa-hover: #0e7351;
    --wa-soft: rgba(18, 140, 99, 0.1);
    --wa-border: rgba(18, 140, 99, 0.28);
    --accent: #0f4c81;
    --accent-2: #1d63b8;
    --accent-soft: rgba(15, 76, 129, 0.08);
    --accent-border: rgba(15, 76, 129, 0.22);
    --shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.04);
    --shadow-sm: 0 2px 6px rgba(15, 23, 42, 0.04), 0 12px 24px -18px rgba(15, 23, 42, 0.18);
    --shadow-md: 0 20px 44px -20px rgba(12, 30, 53, 0.34);
    --radius-card: 18px;
    --container-w: 1380px;
  }
  html.dark {
    --bg: #0c111b;
    --surface: #141c2b;
    --surface-2: #1a2436;
    --surface-3: #222e44;
    --border: rgba(148, 163, 184, 0.12);
    --border-strong: rgba(148, 163, 184, 0.22);
    --text: #f1f5f9;
    --text-2: #cbd5e1;
    --muted: #94a3b8;
    --wa: #179e70;
    --wa-hover: #1cb882;
    --wa-soft: rgba(23, 158, 112, 0.16);
    --wa-border: rgba(23, 158, 112, 0.36);
    --accent: #3b82f6;
    --accent-2: #60a5fa;
    --accent-soft: rgba(59, 130, 246, 0.14);
    --accent-border: rgba(59, 130, 246, 0.3);
    --shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.22);
    --shadow-sm: 0 4px 16px -6px rgba(0, 0, 0, 0.35);
    --shadow-md: 0 22px 48px -18px rgba(0, 0, 0, 0.62);
  }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    min-height: 100vh;
    background: var(--bg);
    color: var(--text);
    font-family: "Vazirmatn", system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
    line-height: 1.65;
    padding-bottom: calc(96px + env(safe-area-inset-bottom));
    transition: background-color 0.2s ease, color 0.2s ease;
    -webkit-font-smoothing: antialiased;
    overflow-x: hidden;
  }
  body.lightbox-open { overflow: hidden; }
  button, input, select, textarea { font-family: inherit; }
  a { color: inherit; }
  .num-ltr, [dir="ltr"] { direction: ltr; unicode-bidi: isolate; }
  .num-ltr { display: inline-block; }

  /* Sticky Top Header */
  .topbar {
    position: sticky;
    top: 0;
    z-index: 40;
    background: rgba(255, 255, 255, 0.88);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-bottom: 1px solid var(--border);
  }
  html.dark .topbar {
    background: rgba(12, 17, 27, 0.88);
  }
  .topbar-inner {
    max-width: var(--container-w);
    margin: 0 auto;
    padding: 9px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  @media (min-width: 768px) {
    .topbar-inner { padding: 11px 22px; }
  }
  @media (min-width: 1100px) {
    .topbar-inner { padding: 12px 28px; }
  }
  .brand-mini {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    text-decoration: none;
  }
  .brand-mark {
    width: 36px;
    height: 36px;
    border-radius: 11px;
    background: linear-gradient(135deg, #091d36 0%, #0f4c81 100%);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 900;
    font-size: 16px;
    flex-shrink: 0;
    box-shadow: 0 6px 16px -6px rgba(15, 76, 129, 0.65);
  }
  .brand-mini-title {
    font-size: 14px;
    font-weight: 800;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    line-height: 1.3;
  }
  .brand-mini-sub {
    font-size: 10.5px;
    color: var(--muted);
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nav-center {
    display: none;
    align-items: center;
    gap: 4px;
    padding: 4px;
    border-radius: 13px;
    background: var(--surface-2);
    border: 1px solid var(--border);
  }
  @media (min-width: 960px) {
    .nav-center { display: inline-flex; }
  }
  .nav-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: 9px;
    border: none;
    background: transparent;
    color: var(--text-2);
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
    transition: all 0.15s ease;
    white-space: nowrap;
  }
  .nav-link:hover { color: var(--text); background: var(--surface-3); }
  .nav-link.active {
    background: var(--surface);
    color: var(--accent-2);
    box-shadow: var(--shadow-xs);
  }
  .nav-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .nav-phone-pill {
    display: none;
    align-items: center;
    gap: 6px;
    padding: 0 13px;
    height: 36px;
    border-radius: 11px;
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    color: var(--accent-2);
    font-size: 12.5px;
    font-weight: 800;
    text-decoration: none;
    transition: all 0.15s ease;
  }
  .nav-phone-pill:hover { background: var(--accent); color: #fff; border-color: var(--accent); }
  @media (min-width: 768px) {
    .nav-phone-pill { display: inline-flex; }
    .nav-mobile-call { display: none !important; }
  }
  .icon-btn {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    text-decoration: none;
    transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    flex-shrink: 0;
  }
  .icon-btn:hover {
    background: var(--surface-2);
    border-color: var(--border-strong);
    color: var(--text);
  }
  .ico { width: 17px; height: 17px; flex-shrink: 0; }
  .ico-sm { width: 15px; height: 15px; flex-shrink: 0; }

  /* Main Container */
  .wrap {
    max-width: var(--container-w);
    margin: 0 auto;
    padding: 12px 12px 32px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  @media (min-width: 768px) {
    .wrap { padding: 18px 22px 44px; gap: 18px; }
  }
  @media (min-width: 1100px) {
    .wrap { padding: 20px 28px 56px; gap: 20px; }
  }

  /* Mode Panels */
  .view-panel { display: none; flex-direction: column; gap: 14px; }
  .view-panel.active { display: flex; }
  @media (min-width: 768px) {
    .view-panel { gap: 18px; }
  }

  /* Architectural Hero */
  .hero {
    position: relative;
    overflow: hidden;
    border-radius: 20px;
    padding: 18px 16px 16px;
    background: linear-gradient(135deg, #071527 0%, #0d2a49 52%, #093a4d 100%);
    color: #f8fafc;
    box-shadow: var(--shadow-md);
  }
  .hero.is-hidden { display: none; }
  @media (min-width: 960px) {
    .hero {
      border-radius: 24px;
      padding: 24px 28px;
    }
  }
  .hero::before {
    content: "";
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(148, 197, 255, 0.14) 1px, transparent 1px);
    background-size: 20px 20px;
    opacity: 0.4;
    pointer-events: none;
  }
  .hero-glow {
    position: absolute;
    top: -80px;
    left: -60px;
    width: 300px;
    height: 300px;
    border-radius: 999px;
    background: radial-gradient(circle, rgba(56, 189, 248, 0.22), transparent 68%);
    pointer-events: none;
  }
  .hero-grid {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: 1fr;
    gap: 14px;
    align-items: center;
  }
  @media (min-width: 960px) {
    .hero-grid {
      grid-template-columns: 1.35fr 0.95fr;
      gap: 28px;
    }
  }
  .pill-live {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 4px 11px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    color: #d1fae5;
    background: rgba(16, 185, 129, 0.16);
    border: 1px solid rgba(52, 211, 153, 0.34);
    margin-bottom: 9px;
  }
  .live-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: #34d399;
    box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.25);
  }
  .hero h1 {
    margin: 0 0 5px;
    font-size: 21px;
    font-weight: 900;
    letter-spacing: -0.015em;
    color: #ffffff;
    line-height: 1.3;
  }
  @media (min-width: 960px) {
    .hero h1 { font-size: 28px; margin-bottom: 8px; }
  }
  .hero-tagline {
    margin: 0 0 11px;
    font-size: 12.5px;
    color: #cbd5e1;
    max-width: 680px;
    line-height: 1.65;
  }
  @media (min-width: 960px) {
    .hero-tagline { font-size: 13.5px; margin-bottom: 12px; }
  }
  .hero-note {
    margin: 0;
    font-size: 11.5px;
    color: #dbeafe;
    background: rgba(9, 17, 32, 0.42);
    border: 1px solid rgba(148, 163, 184, 0.2);
    border-radius: 12px;
    padding: 8px 12px;
    line-height: 1.7;
  }
  .hero-side {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .kpi-row {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .kpi-tile {
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.13);
    border-radius: 13px;
    padding: 9px 6px;
    text-align: center;
    backdrop-filter: blur(4px);
  }
  .kpi-val {
    font-size: 12px;
    font-weight: 800;
    color: #ffffff;
  }
  @media (min-width: 960px) {
    .kpi-val { font-size: 13.5px; }
  }
  .kpi-lbl {
    font-size: 10px;
    color: #94a3b8;
    margin-top: 2px;
  }
  .hero-ctas {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .hero-ctas-sub {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  @media (min-width: 580px) and (max-width: 959px) {
    .hero-ctas { grid-template-columns: 1.15fr 1.35fr; }
  }

  /* Mobile Mode Switcher (hidden on desktop where nav-center handles it) */
  .mode-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
    padding: 4px;
    border-radius: 15px;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-xs);
  }
  .mode-tabs.is-hidden { display: none; }
  @media (min-width: 960px) {
    .mode-tabs { display: none; }
  }
  .mode-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 9px 8px;
    border-radius: 11px;
    border: none;
    background: transparent;
    color: var(--text-2);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.16s ease;
    white-space: nowrap;
  }
  .mode-tab.active {
    background: var(--accent);
    color: #ffffff;
    box-shadow: 0 6px 16px -8px rgba(15, 76, 129, 0.65);
  }

  /* Buttons */
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 11px 16px;
    border-radius: 13px;
    font-size: 13px;
    font-weight: 700;
    text-decoration: none;
    border: 1px solid transparent;
    cursor: pointer;
    transition: transform 0.1s ease, background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    white-space: nowrap;
  }
  .btn:active { transform: scale(0.985); }
  .btn-wa {
    background: var(--wa);
    color: #ffffff;
    box-shadow: 0 10px 24px -10px rgba(18, 140, 99, 0.65);
  }
  .btn-wa:hover { background: var(--wa-hover); }
  .btn-hero-call {
    background: rgba(255, 255, 255, 0.11);
    border-color: rgba(255, 255, 255, 0.22);
    color: #ffffff;
    font-size: 12.5px;
    padding: 10px 12px;
  }
  .btn-hero-call:hover { background: rgba(255, 255, 255, 0.18); }
  .btn-accent {
    background: var(--accent);
    color: #ffffff;
    font-size: 12.5px;
  }
  .btn-outline {
    background: var(--surface-2);
    color: var(--text-2);
    border-color: var(--border-strong);
    font-size: 12.5px;
    font-weight: 700;
  }
  .btn-outline:hover { background: var(--surface-3); color: var(--text); }
  .btn-outline.is-picked {
    background: var(--wa-soft);
    border-color: var(--wa-border);
    color: var(--wa);
  }
  .surface {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 20px;
    box-shadow: var(--shadow-sm);
  }

  /* Showroom 2-Column Desktop Layout */
  .showroom-layout {
    display: grid;
    grid-template-columns: 1fr;
    gap: 14px;
    align-items: start;
  }
  @media (min-width: 1040px) {
    .showroom-layout {
      grid-template-columns: 268px minmax(0, 1fr);
      gap: 22px;
    }
  }
  /* Desktop Filter Sidebar */
  .desktop-sidebar {
    display: none;
  }
  @media (min-width: 1040px) {
    .desktop-sidebar {
      display: flex;
      flex-direction: column;
      gap: 14px;
      position: sticky;
      top: 76px;
      max-height: calc(100vh - 96px);
      overflow-y: auto;
      padding: 16px;
      scrollbar-width: thin;
    }
  }
  .side-block-title {
    font-size: 11.5px;
    font-weight: 800;
    color: var(--muted);
    letter-spacing: 0.01em;
    margin: 0 0 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .side-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .side-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 8px 10px;
    border-radius: 11px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-2);
    font-size: 12.5px;
    font-weight: 600;
    text-align: right;
    cursor: pointer;
    transition: all 0.14s ease;
  }
  .side-item:hover { background: var(--surface-2); color: var(--text); }
  .side-item.active {
    background: var(--accent-soft);
    border-color: var(--accent-border);
    color: var(--accent-2);
    font-weight: 800;
  }
  .side-cnt {
    font-size: 11px;
    color: var(--muted);
    background: var(--surface-3);
    padding: 1px 7px;
    border-radius: 999px;
    flex-shrink: 0;
  }
  .side-item.active .side-cnt {
    background: var(--accent);
    color: #fff;
  }
  .side-brands {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .side-divider {
    height: 1px;
    background: var(--border);
    margin: 2px 0;
  }

  /* Showroom Main Column */
  .showroom-main {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  @media (min-width: 768px) {
    .showroom-main { gap: 15px; }
  }
  .toolbar-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .search-wrap {
    position: relative;
    flex: 1;
    min-width: 200px;
  }
  .search-input {
    width: 100%;
    padding: 11px 40px 11px 14px;
    border-radius: 14px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
    font-size: 13px;
    outline: none;
    box-shadow: var(--shadow-xs);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .search-input:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }
  .search-ico {
    position: absolute;
    right: 13px;
    top: 50%;
    transform: translateY(-50%);
    width: 16px;
    height: 16px;
    color: var(--muted);
    pointer-events: none;
  }
  .result-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--muted);
    padding: 0 2px;
  }
  .result-count strong { color: var(--text); font-weight: 800; }
  .reset-filter-btn {
    display: none;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text-2);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }
  .reset-filter-btn.show { display: inline-flex; align-items: center; gap: 4px; }

  /* Mobile/Tablet Horizontal Filter Strips (hidden on desktop sidebar view) */
  .mobile-filters {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  @media (min-width: 1040px) {
    .mobile-filters { display: none; }
  }
  .cat-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    padding: 1px 0 4px;
    scrollbar-width: none;
    scroll-snap-type: x proximity;
    -webkit-overflow-scrolling: touch;
  }
  .cat-bar::-webkit-scrollbar { display: none; }
  .cat-pill, .brand-pill {
    flex-shrink: 0;
    scroll-snap-align: start;
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
  }
  .cat-pill {
    padding: 7px 13px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text-2);
    font-size: 12px;
    font-weight: 600;
  }
  .cat-pill .pill-cnt { opacity: 0.7; font-size: 11px; }
  .cat-pill.active {
    background: var(--text);
    color: var(--surface);
    border-color: var(--text);
  }
  .brand-pill {
    padding: 6px 12px;
    border-radius: 10px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text-2);
    font-size: 11.5px;
    font-weight: 800;
  }
  .brand-pill .pill-cnt { opacity: 0.7; font-size: 10.5px; font-weight: 600; }
  .brand-pill.active {
    background: var(--accent);
    color: #ffffff;
    border-color: var(--accent);
    box-shadow: 0 4px 12px -4px rgba(15, 76, 129, 0.5);
  }

  /* Responsive Product Grid (1 col mobile / 2 col tablet / 3 col laptop) */
  .product-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 13px;
  }
  @media (min-width: 580px) {
    .product-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 15px;
    }
  }
  @media (min-width: 1040px) {
    .product-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
  }
  .product-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: var(--shadow-sm);
    transition: border-color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease;
  }
  .product-card:hover {
    border-color: var(--accent-border);
    transform: translateY(-2px);
    box-shadow: var(--shadow-md);
  }
  .product-card.selected {
    border-color: var(--wa);
    box-shadow: 0 0 0 2px var(--wa-soft), var(--shadow-sm);
  }
  .product-card.hidden { display: none; }
  .p-media {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #0e1b2a;
    border-bottom: 1px solid var(--border);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }
  .p-photo {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
    display: block;
    transition: transform 0.4s ease;
  }
  .product-card:hover .p-photo { transform: scale(1.04); }
  .p-schematic {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #7dd3fc;
    background: linear-gradient(145deg, #0b1626 0%, #13283f 100%);
  }
  .p-schematic.cat-generator { color: #fbbf24; }
  .p-schematic.cat-heating { color: #fb7185; }
  .p-schematic.cat-filter { color: #38bdf8; }
  .p-schematic.cat-sauna { color: #fb923c; }
  .p-schematic.cat-chlorine { color: #2dd4bf; }
  .tech-svg { width: 100%; height: 100%; }
  .p-media-top {
    position: absolute;
    top: 9px;
    right: 9px;
    left: 9px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    pointer-events: none;
  }
  .p-brand-tag {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.03em;
    padding: 3px 9px;
    border-radius: 8px;
    background: rgba(10, 18, 30, 0.74);
    color: #f8fafc;
    border: 1px solid rgba(255, 255, 255, 0.16);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .p-badge {
    font-size: 10px;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(10, 18, 30, 0.74);
    color: #6ee7b7;
    border: 1px solid rgba(52, 211, 153, 0.34);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .p-models-pill {
    position: absolute;
    bottom: 9px;
    left: 9px;
    font-size: 10px;
    font-weight: 700;
    padding: 2px 9px;
    border-radius: 8px;
    background: rgba(10, 18, 30, 0.74);
    color: #e2e8f0;
    border: 1px solid rgba(255, 255, 255, 0.15);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .p-body {
    padding: 13px 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    flex: 1;
  }
  .p-cat-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .p-cat {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--accent-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .p-series {
    font-size: 10px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 55%;
  }
  .p-title {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    color: var(--text);
    line-height: 1.48;
  }
  .p-title a {
    text-decoration: none;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .p-title a:hover { color: var(--accent-2); }
  .p-sub {
    margin: 0;
    font-size: 11.5px;
    color: var(--muted);
    line-height: 1.6;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    flex: 1;
  }
  .q-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .q-chip {
    font-size: 10.5px;
    padding: 3px 8px;
    border-radius: 8px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--text-2);
  }
  .q-lbl { color: var(--muted); }
  .p-actions {
    display: grid;
    grid-template-columns: 1.35fr 0.85fr;
    gap: 7px;
    padding-top: 6px;
    margin-top: auto;
  }
  .p-btn-detail, .p-btn-pick {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 9px 10px;
    border-radius: 11px;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
    transition: all 0.15s ease;
    white-space: nowrap;
  }
  .p-btn-detail {
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    color: var(--accent-2);
  }
  .p-btn-detail:hover { background: var(--accent); color: #ffffff; border-color: var(--accent); }
  .p-btn-pick {
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    color: var(--text-2);
  }
  .p-btn-pick:hover { background: var(--surface-3); color: var(--text); }
  .p-btn-pick .pick-check { display: none; }
  .product-card.selected .p-btn-pick {
    background: var(--wa);
    border-color: var(--wa);
    color: #ffffff;
  }
  .product-card.selected .p-btn-pick .pick-plus { display: none; }
  .product-card.selected .p-btn-pick .pick-check { display: inline-block; }

  .empty-search {
    display: none;
    text-align: center;
    padding: 40px 18px;
    font-size: 13.5px;
    color: var(--muted);
  }

  /* DEDICATED FULL-PAGE PRODUCT VIEW (NOT a modal!) */
  .pd-wrap {
    display: flex;
    flex-direction: column;
    gap: 16px;
    animation: pdFadeIn 0.2s ease;
  }
  @keyframes pdFadeIn {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .pd-nav-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border-radius: 16px;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-xs);
  }
  .pd-back-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 13px;
    border-radius: 10px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
    transition: all 0.14s ease;
    white-space: nowrap;
  }
  .pd-back-btn:hover { background: var(--accent); color: #fff; border-color: var(--accent); }
  .pd-breadcrumb {
    display: none;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--muted);
    min-width: 0;
    flex: 1;
    overflow: hidden;
  }
  @media (min-width: 720px) {
    .pd-breadcrumb { display: flex; }
  }
  .pd-breadcrumb a { text-decoration: none; color: var(--text-2); white-space: nowrap; }
  .pd-breadcrumb a:hover { color: var(--accent-2); }
  .pd-bc-cur {
    color: var(--text);
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pd-hero-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 16px;
    align-items: start;
  }
  @media (min-width: 960px) {
    .pd-hero-grid {
      grid-template-columns: minmax(0, 1.35fr) minmax(350px, 0.9fr);
      gap: 22px;
    }
  }
  .pd-gallery-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .gallery-stage {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 20px;
    overflow: hidden;
    background: #0e1b2a;
    border: 1px solid var(--border-strong);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: var(--shadow-sm);
    cursor: zoom-in;
  }
  .gallery-stage img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
    display: block;
  }
  .gallery-zoom-hint {
    position: absolute;
    bottom: 11px;
    right: 11px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(10, 18, 30, 0.72);
    color: #e2e8f0;
    font-size: 10.5px;
    font-weight: 600;
    border: 1px solid rgba(255, 255, 255, 0.16);
    backdrop-filter: blur(8px);
    pointer-events: none;
  }
  .thumb-row {
    display: flex;
    gap: 9px;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: none;
  }
  .thumb-row::-webkit-scrollbar { display: none; }
  .thumb-btn {
    width: 96px;
    aspect-ratio: 16 / 9;
    border-radius: 12px;
    overflow: hidden;
    border: 2px solid transparent;
    padding: 0;
    cursor: pointer;
    background: #0e1b2a;
    flex-shrink: 0;
    opacity: 0.72;
    transition: all 0.15s ease;
  }
  .thumb-btn:hover { opacity: 1; }
  .thumb-btn.active { border-color: var(--accent); opacity: 1; box-shadow: 0 0 0 2px var(--accent-soft); }
  .thumb-btn img { width: 100%; height: 100%; object-fit: cover; display: block; }

  .pd-info-card {
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  @media (min-width: 960px) {
    .pd-info-card {
      padding: 22px;
      position: sticky;
      top: 78px;
    }
  }
  .pd-meta-row {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }
  .pd-title {
    margin: 0;
    font-size: 19px;
    font-weight: 900;
    color: var(--text);
    line-height: 1.45;
  }
  @media (min-width: 960px) {
    .pd-title { font-size: 22px; }
  }
  .pd-subtitle {
    margin: 0;
    font-size: 13px;
    color: var(--text-2);
    line-height: 1.75;
  }
  .pd-specs-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .pd-spec-tile {
    padding: 10px 12px;
    border-radius: 13px;
    background: var(--surface-2);
    border: 1px solid var(--border);
  }
  .pd-spec-k { font-size: 10.5px; color: var(--muted); }
  .pd-spec-v { font-size: 13px; font-weight: 800; color: var(--text); margin-top: 2px; }
  .pd-cta-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 4px;
  }
  .pd-cta-row {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 7px;
  }
  .pd-mini-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 9px 8px;
    border-radius: 11px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text-2);
    font-size: 11.5px;
    font-weight: 700;
    text-decoration: none;
    cursor: pointer;
    transition: all 0.14s ease;
  }
  .pd-mini-link:hover { background: var(--surface-3); color: var(--text); }

  .pd-section-card {
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  @media (min-width: 960px) {
    .pd-section-card { padding: 22px 24px; }
  }
  .pd-sec-title {
    margin: 0;
    font-size: 15px;
    font-weight: 800;
    color: var(--text);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pd-desc-body {
    margin: 0;
    font-size: 13.5px;
    color: var(--text-2);
    line-height: 1.95;
    max-width: 820px;
  }
  .hl-grid {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: 1fr;
    gap: 9px;
  }
  @media (min-width: 768px) {
    .hl-grid { grid-template-columns: 1fr 1fr; }
  }
  .hl-item {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 11px 13px;
    border-radius: 13px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    font-size: 12.5px;
    color: var(--text-2);
    line-height: 1.7;
  }
  .hl-check {
    width: 20px;
    height: 20px;
    border-radius: 7px;
    background: var(--wa-soft);
    color: var(--wa);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 2px;
  }

  /* Spec Table */
  .spec-table-wrap {
    border: 1px solid var(--border-strong);
    border-radius: 16px;
    overflow-x: auto;
    background: var(--surface);
    -webkit-overflow-scrolling: touch;
  }
  .spec-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    text-align: right;
    min-width: 560px;
  }
  .spec-table th {
    background: var(--surface-3);
    color: var(--text);
    font-weight: 800;
    padding: 11px 13px;
    border-bottom: 1px solid var(--border-strong);
    white-space: nowrap;
  }
  .spec-table td {
    padding: 10px 13px;
    border-bottom: 1px solid var(--border);
    color: var(--text-2);
    white-space: nowrap;
  }
  .spec-table td:first-child, .spec-table th:first-child {
    position: sticky;
    right: 0;
    z-index: 2;
    background: var(--surface);
  }
  .spec-table th:first-child { background: var(--surface-3); }
  .spec-table tr.model-picked td { background: var(--wa-soft); }
  .spec-table tr.model-picked td:first-child { background: var(--surface); }
  .spec-table tr:last-child td { border-bottom: none; }
  .qty-ctrl {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .qty-btn {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    font-weight: 800;
    cursor: pointer;
  }
  .qty-val {
    min-width: 20px;
    text-align: center;
    font-weight: 800;
    font-size: 12.5px;
  }

  /* Related Products */
  .related-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 12px;
  }
  @media (min-width: 580px) {
    .related-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 1040px) {
    .related-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
  }

  /* Lightbox */
  .lightbox {
    position: fixed;
    inset: 0;
    z-index: 95;
    background: rgba(5, 9, 16, 0.94);
    backdrop-filter: blur(8px);
    display: none;
    align-items: center;
    justify-content: center;
    padding: 18px;
    cursor: zoom-out;
  }
  .lightbox.open { display: flex; }
  .lightbox img {
    max-width: 96vw;
    max-height: 90vh;
    border-radius: 14px;
    box-shadow: 0 24px 60px rgba(0,0,0,0.65);
    object-fit: contain;
  }
  .lightbox-close {
    position: fixed;
    top: 16px;
    left: 16px;
    width: 42px;
    height: 42px;
    border-radius: 999px;
    border: 1px solid rgba(255,255,255,0.22);
    background: rgba(15, 23, 42, 0.78);
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  /* Engineering Calculator */
  .calc-layout {
    display: grid;
    grid-template-columns: 1fr;
    gap: 16px;
    align-items: start;
  }
  @media (min-width: 960px) {
    .calc-layout {
      grid-template-columns: 0.92fr 1.25fr;
      gap: 22px;
    }
  }
  .calc-card {
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .calc-subtabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    background: var(--surface-2);
    padding: 4px;
    border-radius: 13px;
    border: 1px solid var(--border);
  }
  .calc-subtab {
    padding: 9px 6px;
    border-radius: 10px;
    border: none;
    background: transparent;
    color: var(--text-2);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .calc-subtab.active {
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 2px 8px rgba(0,0,0,0.08);
  }
  .calc-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .field-box { display: flex; flex-direction: column; gap: 4px; }
  .field-lbl { font-size: 11px; font-weight: 600; color: var(--muted); }
  .field-inp {
    width: 100%;
    padding: 10px 11px;
    border-radius: 11px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    font-size: 13px;
    font-weight: 700;
    outline: none;
  }
  .field-inp:focus { border-color: var(--accent); }
  .calc-results {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }
  @media (min-width: 640px) {
    .calc-results { grid-template-columns: repeat(3, 1fr); }
  }
  .res-tile {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 12px;
  }
  .res-tile.highlight {
    background: var(--accent-soft);
    border-color: var(--accent-border);
  }
  .res-k { font-size: 10.5px; color: var(--muted); margin-bottom: 2px; }
  .res-v { font-size: 14px; font-weight: 800; color: var(--text); }
  .res-sub { font-size: 10.5px; color: var(--text-2); margin-top: 2px; }
  .calc-rec-list { display: flex; flex-direction: column; gap: 8px; }
  .rec-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 13px;
    background: var(--surface-2);
    border: 1px solid var(--border);
  }
  .rec-info { min-width: 0; }
  .rec-title { font-size: 12.5px; font-weight: 800; color: var(--text); }
  .rec-meta { font-size: 11px; color: var(--muted); }
  .rec-btns { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .mini-btn {
    padding: 6px 10px;
    border-radius: 9px;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text-2);
    text-decoration: none;
    white-space: nowrap;
  }
  .mini-btn.wa {
    background: var(--wa-soft);
    border-color: var(--wa-border);
    color: var(--wa);
  }

  /* Inquiry Basket Slide-up Drawer (strictly for Cart) */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: rgba(7, 11, 20, 0.7);
    backdrop-filter: blur(5px);
    -webkit-backdrop-filter: blur(5px);
    display: none;
    align-items: flex-end;
    justify-content: center;
  }
  @media (min-width: 640px) {
    .modal-backdrop { align-items: center; padding: 18px; }
  }
  .modal-backdrop.open { display: flex; }
  .detail-sheet {
    width: 100%;
    max-width: 580px;
    max-height: 88vh;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 24px 24px 0 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: 0 25px 60px rgba(0, 0, 0, 0.45);
  }
  @media (min-width: 640px) {
    .detail-sheet { border-radius: 22px; }
  }
  .sheet-head {
    padding: 13px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .sheet-head-title { font-size: 14px; font-weight: 800; color: var(--text); }
  .sheet-body {
    padding: 16px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .sheet-foot {
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--border);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .sheet-foot .btn { flex: 1; }

  /* Office Footer Card */
  .office-card {
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 13px;
  }
  @media (min-width: 960px) {
    .office-card { padding: 22px 24px; }
  }
  .office-top-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 12px;
    align-items: center;
  }
  @media (min-width: 900px) {
    .office-top-grid { grid-template-columns: 1fr 1.2fr; gap: 20px; }
  }
  .office-title { font-size: 14.5px; font-weight: 800; color: var(--text); }
  .office-addr { font-size: 12.5px; color: var(--muted); margin: 3px 0 0; }
  .office-phones { display: flex; flex-wrap: wrap; gap: 8px; }
  .office-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 12px;
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    color: var(--text);
    text-decoration: none;
    font-size: 12.5px;
    font-weight: 700;
  }
  .priority-line {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 13px 15px;
    border-radius: 15px;
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
  }
  @media (min-width: 560px) {
    .priority-line {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
    }
  }
  .priority-info { display: flex; flex-direction: column; gap: 3px; }
  .priority-badge {
    display: inline-flex;
    align-self: flex-start;
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 800;
    background: var(--accent);
    color: #ffffff;
  }
  .priority-num { font-size: 17px; font-weight: 900; color: var(--text); letter-spacing: 0.02em; }
  .priority-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .p-contact-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 8px 13px;
    border-radius: 11px;
    text-decoration: none;
    font-size: 12px;
    font-weight: 700;
    flex: 1;
    min-width: 82px;
    border: 1px solid transparent;
  }
  .p-contact-btn.p-call { background: var(--accent); color: #ffffff; }
  .p-contact-btn.p-wa { background: var(--wa); color: #ffffff; }
  .p-contact-btn.p-sms { background: var(--surface); color: var(--text); border-color: var(--border-strong); }
  .office-mobile-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px 5px 6px;
    border-radius: 12px;
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
  }
  .office-chip-main {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text);
    text-decoration: none;
    font-size: 12.5px;
    font-weight: 700;
  }
  .office-chip-sub {
    padding: 4px 8px;
    border-radius: 8px;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    color: var(--text-2);
    text-decoration: none;
    font-size: 11px;
    font-weight: 700;
  }
  .office-chip-sub.wa {
    background: var(--wa-soft);
    border-color: var(--wa-border);
    color: var(--wa);
  }

  /* Bottom Bar (Full frosted dock on mobile, sleek floating pill on desktop) */
  .bottom-bar {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 45;
    padding: 9px 12px calc(9px + env(safe-area-inset-bottom));
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-top: 1px solid var(--border-strong);
    display: flex;
    justify-content: center;
  }
  html.dark .bottom-bar { background: rgba(12, 17, 27, 0.92); }
  @media (min-width: 1040px) {
    .bottom-bar {
      bottom: 18px;
      left: 50%;
      right: auto;
      transform: translateX(-50%);
      padding: 8px 10px;
      border-radius: 999px;
      border: 1px solid var(--border-strong);
      box-shadow: 0 18px 40px -14px rgba(0, 0, 0, 0.38);
      max-width: 720px;
    }
    .bottom-inner { width: auto; }
    .bottom-inner .btn-wa { border-radius: 999px; padding: 10px 22px; }
    .bottom-quick-btn, .basket-review-btn { border-radius: 999px; }
  }
  .bottom-inner {
    width: 100%;
    max-width: 680px;
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .bottom-inner .btn-wa { flex: 1; padding: 10px 14px; font-size: 12.5px; }
  .bottom-quick-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    text-decoration: none;
    font-size: 12px;
    font-weight: 700;
    flex-shrink: 0;
  }
  .basket-review-btn {
    display: none;
    align-items: center;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--accent-border);
    background: var(--accent-soft);
    color: var(--accent-2);
    font-size: 12px;
    font-weight: 800;
    cursor: pointer;
    flex-shrink: 0;
  }
  .basket-review-btn.show { display: inline-flex; }

  .toast {
    position: fixed;
    top: 66px;
    left: 50%;
    transform: translateX(-50%);
    background: #0f172a;
    color: #f8fafc;
    padding: 8px 18px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 12px 30px rgba(0,0,0,0.28);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease;
    z-index: 100;
    white-space: nowrap;
  }
  .toast.show { opacity: 1; }
"""


_CATALOG_JS = """
(function() {
  var DATA = __JS_PAYLOAD__;
  var productById = {};
  (DATA.products || []).forEach(function(p) { productById[p.id] = p; });

  function toFaNum(n) {
    return String(n).replace(/\\d/g, function(d) { return '۰۱۲۳۴۵۶۷۸۹'[Number(d)]; });
  }
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var toastEl = document.getElementById('toast');
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(window.__tTimer);
    window.__tTimer = setTimeout(function() { toastEl.classList.remove('show'); }, 2300);
  }

  var pingedSet = {};
  function sendPing(action, detail) {
    if (!DATA.pingBase) return;
    var key = action + ':' + (detail || '');
    if (pingedSet[key]) return;
    pingedSet[key] = true;
    var url = DATA.pingBase + '?a=' + encodeURIComponent(action);
    if (detail) url += '&p=' + encodeURIComponent(String(detail).slice(0, 140));
    try {
      if (navigator.sendBeacon) navigator.sendBeacon(url);
      else fetch(url, { method: 'POST', keepalive: true });
    } catch (e) {}
  }

  function buildWaUrl(summary, msg) {
    if (DATA.tracked && DATA.waBase) {
      return DATA.waBase + '?p=' + encodeURIComponent(String(summary || '').slice(0, 120)) + '&m=' + encodeURIComponent(String(msg || '').slice(0, 300));
    }
    if (DATA.waBase) {
      return DATA.waBase + '?text=' + encodeURIComponent(String(msg || ''));
    }
    return '#';
  }

  function getProductUrl(pid) {
    return DATA.productUrlPrefix + encodeURIComponent(pid);
  }

  // Theme toggle
  var themeBtn = document.getElementById('themeBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', function() {
      var isDark = document.documentElement.classList.toggle('dark');
      try { localStorage.setItem('rahab_cat_theme', isDark ? 'dark' : 'light'); } catch (e) {}
    });
  }

  // Top share button
  var shareBtn = document.getElementById('shareBtn');
  if (shareBtn) {
    shareBtn.addEventListener('click', function() {
      var shareData = { title: document.title, url: window.location.href };
      if (navigator.share) {
        navigator.share(shareData).catch(function() {});
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(window.location.href).then(function() {
          showToast('لینک صفحه کپی شد');
        }).catch(function() {});
      }
    });
  }

  // Call/SMS click pings
  document.addEventListener('click', function(ev) {
    var el = ev.target.closest ? ev.target.closest('[data-ping]') : null;
    if (!el) return;
    var u = el.getAttribute('data-ping');
    if (!u) return;
    try {
      if (navigator.sendBeacon) navigator.sendBeacon(u);
      else fetch(u, { method: 'POST', keepalive: true });
    } catch (e) {}
  });

  // Main Views: catalog | calculator | product
  var heroEl = document.getElementById('heroSection');
  var modeTabsEl = document.getElementById('modeTabsBar');
  var catalogPanel = document.getElementById('view-catalog');
  var calcPanel = document.getElementById('view-calculator');
  var productPanel = document.getElementById('view-product');
  var lastListScrollY = 0;
  var currentView = DATA.initialProductId ? 'product' : 'catalog';
  var currentProductId = DATA.initialProductId || null;

  function syncNavTabs(viewName) {
    var navBtns = document.querySelectorAll('[data-view-tab]');
    for (var i = 0; i < navBtns.length; i++) {
      var t = navBtns[i].getAttribute('data-view-tab');
      navBtns[i].classList.toggle('active', t === viewName);
    }
    if (heroEl) heroEl.classList.toggle('is-hidden', viewName === 'product');
    if (modeTabsEl) modeTabsEl.classList.toggle('is-hidden', viewName === 'product');
    if (catalogPanel) catalogPanel.classList.toggle('active', viewName === 'catalog');
    if (calcPanel) calcPanel.classList.toggle('active', viewName === 'calculator');
    if (productPanel) productPanel.classList.toggle('active', viewName === 'product');
  }

  function showCatalogView(pushUrl, restoreScroll) {
    currentView = 'catalog';
    currentProductId = null;
    document.title = DATA.brand + ' — ویترین محصولات و محاسبه‌گر استخر و سونا';
    syncNavTabs('catalog');
    if (pushUrl) {
      try { history.pushState({ view: 'catalog' }, '', DATA.homeUrl); } catch (e) {}
    }
    if (restoreScroll) {
      window.scrollTo({ top: lastListScrollY || 0, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function showCalculatorView(pushUrl) {
    if (currentView === 'catalog') lastListScrollY = window.scrollY || 0;
    currentView = 'calculator';
    currentProductId = null;
    document.title = 'محاسبه‌گر مهندسی | ' + DATA.brand;
    syncNavTabs('calculator');
    if (pushUrl) {
      try { history.pushState({ view: 'calculator' }, '', DATA.homeUrl + '#calculator'); } catch (e) {}
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    runCalculator(true);
  }

  var viewTriggers = document.querySelectorAll('[data-view-tab]');
  for (var vt = 0; vt < viewTriggers.length; vt++) {
    viewTriggers[vt].addEventListener('click', function() {
      var target = this.getAttribute('data-view-tab') || 'catalog';
      if (target === 'calculator') showCalculatorView(true);
      else showCatalogView(true, false);
    });
  }

  var brandLogoLink = document.getElementById('brandHomeLink');
  if (brandLogoLink) {
    brandLogoLink.addEventListener('click', function(ev) {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      ev.preventDefault();
      showCatalogView(true, false);
    });
  }

  // Filter & Search (syncs mobile pills + desktop sidebar)
  var activeBrand = 'all';
  var activeCat = 'all';
  var cards = Array.prototype.slice.call(document.querySelectorAll('#productGrid .product-card'));
  var searchInput = document.getElementById('searchInput');
  var emptyEl = document.getElementById('emptySearch');
  var resultCountEl = document.getElementById('resultCount');
  var resetFilterBtn = document.getElementById('resetFilterBtn');

  function syncActiveFilterButtons() {
    var bBtns = document.querySelectorAll('[data-brand-filter]');
    for (var i = 0; i < bBtns.length; i++) {
      bBtns[i].classList.toggle('active', bBtns[i].getAttribute('data-brand-filter') === activeBrand);
    }
    var cBtns = document.querySelectorAll('[data-filter]');
    for (var j = 0; j < cBtns.length; j++) {
      var f = cBtns[j].getAttribute('data-filter') || 'all';
      var isAct = f === activeCat;
      cBtns[j].classList.toggle('active', isAct);
      if (f === 'all') {
        cBtns[j].style.display = '';
      } else {
        var hasItem = cards.some(function(c) {
          var okB = activeBrand === 'all' || c.getAttribute('data-brand') === activeBrand;
          return okB && c.getAttribute('data-cat') === f;
        });
        cBtns[j].style.display = hasItem ? '' : 'none';
      }
    }
  }

  function applyFilter() {
    // If current category has no items in chosen brand, reset category to all
    if (activeCat !== 'all') {
      var stillExists = cards.some(function(c) {
        var okB = activeBrand === 'all' || c.getAttribute('data-brand') === activeBrand;
        return okB && c.getAttribute('data-cat') === activeCat;
      });
      if (!stillExists) activeCat = 'all';
    }
    syncActiveFilterButtons();
    var q = (searchInput ? searchInput.value : '').trim().toLowerCase();
    var visible = 0;
    cards.forEach(function(c) {
      var okBrand = activeBrand === 'all' || c.getAttribute('data-brand') === activeBrand;
      var okCat = activeCat === 'all' || c.getAttribute('data-cat') === activeCat;
      var okQ = !q || (c.getAttribute('data-search') || '').indexOf(q) !== -1;
      var show = okBrand && okCat && okQ;
      c.classList.toggle('hidden', !show);
      if (show) visible++;
    });
    if (emptyEl) emptyEl.style.display = visible === 0 ? 'block' : 'none';
    if (resultCountEl) {
      resultCountEl.innerHTML = 'نمایش <strong>' + toFaNum(visible) + '</strong> از ' + toFaNum(cards.length) + ' محصول';
    }
    if (resetFilterBtn) {
      resetFilterBtn.classList.toggle('show', activeBrand !== 'all' || activeCat !== 'all' || Boolean(q));
    }
  }

  document.addEventListener('click', function(ev) {
    var bBtn = ev.target.closest ? ev.target.closest('[data-brand-filter]') : null;
    if (bBtn) {
      activeBrand = bBtn.getAttribute('data-brand-filter') || 'all';
      applyFilter();
      try { bBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) {}
      return;
    }
    var cBtn = ev.target.closest ? ev.target.closest('[data-filter]') : null;
    if (cBtn) {
      activeCat = cBtn.getAttribute('data-filter') || 'all';
      applyFilter();
      if (cBtn.classList.contains('cat-pill')) {
        try { cBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) {}
      }
      if (currentView !== 'catalog') showCatalogView(true, false);
    }
  });
  if (searchInput) searchInput.addEventListener('input', applyFilter);
  if (resetFilterBtn) {
    resetFilterBtn.addEventListener('click', function() {
      activeBrand = 'all';
      activeCat = 'all';
      if (searchInput) searchInput.value = '';
      applyFilter();
    });
  }

  // Inquiry Basket (persists in localStorage lightly per browser)
  var basket = [];
  try {
    var savedB = localStorage.getItem('rahab_cat_basket_v1');
    if (savedB) {
      var parsed = JSON.parse(savedB);
      if (Array.isArray(parsed)) basket = parsed;
    }
  } catch (e) {}

  var floatingWaBtn = document.getElementById('floatingWaBtn');
  var floatingWaLabel = document.getElementById('floatingWaLabel');
  var openBasketBtn = document.getElementById('openBasketBtn');
  var basketCountBadge = document.getElementById('basketCountBadge');
  var defaultWaHref = floatingWaBtn ? floatingWaBtn.getAttribute('href') : '';

  function findBasketIdx(key) {
    for (var i = 0; i < basket.length; i++) {
      if (basket[i].key === key) return i;
    }
    return -1;
  }

  function setBasketQty(key, label, productId, qty) {
    var idx = findBasketIdx(key);
    if (qty <= 0) {
      if (idx >= 0) basket.splice(idx, 1);
    } else if (idx >= 0) {
      basket[idx].qty = qty;
    } else {
      basket.push({ key: key, label: label, productId: productId, qty: qty });
    }
    try { localStorage.setItem('rahab_cat_basket_v1', JSON.stringify(basket)); } catch (e) {}
    syncBasketUI();
  }

  function syncBasketUI() {
    cards.forEach(function(card) {
      var pid = card.getAttribute('data-pid') || '';
      var hasAny = basket.some(function(item) { return item.productId === pid; });
      card.classList.toggle('selected', hasAny);
      var lbl = card.querySelector('.pick-label');
      if (lbl) lbl.textContent = hasAny ? 'در سبد' : 'استعلام';
    });

    var famBtn = document.getElementById('pdPickFamilyBtn');
    if (famBtn && currentProductId) {
      var pKey = 'prod:' + currentProductId;
      var inB = basket.some(function(item) { return item.key === pKey; });
      famBtn.classList.toggle('is-picked', inB);
      famBtn.textContent = inB ? '✓ موجود در سبد استعلام (حذف / تغییر)' : '+ افزودن کلی محصول به سبد استعلام';
    }

    var totalUnits = basket.reduce(function(acc, it) { return acc + it.qty; }, 0);
    if (openBasketBtn && basketCountBadge) {
      openBasketBtn.classList.toggle('show', basket.length > 0);
      basketCountBadge.textContent = toFaNum(basket.length) + ' قلم (' + toFaNum(totalUnits) + ')';
    }

    if (!floatingWaBtn || !floatingWaLabel) return;
    if (basket.length === 0) {
      floatingWaBtn.setAttribute('href', defaultWaHref);
      floatingWaLabel.textContent = 'واتساپ (تیم فروش)';
      return;
    }
    var lines = basket.map(function(it, idx) {
      return (idx + 1) + '. ' + it.label + (it.qty > 1 ? ' (' + toFaNum(it.qty) + ' عدد)' : '');
    }).join('\\n');
    var msg = 'سلام و وقت بخیر (تیم فروش)، از ویترین محصولات ' + DATA.brand + ' برای استعلام قیمت همکاری این موارد پیام می‌دم:\\n' + lines;
    var summary = 'سبد استعلام: ' + basket.map(function(it) { return it.label + '×' + it.qty; }).join('، ');
    floatingWaBtn.setAttribute('href', buildWaUrl(summary, msg));
    floatingWaLabel.textContent = 'ارسال ' + toFaNum(basket.length) + ' مورد در واتساپ';
  }

  // Product card pick buttons + link navigation interception
  document.addEventListener('click', function(ev) {
    var pickBtn = ev.target.closest ? ev.target.closest('[data-pick-btn]') : null;
    if (pickBtn) {
      ev.preventDefault();
      ev.stopPropagation();
      var card = pickBtn.closest('.product-card');
      if (!card) return;
      var pid = card.getAttribute('data-pid') || '';
      var title = card.getAttribute('data-ptitle') || '';
      var key = 'prod:' + pid;
      var idx = findBasketIdx(key);
      if (idx >= 0) {
        setBasketQty(key, title, pid, 0);
        showToast('از سبد استعلام حذف شد');
      } else {
        setBasketQty(key, title, pid, 1);
        showToast('به سبد استعلام اضافه شد');
      }
      return;
    }

    var pLink = ev.target.closest ? ev.target.closest('[data-open-product]') : null;
    if (pLink) {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      var pidTarget = pLink.getAttribute('data-open-product');
      if (pidTarget && productById[pidTarget]) {
        ev.preventDefault();
        openProductPage(pidTarget, true);
      }
    }
  });

  // Lightbox
  var lightbox = document.getElementById('imgLightbox');
  var lightboxImg = document.getElementById('imgLightboxTarget');
  function openLightbox(src) {
    if (!lightbox || !lightboxImg || !src) return;
    lightboxImg.src = src;
    lightbox.classList.add('open');
    document.body.classList.add('lightbox-open');
  }
  function closeLightbox() {
    if (!lightbox) return;
    lightbox.classList.remove('open');
    document.body.classList.remove('lightbox-open');
  }
  if (lightbox) {
    lightbox.addEventListener('click', closeLightbox);
  }

  // Dedicated Full-Page Product Renderer
  function renderModelsTableHtml(prod) {
    if (!prod.models || prod.models.length === 0) return '';
    var cols = (prod.spec_columns && prod.spec_columns.length > 0) ? prod.spec_columns : ['مدل', 'مشخصات'];
    var ths = cols.map(function(c) { return '<th>' + escHtml(c) + '</th>'; }).join('') + '<th>انتخاب برای استعلام</th>';
    var trs = prod.models.map(function(m) {
      var mKey = 'model:' + prod.id + ':' + m.code;
      var idx = findBasketIdx(mKey);
      var qty = idx >= 0 ? basket[idx].qty : 0;
      var cells = (m.cells && m.cells.length > 0) ? m.cells : [m.code];
      var tds = '';
      for (var c = 0; c < cols.length; c++) {
        var val = cells[c] != null ? cells[c] : '—';
        tds += c === 0 ? '<td><strong dir="ltr">' + escHtml(val) + '</strong></td>' : '<td>' + escHtml(val) + '</td>';
      }
      var ctrl = qty > 0
        ? '<div class="qty-ctrl"><button type="button" class="qty-btn" data-m-dec="' + escHtml(m.code) + '">-</button><span class="qty-val">' + toFaNum(qty) + '</span><button type="button" class="qty-btn" data-m-inc="' + escHtml(m.code) + '">+</button></div>'
        : '<button type="button" class="mini-btn wa" data-m-inc="' + escHtml(m.code) + '">+ افزودن مدل</button>';
      return '<tr class="' + (qty > 0 ? 'model-picked' : '') + '">' + tds + '<td>' + ctrl + '</td></tr>';
    }).join('');
    return '<div class="surface pd-section-card">' +
      '<h2 class="pd-sec-title">جدول مدل‌ها و مشخصات فنی</h2>' +
      '<p style="margin:-6px 0 0;font-size:12px;color:var(--muted);">مدل و تعداد موردنظر را انتخاب کنید تا مستقیم به سبد استعلام واتساپ اضافه شود.</p>' +
      '<div class="spec-table-wrap"><table class="spec-table"><thead><tr>' + ths + '</tr></thead><tbody>' + trs + '</tbody></table></div>' +
    '</div>';
  }

  function renderRelatedHtml(prod) {
    var rel = (DATA.products || []).filter(function(x) {
      return x.id !== prod.id && x.category_id === prod.category_id;
    }).slice(0, 4);
    if (rel.length === 0) return '';
    var cardsHtml = rel.map(function(rp) {
      var vis = (rp.images && rp.images.length > 0)
        ? '<img src="' + escHtml(rp.images[0]) + '" alt="' + escHtml(rp.title) + '" loading="lazy" class="p-photo" />'
        : '<div class="p-schematic cat-' + escHtml(rp.category_icon) + '">' + rp.fallback_svg + '</div>';
      return '<article class="product-card" data-pid="' + escHtml(rp.id) + '" data-ptitle="' + escHtml(rp.title) + '">' +
        '<a href="' + escHtml(getProductUrl(rp.id)) + '" class="p-media" data-open-product="' + escHtml(rp.id) + '">' + vis +
          '<div class="p-media-top"><span class="p-brand-tag">' + escHtml(rp.brand) + '</span></div>' +
        '</a>' +
        '<div class="p-body">' +
          '<h3 class="p-title"><a href="' + escHtml(getProductUrl(rp.id)) + '" data-open-product="' + escHtml(rp.id) + '">' + escHtml(rp.title) + '</a></h3>' +
          '<div class="p-actions" style="grid-template-columns:1fr;">' +
            '<a href="' + escHtml(getProductUrl(rp.id)) + '" class="p-btn-detail" data-open-product="' + escHtml(rp.id) + '">مشاهده مشخصات و مدل‌ها</a>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('');
    return '<div class="surface pd-section-card">' +
      '<h2 class="pd-sec-title">محصولات مشابه در دسته ' + escHtml(prod.category_title) + '</h2>' +
      '<div class="related-grid">' + cardsHtml + '</div>' +
    '</div>';
  }

  function bindProductPageEvents(prod) {
    var backBtn = document.getElementById('pdBackBtn');
    if (backBtn) {
      backBtn.addEventListener('click', function(ev) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
        ev.preventDefault();
        showCatalogView(true, true);
      });
    }
    var catBcLink = document.getElementById('pdCatBcLink');
    if (catBcLink) {
      catBcLink.addEventListener('click', function(ev) {
        ev.preventDefault();
        activeBrand = 'all';
        activeCat = prod.category_id || 'all';
        applyFilter();
        showCatalogView(true, false);
      });
    }
    var homeBcLink = document.getElementById('pdHomeBcLink');
    if (homeBcLink) {
      homeBcLink.addEventListener('click', function(ev) {
        ev.preventDefault();
        showCatalogView(true, false);
      });
    }

    var stageEl = document.getElementById('pdGalleryStage');
    if (stageEl) {
      stageEl.addEventListener('click', function() {
        var img = document.getElementById('pdMainImg');
        if (img && img.src) openLightbox(img.src);
      });
    }

    var thumbBtns = productPanel ? productPanel.querySelectorAll('[data-thumb-src]') : [];
    for (var t = 0; t < thumbBtns.length; t++) {
      thumbBtns[t].addEventListener('click', function() {
        var src = this.getAttribute('data-thumb-src');
        var mainImg = document.getElementById('pdMainImg');
        if (mainImg && src) mainImg.src = src;
        for (var k = 0; k < thumbBtns.length; k++) thumbBtns[k].classList.remove('active');
        this.classList.add('active');
      });
    }

    var copyBtn = document.getElementById('pdCopyLinkBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function() {
        var shareUrl = window.location.origin + getProductUrl(prod.id);
        if (navigator.share) {
          navigator.share({ title: prod.title, url: shareUrl }).catch(function() {});
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(shareUrl).then(function() {
            showToast('لینک مستقیم این محصول کپی شد');
          }).catch(function() {});
        }
      });
    }

    var famBtn = document.getElementById('pdPickFamilyBtn');
    if (famBtn) {
      famBtn.addEventListener('click', function() {
        var key = 'prod:' + prod.id;
        var curIdx = findBasketIdx(key);
        if (curIdx >= 0) {
          setBasketQty(key, prod.title, prod.id, 0);
          showToast('از سبد استعلام حذف شد');
        } else {
          setBasketQty(key, prod.title, prod.id, 1);
          showToast('به سبد استعلام اضافه شد');
        }
      });
    }

    function bindSteppers() {
      var box = document.getElementById('pdModelsBox');
      if (!box) return;
      box.innerHTML = renderModelsTableHtml(prod);
      var incBtns = box.querySelectorAll('[data-m-inc]');
      var decBtns = box.querySelectorAll('[data-m-dec]');
      for (var a = 0; a < incBtns.length; a++) {
        incBtns[a].addEventListener('click', function() {
          var mCode = this.getAttribute('data-m-inc');
          var mKey = 'model:' + prod.id + ':' + mCode;
          var curIdx = findBasketIdx(mKey);
          var nextQty = (curIdx >= 0 ? basket[curIdx].qty : 0) + 1;
          setBasketQty(mKey, prod.title + ' — مدل ' + mCode, prod.id, nextQty);
          showToast('مدل ' + mCode + ' به سبد استعلام اضافه شد');
          bindSteppers();
        });
      }
      for (var b = 0; b < decBtns.length; b++) {
        decBtns[b].addEventListener('click', function() {
          var mCode = this.getAttribute('data-m-dec');
          var mKey = 'model:' + prod.id + ':' + mCode;
          var curIdx = findBasketIdx(mKey);
          var nextQty = (curIdx >= 0 ? basket[curIdx].qty : 0) - 1;
          setBasketQty(mKey, prod.title + ' — مدل ' + mCode, prod.id, nextQty);
          bindSteppers();
        });
      }
    }
    bindSteppers();
  }

  function openProductPage(pid, pushUrl) {
    var prod = productById[pid];
    if (!prod || !productPanel) return;
    if (currentView === 'catalog') lastListScrollY = window.scrollY || 0;
    currentView = 'product';
    currentProductId = pid;
    sendPing('product', prod.title);
    document.title = prod.title + ' | ' + DATA.brand;

    var hasImg = prod.images && prod.images.length > 0;
    var stageHtml = hasImg
      ? '<img id="pdMainImg" src="' + escHtml(prod.images[0]) + '" alt="' + escHtml(prod.title) + '" /><span class="gallery-zoom-hint">کلیک برای بزرگ‌نمایی</span>'
      : '<div class="p-schematic cat-' + escHtml(prod.category_icon) + '" style="width:100%;height:100%;">' + prod.fallback_svg + '</div>';

    var thumbsHtml = '';
    if (prod.images && prod.images.length > 1) {
      thumbsHtml = '<div class="thumb-row">' + prod.images.map(function(u, idx) {
        return '<button type="button" class="thumb-btn' + (idx === 0 ? ' active' : '') + '" data-thumb-src="' + escHtml(u) + '"><img src="' + escHtml(u) + '" alt="" /></button>';
      }).join('') + '</div>';
    }

    var specsHtml = '';
    if (prod.quick_specs && prod.quick_specs.length > 0) {
      specsHtml = '<div class="pd-specs-grid">' + prod.quick_specs.map(function(qs) {
        return '<div class="pd-spec-tile"><div class="pd-spec-k">' + escHtml(qs.label) + '</div><div class="pd-spec-v">' + escHtml(qs.value) + '</div></div>';
      }).join('') + '</div>';
    }

    var hlHtml = '';
    if (prod.highlights && prod.highlights.length > 0) {
      hlHtml = '<div class="surface pd-section-card">' +
        '<h2 class="pd-sec-title">ویژگی‌های فنی و مزایای مهندسی</h2>' +
        '<ul class="hl-grid">' + prod.highlights.map(function(h) {
          return '<li class="hl-item"><span class="hl-check">✓</span><span>' + escHtml(h) + '</span></li>';
        }).join('') + '</ul>' +
      '</div>';
    }

    var singleWaHref = buildWaUrl(prod.title, prod.wa_text);
    var callHref = DATA.callPhone ? ('tel:' + DATA.callPhone) : '';
    var smsHref = DATA.smsPhone ? ('sms:' + DATA.smsPhone) : '';

    productPanel.innerHTML =
      '<div class="pd-wrap">' +
        '<div class="pd-nav-bar">' +
          '<a href="' + escHtml(DATA.homeUrl) + '" class="pd-back-btn" id="pdBackBtn">← بازگشت به همه محصولات</a>' +
          '<nav class="pd-breadcrumb" aria-label="مسیر">' +
            '<a href="' + escHtml(DATA.homeUrl) + '" id="pdHomeBcLink">ویترین ' + escHtml(DATA.brand) + '</a>' +
            '<span>/</span>' +
            '<a href="' + escHtml(DATA.homeUrl) + '" id="pdCatBcLink">' + escHtml(prod.category_title) + '</a>' +
            '<span>/</span>' +
            '<span class="pd-bc-cur">' + escHtml(prod.title) + '</span>' +
          '</nav>' +
        '</div>' +

        '<div class="pd-hero-grid">' +
          '<div class="pd-gallery-card">' +
            '<div class="gallery-stage" id="pdGalleryStage">' + stageHtml + '</div>' +
            thumbsHtml +
          '</div>' +

          '<aside class="surface pd-info-card">' +
            '<div class="pd-meta-row">' +
              '<span class="p-brand-tag">' + escHtml(prod.brand) + '</span>' +
              (prod.badge ? '<span class="p-badge">' + escHtml(prod.badge) + '</span>' : '') +
              (prod.series_code ? '<span class="p-series" dir="ltr" style="max-width:none;">' + escHtml(prod.series_code) + '</span>' : '') +
            '</div>' +
            '<h1 class="pd-title">' + escHtml(prod.title) + '</h1>' +
            (prod.subtitle ? '<p class="pd-subtitle">' + escHtml(prod.subtitle) + '</p>' : '') +
            specsHtml +
            '<div class="pd-cta-stack">' +
              (DATA.hasWa ? '<a class="btn btn-wa" href="' + escHtml(singleWaHref) + '">استعلام فوری قیمت در واتساپ</a>' : '') +
              '<button type="button" class="btn btn-outline" id="pdPickFamilyBtn">+ افزودن کلی محصول به سبد استعلام</button>' +
              '<div class="pd-cta-row">' +
                (callHref ? '<a class="pd-mini-link" href="' + escHtml(callHref) + '"' + (DATA.pingBase ? ' data-ping="' + escHtml(DATA.pingBase + '?a=call') + '"' : '') + '>تماس مستقیم</a>' : '<span></span>') +
                (smsHref ? '<a class="pd-mini-link" href="' + escHtml(smsHref) + '"' + (DATA.pingBase ? ' data-ping="' + escHtml(DATA.pingBase + '?a=sms') + '"' : '') + '>ارسال پیامک</a>' : '<span></span>') +
                '<button type="button" class="pd-mini-link" id="pdCopyLinkBtn">کپی لینک</button>' +
              '</div>' +
            '</div>' +
          '</aside>' +
        '</div>' +

        '<div class="surface pd-section-card">' +
          '<h2 class="pd-sec-title">معرفی و توضیحات تخصصی</h2>' +
          '<p class="pd-desc-body">' + escHtml(prod.description || prod.subtitle) + '</p>' +
        '</div>' +

        hlHtml +
        '<div id="pdModelsBox"></div>' +
        renderRelatedHtml(prod) +
      '</div>';

    bindProductPageEvents(prod);
    syncNavTabs('product');
    syncBasketUI();
    if (pushUrl) {
      try { history.pushState({ view: 'product', pid: pid }, '', getProductUrl(pid)); } catch (e) {}
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  // If server pre-rendered a product page, wire up events immediately!
  // Server already recorded the SSR product view, so mark it as pinged to avoid double-counting.
  if (DATA.initialProductId && productById[DATA.initialProductId]) {
    bindProductPageEvents(productById[DATA.initialProductId]);
    pingedSet['product:' + (productById[DATA.initialProductId].title || '')] = true;
  }

  window.addEventListener('popstate', function() {
    var path = window.location.pathname || '';
    var pMatch = path.match(/\\/p\\/([^/?#]+)/);
    if (pMatch && pMatch[1]) {
      var pid = decodeURIComponent(pMatch[1]);
      if (productById[pid]) {
        openProductPage(pid, false);
        return;
      }
    }
    if ((window.location.hash || '') === '#calculator') {
      showCalculatorView(false);
      return;
    }
    showCatalogView(false, true);
  });

  // Basket Drawer
  var basketModal = document.getElementById('basketModal');
  var basketModalBody = document.getElementById('basketModalBody');
  var basketModalWaBtn = document.getElementById('basketModalWaBtn');

  function renderBasketModal() {
    if (!basketModalBody) return;
    if (basket.length === 0) {
      basketModalBody.innerHTML = '<div style="text-align:center;padding:24px 12px;font-size:13px;color:var(--muted);">هنوز محصول یا مدلی به سبد استعلام اضافه نشده است.</div>';
      return;
    }
    basketModalBody.innerHTML = basket.map(function(it, idx) {
      return '<div class="rec-row">' +
        '<div class="rec-info"><div class="rec-title">' + escHtml(it.label) + '</div></div>' +
        '<div class="qty-ctrl">' +
          '<button type="button" class="qty-btn" data-b-dec="' + idx + '">-</button>' +
          '<span class="qty-val">' + toFaNum(it.qty) + '</span>' +
          '<button type="button" class="qty-btn" data-b-inc="' + idx + '">+</button>' +
        '</div>' +
      '</div>';
    }).join('');
    var incB = basketModalBody.querySelectorAll('[data-b-inc]');
    var decB = basketModalBody.querySelectorAll('[data-b-dec]');
    for (var i = 0; i < incB.length; i++) {
      incB[i].addEventListener('click', function() {
        var idx = Number(this.getAttribute('data-b-inc'));
        if (basket[idx]) {
          basket[idx].qty += 1;
          try { localStorage.setItem('rahab_cat_basket_v1', JSON.stringify(basket)); } catch (e) {}
          syncBasketUI();
          renderBasketModal();
        }
      });
    }
    for (var j = 0; j < decB.length; j++) {
      decB[j].addEventListener('click', function() {
        var idx = Number(this.getAttribute('data-b-dec'));
        if (basket[idx]) {
          basket[idx].qty -= 1;
          if (basket[idx].qty <= 0) basket.splice(idx, 1);
          try { localStorage.setItem('rahab_cat_basket_v1', JSON.stringify(basket)); } catch (e) {}
          syncBasketUI();
          renderBasketModal();
        }
      });
    }
    if (basketModalWaBtn && floatingWaBtn) {
      basketModalWaBtn.setAttribute('href', floatingWaBtn.getAttribute('href') || '#');
    }
  }

  if (openBasketBtn && basketModal) {
    openBasketBtn.addEventListener('click', function() {
      renderBasketModal();
      basketModal.classList.add('open');
    });
  }
  var basketCloseBtn = document.getElementById('basketCloseBtn');
  if (basketCloseBtn && basketModal) {
    basketCloseBtn.addEventListener('click', function() { basketModal.classList.remove('open'); });
  }
  if (basketModal) {
    basketModal.addEventListener('click', function(ev) {
      if (ev.target === basketModal) basketModal.classList.remove('open');
    });
  }
  var basketClearAllBtn = document.getElementById('basketClearAllBtn');
  if (basketClearAllBtn) {
    basketClearAllBtn.addEventListener('click', function() {
      basket = [];
      try { localStorage.setItem('rahab_cat_basket_v1', '[]'); } catch (e) {}
      syncBasketUI();
      renderBasketModal();
      if (basketModal) basketModal.classList.remove('open');
    });
  }

  // Engineering Calculator (Pool / Jacuzzi / Sauna)
  var currentCalcType = 'pool';
  var calcSubBtns = document.querySelectorAll('[data-calc-type]');
  for (var cs = 0; cs < calcSubBtns.length; cs++) {
    calcSubBtns[cs].addEventListener('click', function() {
      currentCalcType = this.getAttribute('data-calc-type') || 'pool';
      for (var k = 0; k < calcSubBtns.length; k++) {
        calcSubBtns[k].classList.toggle('active', calcSubBtns[k].getAttribute('data-calc-type') === currentCalcType);
      }
      var pBox = document.getElementById('calcInputsPool');
      var jBox = document.getElementById('calcInputsJacuzzi');
      var sBox = document.getElementById('calcInputsSauna');
      if (pBox) pBox.style.display = currentCalcType === 'pool' ? 'grid' : 'none';
      if (jBox) jBox.style.display = currentCalcType === 'jacuzzi' ? 'grid' : 'none';
      if (sBox) sBox.style.display = currentCalcType === 'sauna' ? 'grid' : 'none';
      runCalculator(true);
    });
  }

  // ==================== EXACT RAHAB TOOLBOX TABLES & FORMULAS ====================
  var POOL_OUTDOOR_TBL = [
    { maxV: 25,  range: 'تا ۲۵ متر مکعب', flowRange: 'تا ۶.۵ m³/h', mfv: 'MFV17', mfvFlow: '۷ m³/h', qty: 1, eq: ['P450','T450','X18','T18','S18'], pumpLabel: '۰.۷۵ تا ۱ اسب', pumpHps: [0.75, 1], silica: '۴۰ تا ۵۰ کیلوگرم' },
    { maxV: 35,  range: '۲۵ تا ۳۵ متر مکعب', flowRange: '۶.۵ تا ۹ m³/h', mfv: 'MFV20', mfvFlow: '۱۰ m³/h', qty: 1, eq: ['P500','T500','X21','T21','S21'], pumpLabel: '۰.۷۵ تا ۱ اسب', pumpHps: [0.75, 1], silica: '۷۰ تا ۹۵ کیلوگرم' },
    { maxV: 55,  range: '۳۵ تا ۵۵ متر مکعب', flowRange: '۹ تا ۱۴ m³/h', mfv: 'MFV24', mfvFlow: '۱۴ m³/h', qty: 1, eq: ['P650','T600','X25','T25','S25'], pumpLabel: '۱.۵ اسب', pumpHps: [1.5], silica: '۱۲۵ تا ۱۶۵ کیلوگرم' },
    { maxV: 80,  range: '۵۵ تا ۸۰ متر مکعب', flowRange: '۱۴ تا ۲۰ m³/h', mfv: 'MFV27', mfvFlow: '۱۹.۵ m³/h', qty: 1, eq: ['P700','T700','X28','T28','S28'], pumpLabel: '۱.۵ تا ۲ اسب', pumpHps: [1.5, 2], silica: '۱۸۵ تا ۲۱۰ کیلوگرم' },
    { maxV: 100, range: '۸۰ تا ۱۰۰ متر مکعب', flowRange: '۲۰ تا ۲۵ m³/h', mfv: 'MFV31', mfvFlow: '۲۴.۵ m³/h', qty: 1, eq: ['X30','X32','T30','S30','TMG750'], pumpLabel: '۲ اسب', pumpHps: [2], silica: '۲۲۰ تا ۳۵۰ کیلوگرم' },
    { maxV: 130, range: '۱۰۰ تا ۱۳۰ متر مکعب', flowRange: '۲۵ تا ۳۲ m³/h', mfv: 'MFV35', mfvFlow: '۳۱.۵ m³/h', qty: 1, eq: ['X36','T36','S36','TMG900','X40'], pumpLabel: '۳ اسب', pumpHps: [3], silica: '۳۲۵ تا ۴۰۰ کیلوگرم' },
    { maxV: 150, range: '۱۳۰ تا ۱۵۰ متر مکعب (تک فیلتر بزرگ MR.POOL)', flowRange: '۳۲ تا ۳۷.۵ m³/h', mfv: 'X40', mfvFlow: '۳۵ m³/h', qty: 1, eq: ['X44','TMG900'], pumpLabel: '۳ تا ۴ اسب', pumpHps: [3, 4], silica: '۶۲۰ کیلوگرم' },
    { maxV: 170, range: '۱۵۰ تا ۱۷۰ متر مکعب (تک فیلتر بزرگ MR.POOL)', flowRange: '۳۷.۵ تا ۴۲.۵ m³/h', mfv: 'X44', mfvFlow: '۴۰ m³/h', qty: 1, eq: ['X48','X40'], pumpLabel: '۴ اسب', pumpHps: [4], silica: '۸۰۰ کیلوگرم' },
    { maxV: 195, range: '۱۷۰ تا ۱۹۵ متر مکعب (تک فیلتر بزرگ MR.POOL)', flowRange: '۴۲.۵ تا ۴۸.۷ m³/h', mfv: 'X48', mfvFlow: '۴۵ m³/h', qty: 1, eq: ['X56','X44'], pumpLabel: '۴ تا ۵.۵ اسب', pumpHps: [4, 5.5], silica: '۹۰۰ تا ۱۳۵۰ کیلوگرم' }
  ];

  var POOL_INDOOR_TBL = [
    { maxV: 50,  range: 'تا ۵۰ متر مکعب', flowRange: 'تا ۶.۵ m³/h', mfv: 'MFV17', mfvFlow: '۷ m³/h', qty: 1, eq: ['P450','T450','X18','T18','S18'], pumpLabel: '۰.۷۵ تا ۱ اسب', pumpHps: [0.75, 1], silica: '۴۰ تا ۵۰ کیلوگرم' },
    { maxV: 75,  range: '۵۰ تا ۷۵ متر مکعب', flowRange: '۶.۵ تا ۹.۵ m³/h', mfv: 'MFV20', mfvFlow: '۱۰ m³/h', qty: 1, eq: ['P500','T500','X21','T21','S21'], pumpLabel: '۰.۷۵ تا ۱ اسب', pumpHps: [0.75, 1], silica: '۷۰ تا ۹۵ کیلوگرم' },
    { maxV: 110, range: '۷۵ تا ۱۱۰ متر مکعب', flowRange: '۹.۵ تا ۱۴ m³/h', mfv: 'MFV24', mfvFlow: '۱۴ m³/h', qty: 1, eq: ['P650','T600','X25','T25','S25'], pumpLabel: '۱.۵ اسب', pumpHps: [1.5], silica: '۱۲۵ تا ۱۶۵ کیلوگرم' },
    { maxV: 160, range: '۱۱۰ تا ۱۶۰ متر مکعب', flowRange: '۱۴ تا ۲۰ m³/h', mfv: 'MFV27', mfvFlow: '۱۹.۵ m³/h', qty: 1, eq: ['P700','T700','X28','T28','S28'], pumpLabel: '۱.۵ تا ۲ اسب', pumpHps: [1.5, 2], silica: '۱۸۵ تا ۲۱۰ کیلوگرم' },
    { maxV: 200, range: '۱۶۰ تا ۲۰۰ متر مکعب', flowRange: '۲۰ تا ۲۵ m³/h', mfv: 'MFV31', mfvFlow: '۲۴.۵ m³/h', qty: 1, eq: ['X30','X32','T30','S30','TMG750'], pumpLabel: '۲ اسب', pumpHps: [2], silica: '۲۲۰ تا ۳۵۰ کیلوگرم' },
    { maxV: 250, range: '۲۰۰ تا ۲۵۰ متر مکعب', flowRange: '۲۵ تا ۳۱.۵ m³/h', mfv: 'MFV35', mfvFlow: '۳۱.۵ m³/h', qty: 1, eq: ['X36','T36','S36','TMG900','X40'], pumpLabel: '۳ اسب', pumpHps: [3], silica: '۳۲۵ تا ۴۰۰ کیلوگرم' },
    { maxV: 290, range: '۲۵۰ تا ۲۹۰ متر مکعب (تک فیلتر بزرگ MR.POOL)', flowRange: '۳۱.۵ تا ۳۶.۲ m³/h', mfv: 'X40', mfvFlow: '۳۵ m³/h', qty: 1, eq: ['X44','TMG900'], pumpLabel: '۳ تا ۴ اسب', pumpHps: [3, 4], silica: '۶۲۰ کیلوگرم' },
    { maxV: 330, range: '۲۹۰ تا ۳۳۰ متر مکعب (تک فیلتر بزرگ MR.POOL)', flowRange: '۳۶.۲ تا ۴۱.۲ m³/h', mfv: 'X44', mfvFlow: '۴۰ m³/h', qty: 1, eq: ['X48','X40'], pumpLabel: '۴ اسب', pumpHps: [4], silica: '۸۰۰ کیلوگرم' },
    { maxV: 380, range: '۳۳۰ تا ۳۸۰ متر مکعب (تک فیلتر بزرگ MR.POOL)', flowRange: '۴۱.۲ تا ۴۷.۵ m³/h', mfv: 'X48', mfvFlow: '۴۵ m³/h', qty: 1, eq: ['X56','X44'], pumpLabel: '۴ تا ۵.۵ اسب', pumpHps: [4, 5.5], silica: '۹۰۰ تا ۱۳۵۰ کیلوگرم' }
  ];

  var POOL_PUMPS_TBL = [
    { code:'SPH075', hp:0.75, phase:'1', jet:false }, { code:'SC075', hp:0.75, phase:'1', jet:false },
    { code:'SPH100', hp:1, phase:'1', jet:false }, { code:'SC100', hp:1, phase:'1', jet:false }, { code:'SB10', hp:1, phase:'1', jet:false }, { code:'RAIN100', hp:1, phase:'1', jet:false },
    { code:'SPH150', hp:1.5, phase:'1', jet:true }, { code:'SC150', hp:1.5, phase:'1', jet:false }, { code:'SB15', hp:1.5, phase:'1', jet:true }, { code:'RAIN150', hp:1.5, phase:'1', jet:false }, { code:'STRONG150', hp:1.5, phase:'1', jet:true }, { code:'GRAND150', hp:1.5, phase:'1', jet:true },
    { code:'SPH200', hp:2, phase:'1', jet:true }, { code:'SC200', hp:2, phase:'1', jet:false }, { code:'SB20', hp:2, phase:'1', jet:true }, { code:'RAIN200', hp:2, phase:'1', jet:false }, { code:'STRONG200', hp:2, phase:'1', jet:true }, { code:'MAXPRO200', hp:2, phase:'1', jet:true }, { code:'GRAND200', hp:2, phase:'1', jet:true },
    { code:'SPH300', hp:3, phase:'1', jet:true }, { code:'SB30', hp:3, phase:'1', jet:true }, { code:'STRONG300', hp:3, phase:'1', jet:true }, { code:'MAXPRO300', hp:3, phase:'1', jet:true }, { code:'CH300S', hp:3, phase:'1', jet:true },
    { code:'EPH400', hp:4, phase:'1', jet:true }, { code:'STRONG400', hp:4, phase:'1', jet:true }, { code:'UPH400', hp:4, phase:'3', jet:true },
    { code:'UPH550', hp:5.5, phase:'3', jet:true }, { code:'CA-5.5HP', hp:5.5, phase:'3', jet:true },
    { code:'UPH700', hp:7, phase:'3', jet:true }, { code:'CA7.5HP', hp:7.5, phase:'3', jet:true },
    { code:'CA10HP', hp:10, phase:'3', jet:true }, { code:'CA12HP', hp:12, phase:'3', jet:true }, { code:'CA15HP', hp:15, phase:'3', jet:true }
  ];

  var HE_EMAUX_TBL = [
    { kw:40, code:'HE40', label:'HE40 (۴۰kW ≈ ۱۸ فوت | استیل ۳۱۶)' },
    { kw:60, code:'HE60', label:'HE60 (۶۰kW ≈ ۲۷ فوت | استیل ۳۱۶)' },
    { kw:75, code:'HE75', label:'HE75 (۷۵kW ≈ ۳۳.۸ فوت | استیل ۳۱۶)' },
    { kw:120, code:'HE120', label:'HE120 (۱۲۰kW ≈ ۵۴.۱ فوت | استیل ۳۱۶)' },
    { kw:200, code:'HE200', label:'HE200 (۲۰۰kW ≈ ۹۰.۱ فوت | استیل ۳۱۶)' }
  ];

  var HE_MP_TBL = [
    { kw:40, code:'HE40', label:'HE40 (۴۰kW ≈ ۱۸ فوت | استیل ۳۰۴)' },
    { kw:60, code:'HE60', label:'HE60 (۶۰kW ≈ ۲۷ فوت | استیل ۳۰۴)' },
    { kw:80, code:'HE80', label:'HE80 (۸۰kW ≈ ۳۶ فوت | استیل ۳۰۴)' },
    { kw:120, code:'HE120', label:'HE120 (۱۲۰kW ≈ ۵۴.۱ فوت | استیل ۳۰۴)' },
    { kw:160, code:'HE160', label:'HE160 (۱۶۰kW ≈ ۷۲.۱ فوت | استیل ۳۰۴)' },
    { kw:200, code:'HE200', label:'HE200 (۲۰۰kW ≈ ۹۰.۱ فوت | استیل ۳۰۴)' }
  ];

  var SAUNA_DRY_TBL = [
    { kw:4.5, minV:3,  maxV:6,  stone:'۱۸ کیلوگرم', models:['CALORIX-45ST','SAUNOX-45ST'], note:'خصوصی | کنترل آنالوگ روی دستگاه' },
    { kw:6,   minV:5,  maxV:8,  stone:'۱۸ تا ۸۰ کیلوگرم', models:['CALORIX-60ST','HEATZA-60ST','SAUNOX-60ST','SAUNOX-60D','NORDIC-60ST'], note:'خصوصی | مدل‌های ST سرخود و D با تابلو کنترل جدا' },
    { kw:8,   minV:7,  maxV:9,  stone:'۲۰ تا ۸۰ کیلوگرم', models:['CALORIX-80ST','HEATZA-80ST','SAUNOX-80ST','SAUNOX-80D','NORDIC-80ST'], note:'خصوصی | مناسب اتاق‌های متوسط' },
    { kw:9,   minV:8,  maxV:11, stone:'۲۰ تا ۸۰ کیلوگرم', models:['CALORIX-90ST','HEATZA-90ST','SAUNOX-90ST','SAUNOX-90D','NORDIC-90ST'], note:'خصوصی | پرکاربردترین توان ویلایی' },
    { kw:10.5,minV:9,  maxV:13, stone:'۴۰ تا ۱۱۰ کیلوگرم', models:['SKOVILD-105D','LÖYLY-105D'], note:'عمومی/نیمه‌عمومی | نیازمند تابلو کنترل جداگانه' },
    { kw:12,  minV:11, maxV:15, stone:'۴۰ تا ۱۱۰ کیلوگرم', models:['SKOVILD-120D','LÖYLY-120D','NORDIC-120D'], note:'عمومی | نیازمند تابلو کنترل جداگانه' },
    { kw:15,  minV:13, maxV:18, stone:'۵۰ تا ۱۱۰ کیلوگرم', models:['SKOVILD-150D','LÖYLY-150D','NORDIC-150D'], note:'عمومی | نیازمند تابلو کنترل جداگانه' },
    { kw:18,  minV:15, maxV:20, stone:'۵۰ تا ۱۱۰ کیلوگرم', models:['SKOVILD-180D','LÖYLY-180D','NORDIC-180D'], note:'عمومی | نیازمند تابلو کنترل جداگانه' },
    { kw:21,  minV:18, maxV:24, stone:'۸۰ تا ۱۷۰ کیلوگرم', models:['SKOVILD-210SD','LÖYLY-210D'], note:'عمومی بزرگ | نیازمند تابلو کنترل ۲۱-۲۷ کیلووات' },
    { kw:24,  minV:20, maxV:30, stone:'۸۰ تا ۱۷۰ کیلوگرم', models:['SKOVILD-240SD','LÖYLY-240D'], note:'عمومی بزرگ | نیازمند تابلو کنترل ۲۱-۲۷ کیلووات' },
    { kw:27,  minV:23, maxV:34, stone:'۱۵۰ تا ۱۷۰ کیلوگرم', models:['SKOVILD-270SD'], note:'باشگاهی / عمومی بسیار بزرگ' }
  ];

  var SAUNA_STEAM_TBL = [
    { kw:6,  minV:4,  maxV:7,  phase:'تک‌فاز / سه‌فاز', models:['ECO-60ST','STEAMIX-60S','FIRIA-60C','STN-60'], note:'خصوصی | پنل دیجیتال (STEAMIX و FIRIA با تخلیه اتوماتیک)' },
    { kw:9,  minV:7,  maxV:12, phase:'تک‌فاز / سه‌فاز', models:['ECO-90ST','STEAMIX-90S','FIRIA-90C','STN-90'], note:'خصوصی/ویلایی | پرکاربردترین ژنراتور بخار' },
    { kw:12, minV:10, maxV:15, phase:'سه‌فاز', models:['ECO-120ST','STEAMIX-120S','FIRIA-120C','STN-120'], note:'عمومی/بزرگ | ۱۸.۲ آمپر سه‌فاز' },
    { kw:15, minV:13, maxV:18, phase:'سه‌فاز', models:['ECO-150ST','STEAMIX-150S','FIRIA-150C','STN-150'], note:'عمومی | ۲۲.۷ آمپر سه‌فاز' },
    { kw:18, minV:15, maxV:22, phase:'سه‌فاز', models:['ECO-180ST','STEAMIX-180S','FIRIA-180C'], note:'عمومی بزرگ | ۲۷.۳ آمپر سه‌فاز' },
    { kw:21, minV:17, maxV:26, phase:'سه‌فاز', models:['ECO-210ST','STEAMIX-210S','FIRIA-210C'], note:'عمومی بسیار بزرگ | ۳۲ آمپر سه‌فاز' }
  ];

  function syncCalcInputVisibility() {
    var pModeEl = document.getElementById('poolInputMode');
    if (pModeEl) {
      var isDims = pModeEl.value !== 'vol';
      var dimNodes = document.querySelectorAll('[data-pool-dims="1"]');
      for (var i = 0; i < dimNodes.length; i++) dimNodes[i].style.display = isDims ? '' : 'none';
      var volNodes = document.querySelectorAll('[data-pool-vol="1"]');
      for (var j = 0; j < volNodes.length; j++) volNodes[j].style.display = isDims ? 'none' : '';
    }
    var jModeEl = document.getElementById('jacMode');
    if (jModeEl) {
      var isPeople = jModeEl.value !== 'nozzles';
      var pBox = document.getElementById('jacPeopleBox');
      var nBox = document.getElementById('jacNozzlesBox');
      if (pBox) pBox.style.display = isPeople ? '' : 'none';
      if (nBox) nBox.style.display = isPeople ? 'none' : '';
    }
    var sModeEl = document.getElementById('saunaMode');
    var sInModeEl = document.getElementById('saunaInputMode');
    if (sInModeEl) {
      var isSDims = sInModeEl.value !== 'vol';
      var sDimNodes = document.querySelectorAll('[data-sauna-dims="1"]');
      for (var k = 0; k < sDimNodes.length; k++) sDimNodes[k].style.display = isSDims ? '' : 'none';
      var sVolNodes = document.querySelectorAll('[data-sauna-vol="1"]');
      for (var m = 0; m < sVolNodes.length; m++) sVolNodes[m].style.display = isSDims ? 'none' : '';
      var glassBox = document.getElementById('saunaGlassBox');
      if (glassBox) glassBox.style.display = (isSDims && (!sModeEl || sModeEl.value === 'dry')) ? '' : 'none';
    }
  }

  function runCalculator(shouldTrack) {
    syncCalcInputVisibility();
    var resultsGrid = document.getElementById('calcResultsGrid');
    var matchedBox = document.getElementById('calcMatchedProducts');
    var sendWaBtn = document.getElementById('calcSendWaBtn');
    if (!resultsGrid || !matchedBox) return;

    var tiles = [];
    var neededTags = [];
    var waSummaryLines = [];
    var pingLabel = '';

    if (currentCalcType === 'pool') {
      var pMode = (document.getElementById('poolInputMode') || {}).value || 'dims';
      var poolType = (document.getElementById('poolEnv') || {}).value || 'outdoor';
      var vol = 0;
      var dimsTxt = '';
      if (pMode === 'dims') {
        var L = Math.max(0.5, parseFloat((document.getElementById('poolLen') || {}).value) || 8);
        var W = Math.max(0.5, parseFloat((document.getElementById('poolWid') || {}).value) || 4);
        var avgD = Math.max(0.3, parseFloat((document.getElementById('poolAvgD') || {}).value) || 1.5);
        vol = L * W * avgD;
        dimsTxt = toFaNum(L) + ' × ' + toFaNum(W) + ' متر | عمق میانگین ' + toFaNum(avgD) + ' متر';
      } else {
        vol = Math.max(1, parseFloat((document.getElementById('poolVol') || {}).value) || 50);
        dimsTxt = 'ورود مستقیم حجم';
      }

      var divisor = poolType === 'outdoor' ? 4 : 8;
      var flow = vol / divisor;
      var tbl = poolType === 'outdoor' ? POOL_OUTDOOR_TBL : POOL_INDOOR_TBL;
      var rec = null;
      for (var ri = 0; ri < tbl.length; ri++) {
        if (vol <= tbl[ri].maxV) { rec = tbl[ri]; break; }
      }
      if (!rec) {
        var nParallel = Math.max(2, Math.ceil(flow / 45));
        rec = {
          range: 'بالای ' + (poolType === 'outdoor' ? '۱۹۵' : '۳۸۰') + ' متر مکعب (' + toFaNum(nParallel) + ' فیلتر بزرگ موازی)',
          flowRange: toFaNum(flow.toFixed(1)) + ' m³/h',
          mfv: 'X48',
          mfvFlow: 'مجموعاً ' + toFaNum((nParallel * 45).toFixed(1)) + ' m³/h',
          qty: nParallel,
          eq: ['X56', 'X44', 'MFV35'],
          pumpLabel: 'پمپ سه‌فاز ' + (flow > 75 ? '۵.۵ تا ۷ اسب (UPH / CA)' : '۴ تا ۵.۵ اسب (UPH / CA)'),
          pumpHps: flow > 75 ? [5.5, 7, 7.5] : [4, 5.5],
          silica: 'هر فیلتر ۹۰۰ تا ۱۳۵۰ کیلوگرم'
        };
      }

      var pumpModels = POOL_PUMPS_TBL.filter(function(p) {
        return rec.pumpHps.indexOf(p.hp) !== -1;
      }).map(function(p) { return p.code; }).slice(0, 5);

      var tInit = parseFloat((document.getElementById('poolTInit') || {}).value);
      if (isNaN(tInit)) tInit = 15;
      var tTarget = parseFloat((document.getElementById('poolTTarget') || {}).value);
      if (isNaN(tTarget)) tTarget = 28;
      var heatHours = Math.max(0.5, parseFloat((document.getElementById('poolHours') || {}).value) || 12);
      var deltaT = tTarget - tInit;
      var qKcal = deltaT > 0 ? vol * 1000 * deltaT : 0;
      var reqKw = deltaT > 0 ? (qKcal * 0.00116) / heatHours : 0;
      var reqFt = reqKw > 0 ? reqKw / 2.22 : 0;

      var heTitleVal = '—';
      var heSubVal = 'دمای مطلوب باید بیشتر از دمای اولیه باشد';
      var heSummaryLine = '';
      if (deltaT > 0) {
        var heQty = reqKw > 200 ? Math.ceil(reqKw / 200) : 1;
        var perUnitKw = reqKw / heQty;
        var emauxRec = HE_EMAUX_TBL[HE_EMAUX_TBL.length - 1];
        for (var ei = 0; ei < HE_EMAUX_TBL.length; ei++) {
          if (HE_EMAUX_TBL[ei].kw >= perUnitKw - 0.5) { emauxRec = HE_EMAUX_TBL[ei]; break; }
        }
        var mpRec = HE_MP_TBL[HE_MP_TBL.length - 1];
        for (var mi = 0; mi < HE_MP_TBL.length; mi++) {
          if (HE_MP_TBL[mi].kw >= perUnitKw - 0.5) { mpRec = HE_MP_TBL[mi]; break; }
        }
        var actualH = (qKcal * 0.00116) / (emauxRec.kw * heQty);
        heTitleVal = (heQty > 1 ? toFaNum(heQty) + ' عدد ' : '') + emauxRec.code + ' / ' + mpRec.code;
        heSubVal = toFaNum(reqKw.toFixed(1)) + ' kW (≈ ' + toFaNum(reqFt.toFixed(1)) + ' فوت) • گرمایش واقعی ≈ ' + toFaNum(actualH.toFixed(1)) + ' ساعت';
        heSummaryLine = 'مبدل حرارتی (Δθ=' + toFaNum(deltaT) + '°C در ' + toFaNum(heatHours) + ' ساعت): ' + toFaNum(reqKw.toFixed(1)) + ' کیلووات (≈ ' + toFaNum(reqFt.toFixed(1)) + ' فوت) ← پیشنهاد: ' + (heQty > 1 ? heQty + ' عدد ' : '') + emauxRec.code + ' ایماکس یا ' + mpRec.code + ' مسترپول';
      }

      tiles = [
        { k: 'حجم کل استخر', v: toFaNum(vol.toFixed(1)) + ' مترمکعب', sub: toFaNum(Math.round(vol * 1000).toLocaleString('en-US')) + ' لیتر (' + dimsTxt + ')', hi: true },
        { k: 'دبی مورد نیاز (' + (poolType === 'outdoor' ? 'حجم ÷ ۴' : 'حجم ÷ ۸') + ')', v: toFaNum(flow.toFixed(1)) + ' m³/h', sub: 'بازه جدول: ' + rec.range, hi: true },
        { k: 'فیلتر پیشنهادی اصلی', v: (rec.qty > 1 ? toFaNum(rec.qty) + ' عدد ' : '') + rec.mfv, sub: 'آبدهی: ' + rec.mfvFlow + ' | سیلیس: ' + rec.silica, hi: true },
        { k: 'فیلترهای هم‌رده کاتالوگ', v: rec.eq.slice(0, 4).join(' / '), sub: rec.qty > 1 ? ('نیازمند ' + toFaNum(rec.qty) + ' دستگاه موازی') : 'تک فیلتر استاندارد' },
        { k: 'پمپ تصفیه متناظر', v: rec.pumpLabel, sub: pumpModels.length ? ('مدل‌ها: ' + pumpModels.join(' / ')) : 'ایماکس و مسترپول' },
        { k: 'مبدل حرارتی (Q = m·c·Δθ)', v: heTitleVal, sub: heSubVal }
      ];
      neededTags = ['pool_pump', 'pool_filter', 'pool_heater', 'pool_chlorine'];
      pingLabel = 'استخر ' + (poolType === 'outdoor' ? 'روباز ' : 'سرپوشیده ') + vol.toFixed(0) + 'm3 (' + rec.mfv + ')';
      waSummaryLines = [
        'پیشنهاد فنی استخر (' + (poolType === 'outdoor' ? 'روباز - تصفیه ۴ ساعته' : 'سرپوشیده - تصفیه ۸ ساعته') + ')',
        '• حجم استخر: ' + toFaNum(vol.toFixed(1)) + ' متر مکعب (' + dimsTxt + ')',
        '• دبی مورد نیاز: ' + toFaNum(flow.toFixed(1)) + ' متر مکعب بر ساعت',
        '• فیلتر اصلی پیشنهادی: ' + (rec.qty > 1 ? rec.qty + ' عدد ' : '') + rec.mfv + ' (' + rec.mfvFlow + ')',
        '• فیلترهای هم‌رده: ' + rec.eq.slice(0, 3).join(' / '),
        '• سیلیس مورد نیاز: ' + rec.silica,
        '• پمپ متناظر: ' + rec.pumpLabel
      ];
      if (heSummaryLine) waSummaryLines.push('• ' + heSummaryLine);
    } else if (currentCalcType === 'jacuzzi') {
      var jMode = (document.getElementById('jacMode') || {}).value || 'people';
      var jPhase = (document.getElementById('jacPhase') || {}).value || 'both';
      var perPerson = Math.max(1, parseInt((document.getElementById('jacPerPerson') || {}).value, 10) || 2);
      var hpPer = Math.max(0.1, parseFloat((document.getElementById('jacHpPer') || {}).value) || 0.75);
      var nozzles = 8;
      var peopleTxt = '';
      if (jMode === 'people') {
        var people = Math.max(1, parseInt((document.getElementById('jacPeople') || {}).value, 10) || 4);
        nozzles = people * perPerson;
        peopleTxt = 'جکوزی ' + toFaNum(people) + ' نفره (' + toFaNum(perPerson) + ' نازل/نفر)';
      } else {
        nozzles = Math.max(1, parseInt((document.getElementById('jacJets') || {}).value, 10) || 8);
        peopleTxt = 'ورود مستقیم تعداد نازل';
      }
      var reqHp = nozzles * hpPer;
      var stdSingle = [1.5, 2, 3, 4, 5.5, 7, 7.5, 10, 12, 15];
      var singleHp = 15;
      for (var si = 0; si < stdSingle.length; si++) {
        if (stdSingle[si] >= reqHp - 0.15) { singleHp = stdSingle[si]; break; }
      }
      var singlePumps = POOL_PUMPS_TBL.filter(function(p) {
        return p.jet && Math.abs(p.hp - singleHp) < 0.01 && (jPhase === 'both' || p.phase === jPhase);
      });
      var parallelNote = '';
      if (reqHp > 4 && (jPhase === '1' || jPhase === 'both')) {
        var n3 = Math.ceil(reqHp / 3);
        var n4 = Math.ceil(reqHp / 4);
        var useHp = (n4 * 4 - reqHp) < (n3 * 3 - reqHp) ? 4 : 3;
        var useCount = useHp === 4 ? n4 : n3;
        parallelNote = toFaNum(useCount) + ' عدد پمپ ' + toFaNum(useHp) + ' اسب تک‌فاز (مجموعاً ' + toFaNum(useCount * useHp) + ' اسب)';
      }
      var strategyText = '';
      if (singlePumps.length) {
        strategyText = 'پمپ جت ' + toFaNum(singleHp) + ' اسب (' + (singlePumps[0].phase === '3' ? 'سه‌فاز' : 'تک‌فاز') + ')';
      } else if (reqHp > 4 && jPhase === '1') {
        strategyText = parallelNote;
      } else {
        var nBig = Math.ceil(reqHp / 15);
        strategyText = toFaNum(nBig) + ' عدد پمپ ۱۵ اسب سه‌فاز (CA15HP)';
      }
      var jetModelCodes = singlePumps.map(function(p) { return p.code; }).slice(0, 5);

      tiles = [
        { k: 'تعداد نازل جت', v: toFaNum(nozzles) + ' نازل', sub: peopleTxt, hi: true },
        { k: 'قدرت کل مورد نیاز جت', v: toFaNum(reqHp.toFixed(2)) + ' اسب بخار', sub: toFaNum(nozzles) + ' × ' + toFaNum(hpPer) + ' HP', hi: true },
        { k: 'پیشنهاد اصلی پمپ جت', v: strategyText, sub: jetModelCodes.length ? ('مدل‌ها: ' + jetModelCodes.join(' / ')) : (reqHp > 4 ? 'پمپ‌های بالای ۴ اسب سه‌فاز هستند' : 'قابل تأمین با برق تک‌فاز'), hi: true },
        { k: 'تصفیه جداگانه جکوزی', v: 'MFV17 / X18 / CF50', sub: 'به همراه پمپ ۰.۷۵ تا ۱ اسب (SPH075 / SPH100)' }
      ];
      if (parallelNote) {
        tiles.push({ k: 'گزینه جایگزین تک‌فاز', v: parallelNote, sub: 'در صورت نبود برق سه‌فاز (پمپ موازی)' });
      }
      neededTags = ['jacuzzi_pump', 'jacuzzi_filter', 'jacuzzi_heater'];
      pingLabel = 'جکوزی ' + nozzles + ' نازل (' + reqHp.toFixed(1) + 'HP)';
      waSummaryLines = [
        'پیشنهاد فنی جکوزی (' + peopleTxt + ')',
        '• تعداد نازل جت: ' + toFaNum(nozzles) + ' عدد (هر نازل ' + toFaNum(hpPer) + ' اسب)',
        '• قدرت کل پمپ جت مورد نیاز: ' + toFaNum(reqHp.toFixed(2)) + ' اسب بخار',
        '• پمپ جت پیشنهادی: ' + strategyText
      ];
      if (parallelNote) waSummaryLines.push('• گزینه جایگزین تک‌فاز: ' + parallelNote);
      waSummaryLines.push('• تصفیه پیشنهادی جکوزی: فیلتر MFV17 / X18 (یا کارتریجی CF50) + پمپ ۰.۷۵ تا ۱ اسب');
    } else {
      var sMode = (document.getElementById('saunaMode') || {}).value || 'dry';
      var sInMode = (document.getElementById('saunaInputMode') || {}).value || 'dims';
      var rawVol = 0;
      var glassArea = 0;
      var sDimsTxt = '';
      if (sInMode === 'dims') {
        var sL = Math.max(0.5, parseFloat((document.getElementById('saunaLen') || {}).value) || 2.2);
        var sW = Math.max(0.5, parseFloat((document.getElementById('saunaWid') || {}).value) || 2.0);
        var sH = Math.max(1.5, parseFloat((document.getElementById('saunaHei') || {}).value) || 2.1);
        rawVol = sL * sW * sH;
        glassArea = sMode === 'dry' ? Math.max(0, parseFloat((document.getElementById('saunaGlass') || {}).value) || 0) : 0;
        sDimsTxt = toFaNum(sL) + ' × ' + toFaNum(sW) + ' × ' + toFaNum(sH) + ' متر';
      } else {
        rawVol = Math.max(1, parseFloat((document.getElementById('saunaVol') || {}).value) || 9);
        sDimsTxt = 'ورود مستقیم حجم';
      }
      var effVol = rawVol + (glassArea * 1.2);
      var sTbl = sMode === 'dry' ? SAUNA_DRY_TBL : SAUNA_STEAM_TBL;
      var exactMatches = sTbl.filter(function(r) { return effVol >= r.minV && effVol <= r.maxV; });
      var primaryRec = exactMatches.length ? exactMatches[0] : (sTbl.find(function(r) { return effVol <= r.maxV; }) || sTbl[sTbl.length - 1]);
      var altRec = exactMatches.length > 1 ? exactMatches[1] : null;
      var overMax = effVol > sTbl[sTbl.length - 1].maxV;
      var typeFa = sMode === 'dry' ? 'سونا خشک' : 'سونا بخار';

      tiles = [
        { k: 'حجم ' + (glassArea > 0 ? 'مؤثر اتاق' : 'اتاق سونا'), v: toFaNum(effVol.toFixed(1)) + ' مترمکعب', sub: glassArea > 0 ? ('حجم واقعی ' + toFaNum(rawVol.toFixed(1)) + ' + ضریب شیشه ' + toFaNum((glassArea * 1.2).toFixed(1))) : sDimsTxt, hi: true },
        { k: 'توان پیشنهادی دستگاه', v: toFaNum(primaryRec.kw) + ' کیلووات (kW)', sub: 'مناسب اتاق ' + toFaNum(primaryRec.minV) + ' تا ' + toFaNum(primaryRec.maxV) + ' مترمکعب' + (altRec ? (' | رزرو: ' + toFaNum(altRec.kw) + ' kW') : ''), hi: true },
        { k: sMode === 'dry' ? 'سنگ سونا مورد نیاز' : 'برق مورد نیاز', v: sMode === 'dry' ? primaryRec.stone : primaryRec.phase, sub: primaryRec.note },
        { k: 'مدل‌های کاتالوگ', v: primaryRec.models.slice(0, 3).join(' / '), sub: overMax ? 'حجم بالای حداکثر تک‌دستگاه — ۲ دستگاه هم‌زمان توصیه می‌شود' : 'تطبیق مستقیم با جداول کاتالوگ' }
      ];
      neededTags = [sMode === 'dry' ? 'sauna_heater' : 'steam_generator'];
      pingLabel = typeFa + ' ' + primaryRec.kw + 'kW (' + effVol.toFixed(1) + 'm3)';
      waSummaryLines = [
        'پیشنهاد فنی ' + typeFa,
        '• حجم اتاق: ' + toFaNum(rawVol.toFixed(1)) + ' متر مکعب (' + sDimsTxt + ')' + (glassArea > 0 ? (' | حجم مؤثر با شیشه: ' + toFaNum(effVol.toFixed(1)) + ' متر مکعب') : ''),
        '• توان پیشنهادی: ' + toFaNum(primaryRec.kw) + ' کیلووات' + (altRec ? (' (یا ' + toFaNum(altRec.kw) + ' کیلووات برای گرمایش سریع‌تر)') : ''),
        '• مدل‌های پیشنهادی: ' + primaryRec.models.slice(0, 4).join(' / '),
        sMode === 'dry' ? ('• سنگ سونا مورد نیاز: ' + primaryRec.stone) : ('• برق مورد نیاز: ' + primaryRec.phase)
      ];
    }

    resultsGrid.innerHTML = tiles.map(function(t) {
      return '<div class="res-tile' + (t.hi ? ' highlight' : '') + '">' +
        '<div class="res-k">' + escHtml(t.k) + '</div>' +
        '<div class="res-v">' + escHtml(t.v) + '</div>' +
        (t.sub ? '<div class="res-sub">' + escHtml(t.sub) + '</div>' : '') +
      '</div>';
    }).join('');

    var matched = (DATA.products || []).filter(function(p) {
      if (!p.calc_tags || p.calc_tags.length === 0) return false;
      return p.calc_tags.some(function(tag) { return neededTags.indexOf(tag) !== -1; });
    }).slice(0, 10);

    if (matched.length === 0) {
      matchedBox.innerHTML = '<div style="font-size:12px;color:var(--muted);">برای دریافت لیست دقیق مدل‌های موجود، نتیجه محاسبه را مستقیم در واتساپ ارسال کنید.</div>';
    } else {
      matchedBox.innerHTML = matched.map(function(mp) {
        return '<div class="rec-row">' +
          '<div class="rec-info">' +
            '<div class="rec-title">' + escHtml(mp.title) + '</div>' +
            '<div class="rec-meta">' + escHtml(mp.series_code || mp.category_title) + '</div>' +
          '</div>' +
          '<div class="rec-btns">' +
            '<a href="' + escHtml(getProductUrl(mp.id)) + '" class="mini-btn" data-open-product="' + escHtml(mp.id) + '">صفحه محصول</a>' +
            '<button type="button" class="mini-btn wa" data-calc-pick="' + escHtml(mp.id) + '">+ سبد</button>' +
          '</div>' +
        '</div>';
      }).join('');
      var pBtns = matchedBox.querySelectorAll('[data-calc-pick]');
      for (var pi = 0; pi < pBtns.length; pi++) {
        pBtns[pi].addEventListener('click', function() {
          var pid = this.getAttribute('data-calc-pick');
          var pObj = productById[pid];
          if (!pObj) return;
          var key = 'prod:' + pid;
          var curIdx = findBasketIdx(key);
          setBasketQty(key, pObj.title, pid, (curIdx >= 0 ? basket[curIdx].qty : 0) + 1);
          showToast('به سبد استعلام اضافه شد');
        });
      }
    }

    if (sendWaBtn) {
      var fullWaMsg = 'سلام و وقت بخیر (تیم فروش)، از محاسبه‌گر مهندسی ' + DATA.brand + ' برای استعلام قیمت تجهیزات این پروژه پیام می‌دم:\\n' + waSummaryLines.join('\\n');
      sendWaBtn.setAttribute('href', buildWaUrl('محاسبه: ' + pingLabel, fullWaMsg));
    }
    if (shouldTrack && pingLabel) sendPing('calc', pingLabel);
  }

  var calcInputs = document.querySelectorAll('#view-calculator input, #view-calculator select');
  for (var ci = 0; ci < calcInputs.length; ci++) {
    calcInputs[ci].addEventListener('input', function() { runCalculator(false); });
    calcInputs[ci].addEventListener('change', function() { runCalculator(true); });
  }
  runCalculator(false);

  // Initial state & legacy #product- / #calculator hash support
  syncBasketUI();
  applyFilter();
  if (!DATA.initialProductId) {
    var h = (window.location.hash || '').replace(/^#/, '');
    if (h === 'calculator') {
      showCalculatorView(false);
    } else if (h.indexOf('product-') === 0) {
      var hPid = decodeURIComponent(h.slice(8));
      if (productById[hPid]) openProductPage(hPid, true);
    }
  }

  document.addEventListener('keydown', function(ev) {
    if (ev.key === 'Escape') {
      closeLightbox();
      if (basketModal) basketModal.classList.remove('open');
    }
  });
})();
"""


def _render_server_side_product_page(
    *,
    prod: dict,
    all_prods: list[dict],
    brand_name: str,
    home_url: str,
    product_url_prefix: str,
    single_wa_href: str | None,
    has_wa: bool,
    call_phone: str,
    sms_phone: str,
    ping_base_url: str,
) -> str:
    pid = prod["id"]
    images = prod["images"]
    if images:
        stage_html = (
            f'<img id="pdMainImg" src="{html.escape(images[0], quote=True)}" '
            f'alt="{html.escape(prod["title"], quote=True)}" />'
            f'<span class="gallery-zoom-hint">کلیک برای بزرگ‌نمایی</span>'
        )
    else:
        stage_html = f'<div class="p-schematic cat-{html.escape(prod["category_icon"], quote=True)}" style="width:100%;height:100%;">{prod["fallback_svg"]}</div>'

    thumbs_html = ""
    if len(images) > 1:
        t_btns = [
            f'<button type="button" class="thumb-btn{" active" if i == 0 else ""}" data-thumb-src="{html.escape(u, quote=True)}">'
            f'<img src="{html.escape(u, quote=True)}" alt="" /></button>'
            for i, u in enumerate(images)
        ]
        thumbs_html = f'<div class="thumb-row">{"".join(t_btns)}</div>'

    specs_html = ""
    if prod["quick_specs"]:
        tiles = [
            f'<div class="pd-spec-tile"><div class="pd-spec-k">{html.escape(qs["label"])}</div>'
            f'<div class="pd-spec-v">{html.escape(qs["value"])}</div></div>'
            for qs in prod["quick_specs"]
        ]
        specs_html = f'<div class="pd-specs-grid">{"".join(tiles)}</div>'

    hl_html = ""
    if prod["highlights"]:
        items = [
            f'<li class="hl-item"><span class="hl-check">✓</span><span>{html.escape(h)}</span></li>'
            for h in prod["highlights"]
        ]
        hl_html = (
            '<div class="surface pd-section-card">'
            '<h2 class="pd-sec-title">ویژگی‌های فنی و مزایای مهندسی</h2>'
            f'<ul class="hl-grid">{"".join(items)}</ul></div>'
        )

    rel_prods = [p for p in all_prods if p["id"] != pid and p["category_id"] == prod["category_id"]][:4]
    rel_html = ""
    if rel_prods:
        r_cards = []
        for rp in rel_prods:
            r_url = f"{product_url_prefix}{quote(rp['id'])}"
            r_vis = (
                f'<img src="{html.escape(rp["images"][0], quote=True)}" alt="{html.escape(rp["title"], quote=True)}" loading="lazy" class="p-photo" />'
                if rp["images"]
                else f'<div class="p-schematic cat-{html.escape(rp["category_icon"], quote=True)}">{rp["fallback_svg"]}</div>'
            )
            r_cards.append(
                f'<article class="product-card" data-pid="{html.escape(rp["id"], quote=True)}" data-ptitle="{html.escape(rp["title"], quote=True)}">'
                f'<a href="{html.escape(r_url, quote=True)}" class="p-media" data-open-product="{html.escape(rp["id"], quote=True)}">{r_vis}'
                f'<div class="p-media-top"><span class="p-brand-tag">{html.escape(rp["brand"])}</span></div></a>'
                f'<div class="p-body"><h3 class="p-title"><a href="{html.escape(r_url, quote=True)}" data-open-product="{html.escape(rp["id"], quote=True)}">{html.escape(rp["title"])}</a></h3>'
                f'<div class="p-actions" style="grid-template-columns:1fr;"><a href="{html.escape(r_url, quote=True)}" class="p-btn-detail" data-open-product="{html.escape(rp["id"], quote=True)}">مشاهده مشخصات و مدل‌ها</a></div></div></article>'
            )
        rel_html = (
            f'<div class="surface pd-section-card">'
            f'<h2 class="pd-sec-title">محصولات مشابه در دسته {html.escape(prod["category_title"])}</h2>'
            f'<div class="related-grid">{"".join(r_cards)}</div></div>'
        )

    ping_call_attr = f' data-ping="{html.escape(ping_base_url + "?a=call", quote=True)}"' if ping_base_url else ""
    ping_sms_attr = f' data-ping="{html.escape(ping_base_url + "?a=sms", quote=True)}"' if ping_base_url else ""
    wa_cta = (
        f'<a class="btn btn-wa" href="{html.escape(single_wa_href, quote=True)}">استعلام فوری قیمت در واتساپ</a>'
        if (has_wa and single_wa_href)
        else ""
    )
    call_cta = (
        f'<a class="pd-mini-link" href="tel:{html.escape(call_phone, quote=True)}"{ping_call_attr}>تماس مستقیم</a>'
        if call_phone
        else "<span></span>"
    )
    sms_cta = (
        f'<a class="pd-mini-link" href="sms:{html.escape(sms_phone, quote=True)}"{ping_sms_attr}>ارسال پیامک</a>'
        if sms_phone
        else "<span></span>"
    )
    badge_html = f'<span class="p-badge">{html.escape(prod["badge"])}</span>' if prod["badge"] else ""
    series_html = (
        f'<span class="p-series" dir="ltr" style="max-width:none;">{html.escape(prod["series_code"])}</span>'
        if prod["series_code"]
        else ""
    )
    sub_html = f'<p class="pd-subtitle">{html.escape(prod["subtitle"])}</p>' if prod["subtitle"] else ""

    return f'''<div class="pd-wrap">
      <div class="pd-nav-bar">
        <a href="{html.escape(home_url, quote=True)}" class="pd-back-btn" id="pdBackBtn">← بازگشت به همه محصولات</a>
        <nav class="pd-breadcrumb" aria-label="مسیر">
          <a href="{html.escape(home_url, quote=True)}" id="pdHomeBcLink">ویترین {html.escape(brand_name)}</a>
          <span>/</span>
          <a href="{html.escape(home_url, quote=True)}" id="pdCatBcLink">{html.escape(prod["category_title"])}</a>
          <span>/</span>
          <span class="pd-bc-cur">{html.escape(prod["title"])}</span>
        </nav>
      </div>
      <div class="pd-hero-grid">
        <div class="pd-gallery-card">
          <div class="gallery-stage" id="pdGalleryStage">{stage_html}</div>
          {thumbs_html}
        </div>
        <aside class="surface pd-info-card">
          <div class="pd-meta-row">
            <span class="p-brand-tag">{html.escape(prod["brand"])}</span>
            {badge_html}
            {series_html}
          </div>
          <h1 class="pd-title">{html.escape(prod["title"])}</h1>
          {sub_html}
          {specs_html}
          <div class="pd-cta-stack">
            {wa_cta}
            <button type="button" class="btn btn-outline" id="pdPickFamilyBtn">+ افزودن کلی محصول به سبد استعلام</button>
            <div class="pd-cta-row">
              {call_cta}
              {sms_cta}
              <button type="button" class="pd-mini-link" id="pdCopyLinkBtn">کپی لینک</button>
            </div>
          </div>
        </aside>
      </div>
      <div class="surface pd-section-card">
        <h2 class="pd-sec-title">معرفی و توضیحات تخصصی</h2>
        <p class="pd-desc-body">{html.escape(prod["description"] or prod["subtitle"])}</p>
      </div>
      {hl_html}
      <div id="pdModelsBox"></div>
      {rel_html}
    </div>'''


def render_catalog_landing_html(
    *,
    brand_name: str,
    tagline: str,
    hero_note: str | None,
    categories: list[dict] | None,
    products: list[dict] | None,
    whatsapp_phone: str | None,
    call_phone: str | None,
    code: str | None = None,
    customer_name: str | None = None,
    initial_product_id: str | None = None,
    base_path: str = "/c",
    public_origin: str = "",
) -> str:
    safe_brand = html.escape(brand_name or DEFAULT_BRAND_NAME)
    safe_tagline = html.escape(tagline or "")
    safe_hero_note = _format_hero_note_html(hero_note)
    greeting_name = clean_customer_greeting_name(customer_name)
    greeting_text = (
        f"ویترین اختصاصی همکاری برای {html.escape(greeting_name)}"
        if greeting_name
        else "فروش ویژه همکاران، مجریان و فروشگاه‌ها"
    )

    if code:
        home_url = f"/c/{quote(code)}"
        product_url_prefix = f"/c/{quote(code)}/p/"
    elif base_path == "":
        home_url = "/"
        product_url_prefix = "/p/"
    else:
        home_url = "/c"
        product_url_prefix = "/c/p/"

    intl_wa = normalize_intl_iran_mobile(whatsapp_phone)
    clean_call = normalize_local_iran_phone(call_phone) or re.sub(r"[^\d+]", "", str(call_phone or "")).strip()
    display_call = format_iran_phone_display(clean_call)
    sms_phone = clean_call if clean_call.startswith("09") else (f"0{intl_wa[2:]}" if intl_wa else "")
    display_sms = format_iran_phone_display(sms_phone)

    def _action_href(action: str, product_title: str | None = None, wa_text: str | None = None) -> str | None:
        if code:
            base = f"/c/{quote(code)}/go/{action}"
            params = []
            if product_title:
                params.append(f"p={quote(product_title[:120])}")
            if wa_text:
                params.append(f"m={quote(wa_text[:300])}")
            return f"{base}?{'&'.join(params)}" if params else base
        if action == "wa":
            if not intl_wa:
                return None
            msg = wa_text or f"سلام و وقت بخیر (تیم فروش)، از ویترین محصولات {brand_name} برای دریافت لیست قیمت همکاری پیام می‌دم."
            return f"https://wa.me/{intl_wa}?text={quote(msg)}"
        if action == "call":
            return f"tel:{clean_call}" if clean_call else None
        return None

    primary_wa_href = _action_href(
        "wa",
        product_title="دریافت لیست قیمت همکاری",
        wa_text=f"سلام و وقت بخیر (تیم فروش)، از ویترین آنلاین {brand_name} برای دریافت لیست قیمت همکاری پیام می‌دم.",
    )
    ping_base_url = f"/c/{quote(code)}/ping" if code else ""
    wa_base_for_js = f"/c/{quote(code)}/go/wa" if code else (f"https://wa.me/{intl_wa}" if intl_wa else "")

    raw_cats = categories if isinstance(categories, list) and len(categories) > 0 else DEFAULT_CATALOG_CATEGORIES
    active_cats = sorted(
        [c for c in raw_cats if isinstance(c, dict) and c.get("active", True) and str(c.get("title") or "").strip()],
        key=lambda x: int(x.get("sort_order") or 0),
    )
    cat_map: dict[str, dict] = {}
    for c in active_cats:
        cid = str(c.get("id") or "").strip()
        if cid:
            cat_map[cid] = c

    raw_prods = products if isinstance(products, list) and len(products) > 0 else DEFAULT_CATALOG_PRODUCTS
    active_prods = sorted(
        [p for p in raw_prods if isinstance(p, dict) and p.get("active", True) and str(p.get("title") or "").strip()],
        key=lambda x: int(x.get("sort_order") or 0),
    )

    brand_counts: dict[str, int] = {}
    cat_counts: dict[str, int] = {}
    for p in active_prods:
        bname = str(p.get("brand") or "EMAUX").strip()
        if bname:
            brand_counts[bname] = brand_counts.get(bname, 0) + 1
        cid = str(p.get("category_id") or "").strip()
        if cid:
            cat_counts[cid] = cat_counts.get(cid, 0) + 1

    # Mobile/Tablet Pills + Desktop Sidebar lists
    brand_pills_mobile = ""
    side_brands_html = ""
    if len(brand_counts) > 1:
        b_pills = [
            f'<button type="button" class="brand-pill active" data-brand-filter="all">همه برندها ({to_fa_digits(len(active_prods))})</button>'
        ]
        for bname, bcnt in brand_counts.items():
            b_pills.append(
                f'<button type="button" class="brand-pill" data-brand-filter="{html.escape(bname, quote=True)}">'
                f'<span dir="ltr">{html.escape(bname)}</span> <span class="pill-cnt">({to_fa_digits(bcnt)})</span></button>'
            )
        brand_pills_mobile = f'<div class="cat-bar" id="brandBar">{"".join(b_pills)}</div>'
        side_brands_html = (
            '<div><div class="side-block-title">برندها</div>'
            f'<div class="side-brands">{"".join(b_pills)}</div></div>'
            '<div class="side-divider"></div>'
        )

    cat_pills_mobile = ""
    side_cats_html = ""
    if len(active_cats) > 0:
        m_pills = [
            f'<button type="button" class="cat-pill active" data-filter="all">همه دسته‌ها ({to_fa_digits(len(active_prods))})</button>'
        ]
        s_items = [
            f'<button type="button" class="side-item active" data-filter="all"><span>همه دسته‌ها</span><span class="side-cnt">{to_fa_digits(len(active_prods))}</span></button>'
        ]
        for c in active_cats:
            cid = str(c.get("id") or "").strip()
            cnt = cat_counts.get(cid, 0)
            if cnt == 0:
                continue
            ctitle_esc = html.escape(str(c.get("title") or ""))
            m_pills.append(
                f'<button type="button" class="cat-pill" data-filter="{html.escape(cid, quote=True)}">'
                f'{ctitle_esc} <span class="pill-cnt">({to_fa_digits(cnt)})</span></button>'
            )
            s_items.append(
                f'<button type="button" class="side-item" data-filter="{html.escape(cid, quote=True)}">'
                f'<span>{ctitle_esc}</span><span class="side-cnt">{to_fa_digits(cnt)}</span></button>'
            )
        cat_pills_mobile = f'<div class="cat-bar" id="catBar">{"".join(m_pills)}</div>'
        side_cats_html = (
            '<div><div class="side-block-title">دسته‌بندی محصولات</div>'
            f'<div class="side-list">{"".join(s_items)}</div></div>'
        )

    product_cards_html: list[str] = []
    serialized_products_for_js: list[dict] = []
    initial_prod_obj: dict | None = None

    for idx, item in enumerate(active_prods):
        p_id = str(item.get("id") or f"item-{idx + 1}").strip()
        p_cat_id = str(item.get("category_id") or "").strip()
        cat_obj = cat_map.get(p_cat_id) or {}
        cat_title = str(cat_obj.get("title") or "تجهیزات تخصصی").strip()
        cat_icon = str(cat_obj.get("icon") or "pump").strip()

        p_title = str(item.get("title") or "").strip()
        p_series = str(item.get("series_code") or "").strip()
        p_brand = str(item.get("brand") or "EMAUX").strip()
        p_badge = str(item.get("badge") or "").strip()
        p_sub = str(item.get("subtitle") or "").strip()
        p_desc = str(item.get("description") or p_sub).strip()
        p_wa_text = str(item.get("wa_text") or "").strip() or (
            f"سلام و وقت بخیر (تیم فروش)، از ویترین محصولات {brand_name} برای استعلام قیمت همکاری «{p_title}» پیام می‌دم."
        )

        raw_images = [str(u).strip() for u in (item.get("images") or []) if str(u).strip()]
        images = [
            _branded_product_image_url(u, p_id, im_i)
            for im_i, u in enumerate(raw_images, start=1)
        ]
        highlights = [str(h).strip() for h in (item.get("highlights") or []) if str(h).strip()]
        quick_specs = [
            {"label": str(qs.get("label") or "").strip(), "value": str(qs.get("value") or "").strip()}
            for qs in (item.get("quick_specs") or [])
            if isinstance(qs, dict) and str(qs.get("label") or "").strip()
        ]
        spec_columns = [str(col).strip() for col in (item.get("spec_columns") or []) if str(col).strip()]
        models_clean = []
        model_codes_blob = []
        for m in (item.get("models") or []):
            if not isinstance(m, dict):
                continue
            m_code = str(m.get("code") or "").strip()
            m_cells = [str(c).strip() for c in (m.get("cells") or [])]
            if not m_code and m_cells:
                m_code = m_cells[0]
            if m_code:
                models_clean.append({"code": m_code, "cells": m_cells})
                model_codes_blob.append(m_code)
                model_codes_blob.extend(m_cells)

        calc_tags = [str(t).strip() for t in (item.get("calc_tags") or []) if str(t).strip()]
        fallback_svg = _technical_illustration_svg(cat_icon, p_brand, p_series)
        prod_url = f"{product_url_prefix}{quote(p_id)}"

        if images:
            visual_html = f'<img src="{html.escape(images[0], quote=True)}" alt="{html.escape(p_title, quote=True)}" loading="lazy" class="p-photo" />'
        else:
            visual_html = f'<div class="p-schematic cat-{html.escape(cat_icon, quote=True)}">{fallback_svg}</div>'

        quick_chips_html = ""
        if quick_specs:
            chips = [
                f'<span class="q-chip"><span class="q-lbl">{html.escape(qs["label"])}:</span> <strong>{html.escape(qs["value"])}</strong></span>'
                for qs in quick_specs[:3]
            ]
            quick_chips_html = f'<div class="q-row">{"".join(chips)}</div>'

        models_pill = (
            f'<span class="p-models-pill">{to_fa_digits(len(models_clean))} مدل فنی</span>'
            if len(models_clean) > 0
            else ""
        )

        search_blob = html.escape(
            f"{p_title} {p_series} {p_brand} {p_sub} {p_desc} {cat_title} {' '.join(model_codes_blob)}".lower(),
            quote=True,
        )

        product_cards_html.append(
            f'''<article class="product-card" data-brand="{html.escape(p_brand, quote=True)}" data-cat="{html.escape(p_cat_id, quote=True)}" data-search="{search_blob}" data-pid="{html.escape(p_id, quote=True)}" data-ptitle="{html.escape(p_title, quote=True)}">
              <a href="{html.escape(prod_url, quote=True)}" class="p-media" data-open-product="{html.escape(p_id, quote=True)}">
                {visual_html}
                <div class="p-media-top">
                  <span class="p-brand-tag">{html.escape(p_brand)}</span>
                  {f'<span class="p-badge">{html.escape(p_badge)}</span>' if p_badge else ''}
                </div>
                {models_pill}
              </a>
              <div class="p-body">
                <div class="p-cat-line">
                  <span class="p-cat">{html.escape(cat_title)}</span>
                  {f'<span class="p-series" dir="ltr">{html.escape(p_series)}</span>' if p_series else ''}
                </div>
                <h2 class="p-title"><a href="{html.escape(prod_url, quote=True)}" data-open-product="{html.escape(p_id, quote=True)}">{html.escape(p_title)}</a></h2>
                {f'<p class="p-sub">{html.escape(p_sub)}</p>' if p_sub else ''}
                {quick_chips_html}
                <div class="p-actions">
                  <a href="{html.escape(prod_url, quote=True)}" class="p-btn-detail" data-open-product="{html.escape(p_id, quote=True)}">
                    <span>مشاهده و مدل‌ها</span>
                  </a>
                  <button type="button" class="p-btn-pick" data-pick-btn>
                    <svg class="ico-sm pick-plus" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    <svg class="ico-sm pick-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    <span class="pick-label">استعلام</span>
                  </button>
                </div>
              </div>
            </article>'''
        )

        p_serialized = {
            "id": p_id,
            "category_id": p_cat_id,
            "category_title": cat_title,
            "category_icon": cat_icon,
            "title": p_title,
            "series_code": p_series,
            "brand": p_brand,
            "badge": p_badge,
            "subtitle": p_sub,
            "description": p_desc,
            "images": images,
            "highlights": highlights,
            "quick_specs": quick_specs,
            "spec_columns": spec_columns,
            "models": models_clean,
            "calc_tags": calc_tags,
            "wa_text": p_wa_text,
            "fallback_svg": fallback_svg,
        }
        serialized_products_for_js.append(p_serialized)
        if initial_product_id and p_id == initial_product_id:
            initial_prod_obj = p_serialized

    ping_attr = f' data-ping="{html.escape(ping_base_url + "?a=call", quote=True)}"' if ping_base_url else ""
    sms_ping_attr = f' data-ping="{html.escape(ping_base_url + "?a=sms", quote=True)}"' if ping_base_url else ""

    priority_contact_html = ""
    priority_num = clean_call or normalize_local_iran_phone(DEFAULT_CALL_PHONE)
    if priority_num:
        p_disp = format_iran_phone_display(priority_num)
        p_intl = normalize_intl_iran_mobile(priority_num)
        p_wa_href = primary_wa_href if (p_intl and p_intl == intl_wa and primary_wa_href) else (
            f"https://wa.me/{p_intl}?text={quote(f'سلام و وقت بخیر (تیم فروش)، از ویترین محصولات {brand_name} پیام می‌دم.')}"
            if p_intl
            else None
        )
        p_sms_btn = (
            f'<a class="p-contact-btn p-sms" href="sms:{html.escape(priority_num, quote=True)}"{sms_ping_attr}>{_ICO_SMS}<span>پیامک</span></a>'
            if priority_num.startswith("09")
            else ""
        )
        p_wa_btn = (
            f'<a class="p-contact-btn p-wa" href="{html.escape(p_wa_href, quote=True)}">{_ICO_WA_SM}<span>واتساپ</span></a>'
            if p_wa_href
            else ""
        )
        priority_contact_html = f'''<div class="priority-line">
          <div class="priority-info">
            <span class="priority-badge">اولویت اول • تماس و پیام</span>
            <div class="priority-num" dir="ltr">{html.escape(p_disp)}</div>
          </div>
          <div class="priority-actions">
            <a class="p-contact-btn p-call" href="tel:{html.escape(priority_num, quote=True)}"{ping_attr}>{_ICO_PHONE}<span>تماس</span></a>
            {p_wa_btn}
            {p_sms_btn}
          </div>
        </div>'''

    office_phones_html = []
    phones_seen: set[str] = {priority_num} if priority_num else set()
    all_phones = ([normalize_local_iran_phone(whatsapp_phone)] if whatsapp_phone else []) + list(OFFICE_PHONES_LIST)
    for ph in all_phones:
        digits = normalize_local_iran_phone(ph)
        if not digits or digits in phones_seen:
            continue
        phones_seen.add(digits)
        disp = format_iran_phone_display(digits)
        if digits.startswith("09"):
            ph_intl = normalize_intl_iran_mobile(digits)
            ph_wa_msg = quote(f"سلام و وقت بخیر (تیم فروش)، از ویترین محصولات {brand_name} پیام می‌دم.")
            ph_wa_link = (
                f'<a class="office-chip-sub wa" href="https://wa.me/{ph_intl}?text={ph_wa_msg}" title="واتساپ">واتساپ</a>'
                if ph_intl
                else ""
            )
            office_phones_html.append(
                f'<div class="office-mobile-chip">'
                f'<a class="office-chip-main" href="tel:{html.escape(digits, quote=True)}"{ping_attr}>{_ICO_PHONE}<span dir="ltr">{html.escape(disp)}</span></a>'
                f'<a class="office-chip-sub" href="sms:{html.escape(digits, quote=True)}"{sms_ping_attr} title="ارسال پیامک">پیامک</a>'
                f'{ph_wa_link}</div>'
            )
        else:
            office_phones_html.append(
                f'<a class="office-chip" href="tel:{html.escape(digits, quote=True)}"{ping_attr}>{_ICO_PHONE}<span dir="ltr">{html.escape(disp)}</span></a>'
            )
    for site_host in OFFICE_WEBSITES:
        office_phones_html.append(
            f'<a class="office-chip" href="https://{html.escape(site_host, quote=True)}" target="_blank" rel="noopener">{_ICO_GLOBE}<span dir="ltr">{html.escape(site_host)}</span></a>'
        )

    # Dynamic SEO / OpenGraph metadata & SSR product view
    if initial_prod_obj:
        page_title = f"{html.escape(initial_prod_obj['title'])} | {safe_brand}"
        og_title = html.escape(initial_prod_obj["title"])
        og_desc = html.escape(initial_prod_obj["subtitle"] or initial_prod_obj["description"] or tagline or "")
        og_img_tag = ""
        if initial_prod_obj["images"]:
            img_abs = (
                f"{public_origin.rstrip('/')}{initial_prod_obj['images'][0]}"
                if public_origin and initial_prod_obj["images"][0].startswith("/")
                else initial_prod_obj["images"][0]
            )
            og_img_tag = f'\n<meta property="og:image" content="{html.escape(img_abs, quote=True)}" />'
        single_wa_initial = _action_href("wa", initial_prod_obj["title"], initial_prod_obj["wa_text"])
        initial_product_html = _render_server_side_product_page(
            prod=initial_prod_obj,
            all_prods=serialized_products_for_js,
            brand_name=brand_name or DEFAULT_BRAND_NAME,
            home_url=home_url,
            product_url_prefix=product_url_prefix,
            single_wa_href=single_wa_initial,
            has_wa=bool(intl_wa),
            call_phone=clean_call,
            sms_phone=sms_phone,
            ping_base_url=ping_base_url,
        )
        hero_hidden_cls = " is-hidden"
        cat_active_cls = ""
        prod_active_cls = " active"
        effective_init_pid = initial_prod_obj["id"]
    else:
        page_title = f"{safe_brand} — ویترین محصولات و محاسبه‌گر استخر و سونا"
        og_title = f"{safe_brand} — ویترین محصولات و استعلام همکاری"
        og_desc = safe_tagline
        og_img_tag = ""
        initial_product_html = ""
        hero_hidden_cls = ""
        cat_active_cls = " active"
        prod_active_cls = ""
        effective_init_pid = None

    js_payload = json.dumps(
        {
            "brand": brand_name or DEFAULT_BRAND_NAME,
            "waBase": wa_base_for_js,
            "pingBase": ping_base_url,
            "tracked": bool(code),
            "hasWa": bool(intl_wa),
            "homeUrl": home_url,
            "productUrlPrefix": product_url_prefix,
            "initialProductId": effective_init_pid,
            "callPhone": clean_call,
            "smsPhone": sms_phone,
            "products": serialized_products_for_js,
        },
        ensure_ascii=False,
    ).replace("</", "<\\/")

    final_js = _CATALOG_JS.replace("__JS_PAYLOAD__", js_payload)
    total_fa = to_fa_digits(len(active_prods))

    canonical_origin = (public_origin.rstrip("/") if public_origin else "").replace("://www.", "://")
    canonical_tag = ""
    if canonical_origin:
        canonical_path = f"{product_url_prefix}{quote(effective_init_pid)}" if effective_init_pid else home_url
        canonical_esc = html.escape(f"{canonical_origin}{canonical_path}", quote=True)
        canonical_tag = (
            f'\n<link rel="canonical" href="{canonical_esc}" />'
            f'\n<meta property="og:url" content="{canonical_esc}" />'
        )

    return f'''<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#091d36" />
<title>{page_title}</title>
<meta name="description" content="{og_desc}" />{canonical_tag}
<meta property="og:title" content="{og_title}" />
<meta property="og:description" content="{og_desc}" />
<meta property="og:type" content="website" />{og_img_tag}
<link rel="stylesheet" href="/fonts/vazirmatn.css" />
<style>{_CATALOG_CSS}</style>
<script>
  (function(){{
    try {{
      if (localStorage.getItem('rahab_cat_theme') === 'dark') {{
        document.documentElement.classList.add('dark');
      }}
    }} catch (e) {{}}
  }})();
</script>
</head>
<body>
  <div class="toast" id="toast"></div>

  <nav class="topbar">
    <div class="topbar-inner">
      <a href="{html.escape(home_url, quote=True)}" class="brand-mini" id="brandHomeLink">
        <div class="brand-mark">ر</div>
        <div style="min-width:0">
          <div class="brand-mini-title">{safe_brand}</div>
          <div class="brand-mini-sub">واحد فروش همکاری • تیم فروش</div>
        </div>
      </a>

      <div class="nav-center" role="tablist">
        <button type="button" class="nav-link active" data-view-tab="catalog">ویترین محصولات</button>
        <button type="button" class="nav-link" data-view-tab="calculator">محاسبه‌گر مهندسی</button>
      </div>

      <div class="nav-actions">
        {f'<a class="nav-phone-pill" href="tel:{html.escape(clean_call, quote=True)}"{ping_attr}>{_ICO_PHONE}<span class="num-ltr" dir="ltr">{html.escape(display_call)}</span></a>' if clean_call else ''}
        <button type="button" class="icon-btn" id="shareBtn" title="اشتراک‌گذاری صفحه">{_ICO_SHARE}</button>
        <button type="button" class="icon-btn" id="themeBtn" title="تغییر تم روشن / تاریک">
          <svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
        </button>
        {f'<a class="icon-btn nav-mobile-call" href="sms:{html.escape(sms_phone, quote=True)}"{sms_ping_attr} title="ارسال پیامک ({html.escape(display_sms)})">{_ICO_SMS}</a>' if sms_phone else ''}
        {f'<a class="icon-btn nav-mobile-call" href="tel:{html.escape(clean_call, quote=True)}"{ping_attr} title="تماس مستقیم ({html.escape(display_call)})">{_ICO_PHONE}</a>' if clean_call else ''}
      </div>
    </div>
  </nav>

  <main class="wrap">
    <header class="hero{hero_hidden_cls}" id="heroSection">
      <div class="hero-glow"></div>
      <div class="hero-grid">
        <div>
          <div class="pill-live">
            <span class="live-dot"></span>
            <span>{greeting_text}</span>
          </div>
          <h1>{safe_brand}</h1>
          {f'<p class="hero-tagline">{safe_tagline}</p>' if safe_tagline else ''}
          {f'<div class="hero-note">{safe_hero_note}</div>' if safe_hero_note else ''}
        </div>
        <div class="hero-side">
          <div class="kpi-row">
            <div class="kpi-tile">
              <div class="kpi-val">۲۴ ماه</div>
              <div class="kpi-lbl">گارانتی شرکتی</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-val">تأمین مستقیم</div>
              <div class="kpi-lbl">واردکننده اصلی</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-val">پیش‌فاکتور فوری</div>
              <div class="kpi-lbl">ارسال سراسری</div>
            </div>
          </div>
          <div class="hero-ctas">
            {f'<a class="btn btn-wa" href="{html.escape(primary_wa_href, quote=True)}">{_ICO_WA}<span>واتساپ همکاری (تیم فروش)</span></a>' if primary_wa_href and intl_wa else ''}
            <div class="hero-ctas-sub">
              {f'<a class="btn btn-hero-call" href="tel:{html.escape(clean_call, quote=True)}"{ping_attr}>{_ICO_PHONE}<span>تماس (<span class="num-ltr" dir="ltr">{html.escape(display_call)}</span>)</span></a>' if clean_call else ''}
              {f'<a class="btn btn-hero-call" href="sms:{html.escape(sms_phone, quote=True)}"{sms_ping_attr}>{_ICO_SMS}<span>ارسال پیامک</span></a>' if sms_phone else ''}
            </div>
          </div>
        </div>
      </div>
    </header>

    <!-- Mobile Mode Switcher -->
    <div class="mode-tabs{hero_hidden_cls}" id="modeTabsBar" role="tablist">
      <button type="button" class="mode-tab active" data-view-tab="catalog">
        <svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        <span>ویترین محصولات</span>
      </button>
      <button type="button" class="mode-tab" data-view-tab="calculator">
        <svg class="ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="16" y1="14" x2="16" y2="18"/></svg>
        <span>محاسبه‌گر مهندسی</span>
      </button>
    </div>

    <!-- VIEW 1: WIDE PRODUCT SHOWROOM -->
    <section class="view-panel{cat_active_cls}" id="view-catalog">
      <div class="showroom-layout">
        <aside class="surface desktop-sidebar">
          {side_brands_html}
          {side_cats_html}
        </aside>

        <div class="showroom-main">
          <div class="toolbar-row">
            <div class="search-wrap">
              <svg class="search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="search" id="searchInput" class="search-input" placeholder="جستجوی نام محصول، برند یا کد مدل (SPH200، MFV24، HE60، G6500...)" />
            </div>
          </div>

          <div class="mobile-filters">
            {brand_pills_mobile}
            {cat_pills_mobile}
          </div>

          <div class="result-meta">
            <span class="result-count" id="resultCount">نمایش <strong>{total_fa}</strong> از {total_fa} محصول</span>
            <button type="button" class="reset-filter-btn" id="resetFilterBtn">✕ پاک کردن فیلترها</button>
          </div>

          <div class="product-grid" id="productGrid">
            {''.join(product_cards_html)}
          </div>
          <div class="empty-search surface" id="emptySearch">
            محصول یا کد مدلی با این عبارت پیدا نشد. برای استعلام مدل خاص مستقیم در واتساپ پیام دهید.
          </div>
        </div>
      </div>
    </section>

    <!-- VIEW 2: DEDICATED FULL-PAGE PRODUCT DETAIL -->
    <section class="view-panel{prod_active_cls}" id="view-product">{initial_product_html}</section>

    <!-- VIEW 3: ENGINEERING CALCULATOR -->
    <section class="view-panel" id="view-calculator">
      <div class="calc-layout">
        <div class="surface calc-card">
          <div>
            <div style="font-size:15.5px;font-weight:800;color:var(--text);">محاسبه‌گر مهندسی استخر، جکوزی و سونا</div>
            <div style="font-size:12px;color:var(--muted);margin-top:2px;">ابعاد و کاربری پروژه را وارد کنید تا ظرفیت پمپ، فیلتر شنی، گرمایش و مدل‌های پیشنهادی محاسبه شود.</div>
          </div>

          <div class="calc-subtabs">
            <button type="button" class="calc-subtab active" data-calc-type="pool">استخر</button>
            <button type="button" class="calc-subtab" data-calc-type="jacuzzi">جکوزی</button>
            <button type="button" class="calc-subtab" data-calc-type="sauna">سونا</button>
          </div>

          <div id="calcInputsPool" class="calc-grid">
            <div class="field-box"><label class="field-lbl">روش ورود استخر</label><select id="poolInputMode" class="field-inp"><option value="dims" selected>ورود طول و عرض و عمق</option><option value="vol">ورود مستقیم حجم کل</option></select></div>
            <div class="field-box"><label class="field-lbl">نوع استخر (جدول فنی)</label><select id="poolEnv" class="field-inp"><option value="outdoor" selected>روباز (تصفیه ۴ ساعته ÷ ۴)</option><option value="indoor">سرپوشیده (تصفیه ۸ ساعته ÷ ۸)</option></select></div>
            <div class="field-box" data-pool-dims="1"><label class="field-lbl">طول استخر (متر)</label><input type="number" step="0.1" min="0.5" max="150" id="poolLen" value="8" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box" data-pool-dims="1"><label class="field-lbl">عرض استخر (متر)</label><input type="number" step="0.1" min="0.5" max="80" id="poolWid" value="4" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box" data-pool-dims="1"><label class="field-lbl">عمق میانگین (متر)</label><input type="number" step="0.1" min="0.3" max="6" id="poolAvgD" value="1.5" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box" data-pool-vol="1" style="display:none;"><label class="field-lbl">حجم کل استخر (مترمکعب)</label><input type="number" step="1" min="1" max="5000" id="poolVol" value="50" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box"><label class="field-lbl">دمای اولیه آب (°C)</label><input type="number" step="1" min="0" max="40" id="poolTInit" value="15" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box"><label class="field-lbl">دمای مطلوب استخر (°C)</label><input type="number" step="1" min="15" max="45" id="poolTTarget" value="28" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box"><label class="field-lbl">زمان گرمایش مبدل (ساعت)</label><input type="number" step="1" min="1" max="72" id="poolHours" value="12" class="field-inp" inputmode="decimal" /></div>
          </div>

          <div id="calcInputsJacuzzi" class="calc-grid" style="display:none;">
            <div class="field-box"><label class="field-lbl">مبنای محاسبه جکوزی</label><select id="jacMode" class="field-inp"><option value="people" selected>بر اساس تعداد نفرات (۲ نازل/نفر)</option><option value="nozzles">ورود مستقیم تعداد نازل</option></select></div>
            <div class="field-box"><label class="field-lbl">فاز برق در دسترس</label><select id="jacPhase" class="field-inp"><option value="both" selected>تک‌فاز و سه‌فاز</option><option value="1">فقط تک‌فاز</option><option value="3">فقط سه‌فاز</option></select></div>
            <div class="field-box" id="jacPeopleBox"><label class="field-lbl">ظرفیت جکوزی (نفر)</label><input type="number" step="1" min="1" max="30" id="jacPeople" value="4" class="field-inp" inputmode="numeric" /></div>
            <div class="field-box" id="jacNozzlesBox" style="display:none;"><label class="field-lbl">تعداد کل نازل جت</label><input type="number" step="1" min="1" max="60" id="jacJets" value="8" class="field-inp" inputmode="numeric" /></div>
            <div class="field-box"><label class="field-lbl">نازل به ازای هر نفر</label><input type="number" step="1" min="1" max="6" id="jacPerPerson" value="2" class="field-inp" inputmode="numeric" /></div>
            <div class="field-box"><label class="field-lbl">قدرت هر نازل (اسب بخار)</label><input type="number" step="0.05" min="0.25" max="2" id="jacHpPer" value="0.75" class="field-inp" inputmode="decimal" /></div>
          </div>

          <div id="calcInputsSauna" class="calc-grid" style="display:none;">
            <div class="field-box"><label class="field-lbl">نوع سونا</label><select id="saunaMode" class="field-inp"><option value="dry" selected>سونا خشک (هیتر برقی)</option><option value="steam">سونا بخار (ژنراتور بخار)</option></select></div>
            <div class="field-box"><label class="field-lbl">روش ورود اتاق سونا</label><select id="saunaInputMode" class="field-inp"><option value="dims" selected>ورود ابعاد اتاق</option><option value="vol">ورود مستقیم حجم (مترمکعب)</option></select></div>
            <div class="field-box" data-sauna-dims="1"><label class="field-lbl">طول اتاق (متر)</label><input type="number" step="0.1" min="0.5" max="20" id="saunaLen" value="2.2" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box" data-sauna-dims="1"><label class="field-lbl">عرض اتاق (متر)</label><input type="number" step="0.1" min="0.5" max="20" id="saunaWid" value="2.0" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box" data-sauna-dims="1"><label class="field-lbl">ارتفاع اتاق (متر)</label><input type="number" step="0.1" min="1.5" max="5" id="saunaHei" value="2.1" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box" id="saunaGlassBox" data-sauna-dims="1"><label class="field-lbl">سطح شیشه/سنگ عایق‌نشده (m²)</label><input type="number" step="0.1" min="0" max="50" id="saunaGlass" value="0" class="field-inp" inputmode="decimal" /></div>
            <div class="field-box" data-sauna-vol="1" style="display:none;"><label class="field-lbl">حجم اتاق سونا (مترمکعب)</label><input type="number" step="0.5" min="1" max="100" id="saunaVol" value="9" class="field-inp" inputmode="decimal" /></div>
          </div>

          <div style="font-size:11px;color:var(--muted);">
            * مقادیر فوق برآورد مهندسی اولیه جهت انتخاب تجهیزات است و برای پروژه‌های خاص توسط کارشناسان فنی نهایی می‌شود.
          </div>
          {f'<a class="btn btn-wa" id="calcSendWaBtn" href="{html.escape(primary_wa_href, quote=True)}">{_ICO_WA}<span>ارسال نتیجه محاسبه به واتساپ</span></a>' if primary_wa_href and intl_wa else ''}
        </div>

        <div class="surface calc-card">
          <div style="font-size:14px;font-weight:800;color:var(--text);">نتیجه محاسبه و ظرفیت‌های پیشنهادی</div>
          <div class="calc-results" id="calcResultsGrid"></div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
            <div style="font-size:13px;font-weight:800;color:var(--text);">تجهیزات پیشنهادی از ویترین محصولات:</div>
            <div class="calc-rec-list" id="calcMatchedProducts"></div>
          </div>
        </div>
      </div>
    </section>

    <section class="surface office-card">
      <div class="office-top-grid">
        <div>
          <div class="office-title">دفتر مرکزی فروش — واحد همکاری (تیم فروش)</div>
          <p class="office-addr">{html.escape(OFFICE_ADDRESS)}</p>
        </div>
        {priority_contact_html}
      </div>
      <div class="office-phones">
        {''.join(office_phones_html)}
      </div>
    </section>
  </main>

  <!-- Image Zoom Lightbox -->
  <div class="lightbox" id="imgLightbox" aria-hidden="true">
    <button type="button" class="lightbox-close" aria-label="بستن">✕</button>
    <img id="imgLightboxTarget" src="" alt="" />
  </div>

  <!-- Inquiry Basket Quick Drawer -->
  <div class="modal-backdrop" id="basketModal" aria-hidden="true">
    <div class="detail-sheet" role="dialog" aria-modal="true">
      <div class="sheet-head">
        <div class="sheet-head-title">سبد استعلام قیمت همکاری</div>
        <button type="button" class="icon-btn" id="basketCloseBtn" title="بستن">✕</button>
      </div>
      <div class="sheet-body" id="basketModalBody"></div>
      <div class="sheet-foot">
        <button type="button" class="btn btn-outline" id="basketClearAllBtn">پاک کردن سبد</button>
        {f'<a class="btn btn-wa" id="basketModalWaBtn" href="{html.escape(primary_wa_href, quote=True)}">ارسال لیست به واتساپ</a>' if primary_wa_href and intl_wa else ''}
      </div>
    </div>
  </div>

  {f'''<div class="bottom-bar">
    <div class="bottom-inner">
      <button type="button" class="basket-review-btn" id="openBasketBtn">
        <span id="basketCountBadge">۰ قلم</span>
      </button>
      {f'<a class="bottom-quick-btn" href="tel:{html.escape(clean_call, quote=True)}"{ping_attr} title="تماس مستقیم">{_ICO_PHONE}<span>تماس</span></a>' if clean_call else ''}
      {f'<a class="bottom-quick-btn" href="sms:{html.escape(sms_phone, quote=True)}"{sms_ping_attr} title="ارسال پیامک">{_ICO_SMS}<span>پیامک</span></a>' if sms_phone else ''}
      <a class="btn btn-wa" id="floatingWaBtn" href="{html.escape(primary_wa_href, quote=True)}">{_ICO_WA}<span id="floatingWaLabel">واتساپ (تیم فروش)</span></a>
    </div>
  </div>''' if primary_wa_href and intl_wa else ''}

  <script>{final_js}</script>
</body>
</html>'''
