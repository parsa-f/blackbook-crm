import hashlib
import io
import uuid
from pathlib import Path
from typing import Any

from PIL import Image, ImageEnhance, ImageFilter, ImageStat

try:
    import fitz  # PyMuPDF
except Exception:  # pragma: no cover
    fitz = None

# Exact 1-based page mapping for "کاتالوگ جامع هوشمند نمونه" (108 pages)
PRODUCT_PDF_PAGES: dict[str, list[int]] = {
    # EMAUX Filters & Media
    "emaux-mfv": [6],
    "emaux-p": [7],
    "emaux-t": [8],
    "emaux-tmg": [9],
    "emaux-cf": [10],
    "emaux-cf-cartridges": [11],
    "emaux-icf": [12],
    "emaux-ide": [13],
    "emaux-perlite": [14],
    # EMAUX Pumps, Heating & Disinfection
    "emaux-sph": [16],
    "emaux-sc": [17],
    "emaux-sb": [18],
    "emaux-uph": [19],
    "emaux-eph": [20],
    "emaux-he": [21],
    "emaux-nt-uv": [23],
    "emaux-fos-uv": [24],
    "emaux-ssc-nano": [25],
    "emaux-ssc-mini": [26],
    "emaux-ssc-50e": [27],
    "emaux-cl": [28],
    "emaux-endless-pool": [29],
    # EMAUX Lights, Skimmers, Fittings & Cleaning
    "emaux-lights-surface": [31],
    "emaux-lights-recessed": [31],
    "emaux-pb-waterfall": [32],
    "emaux-transformers": [33],
    "emaux-skimmers": [35],
    "emaux-drains-nozzles": [36],
    "emaux-mpv-valves": [37],
    "emaux-cleaning-tools": [38],
    # MR.POOL Filters, Media & Pumps
    "mrpool-filter-x": [41],
    "mrpool-filter-t": [42],
    "mrpool-filter-s": [43],
    "mrpool-crystal-silica": [44],
    "mrpool-filter-jcf": [45],
    "mrpool-pump-rain": [47],
    "mrpool-pump-strong": [48],
    "mrpool-pump-grand": [49],
    "mrpool-pump-ca": [50],
    "mrpool-circulating-mrp": [52],
    "mrpool-submersible-mrp": [54],
    "mrpool-pump-pm": [56],
    "mrpool-pump-cm": [57],
    "mrpool-pump-cam": [58],
    "mrpool-pump-cb": [59],
    "mrpool-pump-cs": [60],
    "mrpool-pump-compact": [61],
    "mrpool-pump-wg": [62],
    # MR.POOL Sauna, Heating, Chlorine & Cleaning
    "mrpool-sauna-calorix": [64],
    "mrpool-sauna-heatza": [65],
    "mrpool-sauna-saunox": [66],
    "mrpool-sauna-skovild": [67],
    "mrpool-sauna-loyly": [68],
    "mrpool-sauna-nordic": [69],
    "mrpool-steam-steamix": [70],
    "mrpool-steam-eco": [71],
    "mrpool-steam-firia": [72],
    "mrpool-sauna-accessories-sawo": [73, 74],
    "mrpool-electroheat": [76],
    "mrpool-he": [77],
    "mrpool-cl": [79],
    "mrpool-chlorine-tablets": [80],
    "mrpool-chlorine-powder": [80],
    "mrpool-waterfall-jwd": [82],
    "mrpool-pool-lounger": [83],
    "mrpool-leaf-skimmers": [84],
    "mrpool-floater-thermometer": [85, 89],
    "mrpool-vacuum-heads": [86],
    "mrpool-telescopic-poles": [87],
    "mrpool-pool-brushes": [88],
    "mrpool-eva-hose": [90],
    # MARTINN, RUNXIN & ERA
    "martinn-frp-tanks": [92],
    "runxin-control-valves": [93],
    "era-ball-valves-unions": [95],
    "era-elbows-90-45": [96],
    "era-sockets-tees-caps": [97],
    "era-reducers-checkvalves": [98, 99],
    # MAX POWER & ZODIAC
    "maxpower-general": [101],
    "maxpower-inverter": [102],
    "maxpower-silent-inverter": [103],
    "zodiac-duo-x": [105],
    "zodiac-ex5050q": [106],
}

EXTRACTION_BATCHES: list[dict[str, Any]] = [
    {
        "id": "maxpower_zodiac",
        "title": "ژنراتور MAX POWER و جارو ZODIAC",
        "subtitle": "صفحات ۱۰۱ تا ۱۰۶ (۵ محصول — مناسب تست سریع)",
        "product_ids": [
            "maxpower-general",
            "maxpower-inverter",
            "maxpower-silent-inverter",
            "zodiac-duo-x",
            "zodiac-ex5050q",
        ],
    },
    {
        "id": "emaux_filters",
        "title": "فیلترهای تصفیه و پرلیت EMAUX",
        "subtitle": "صفحات ۶ تا ۱۴ (۹ محصول)",
        "product_ids": [
            "emaux-mfv",
            "emaux-p",
            "emaux-t",
            "emaux-tmg",
            "emaux-cf",
            "emaux-cf-cartridges",
            "emaux-icf",
            "emaux-ide",
            "emaux-perlite",
        ],
    },
    {
        "id": "emaux_pumps_heat",
        "title": "پمپ‌ها، مبدل و ضدعفونی EMAUX",
        "subtitle": "صفحات ۱۶ تا ۲۹ (۱۳ محصول)",
        "product_ids": [
            "emaux-sph",
            "emaux-sc",
            "emaux-sb",
            "emaux-uph",
            "emaux-eph",
            "emaux-he",
            "emaux-nt-uv",
            "emaux-fos-uv",
            "emaux-ssc-nano",
            "emaux-ssc-mini",
            "emaux-ssc-50e",
            "emaux-cl",
            "emaux-endless-pool",
        ],
    },
    {
        "id": "emaux_lights_fittings",
        "title": "چراغ، آبنما، اسکیمر، شیر و نظافت EMAUX",
        "subtitle": "صفحات ۳۱ تا ۳۸ (۸ محصول)",
        "product_ids": [
            "emaux-lights-surface",
            "emaux-lights-recessed",
            "emaux-pb-waterfall",
            "emaux-transformers",
            "emaux-skimmers",
            "emaux-drains-nozzles",
            "emaux-mpv-valves",
            "emaux-cleaning-tools",
        ],
    },
    {
        "id": "mrpool_filters_pumps",
        "title": "فیلترها، سیلیس و پمپ‌های MR.POOL",
        "subtitle": "صفحات ۴۱ تا ۶۲ (۱۸ محصول)",
        "product_ids": [
            "mrpool-filter-x",
            "mrpool-filter-t",
            "mrpool-filter-s",
            "mrpool-crystal-silica",
            "mrpool-filter-jcf",
            "mrpool-pump-rain",
            "mrpool-pump-strong",
            "mrpool-pump-grand",
            "mrpool-pump-ca",
            "mrpool-circulating-mrp",
            "mrpool-submersible-mrp",
            "mrpool-pump-pm",
            "mrpool-pump-cm",
            "mrpool-pump-cam",
            "mrpool-pump-cb",
            "mrpool-pump-cs",
            "mrpool-pump-compact",
            "mrpool-pump-wg",
        ],
    },
    {
        "id": "mrpool_sauna_heat_tools",
        "title": "سونا، گرمایش، کلر و نظافت MR.POOL",
        "subtitle": "صفحات ۶۴ تا ۹۰ (۲۳ محصول)",
        "product_ids": [
            "mrpool-sauna-calorix",
            "mrpool-sauna-heatza",
            "mrpool-sauna-saunox",
            "mrpool-sauna-skovild",
            "mrpool-sauna-loyly",
            "mrpool-sauna-nordic",
            "mrpool-steam-steamix",
            "mrpool-steam-eco",
            "mrpool-steam-firia",
            "mrpool-sauna-accessories-sawo",
            "mrpool-electroheat",
            "mrpool-he",
            "mrpool-cl",
            "mrpool-chlorine-tablets",
            "mrpool-chlorine-powder",
            "mrpool-waterfall-jwd",
            "mrpool-pool-lounger",
            "mrpool-leaf-skimmers",
            "mrpool-vacuum-heads",
            "mrpool-telescopic-poles",
            "mrpool-pool-brushes",
            "mrpool-floater-thermometer",
            "mrpool-eva-hose",
        ],
    },
    {
        "id": "martinn_era",
        "title": "مخازن MARTINN، شیر RUNXIN و اتصالات ERA",
        "subtitle": "صفحات ۹۲ تا ۹۹ (۶ محصول)",
        "product_ids": [
            "martinn-frp-tanks",
            "runxin-control-valves",
            "era-ball-valves-unions",
            "era-elbows-90-45",
            "era-sockets-tees-caps",
            "era-reducers-checkvalves",
        ],
    },
]

BATCH_MAP: dict[str, dict[str, Any]] = {b["id"]: b for b in EXTRACTION_BATCHES}


def _pixmap_to_pil_image(doc: Any, xref: int, smask: int) -> Image.Image | None:
    pix = None
    mask_pix = None
    merged = None
    try:
        pix = fitz.Pixmap(doc, xref)
        # Convert CMYK or non-RGB/Gray colorspaces to RGB first
        if pix.colorspace and pix.colorspace.n not in (1, 3):
            rgb_pix = fitz.Pixmap(fitz.csRGB, pix)
            pix = rgb_pix
        if smask and smask > 0:
            try:
                mask_pix = fitz.Pixmap(doc, smask)
                if pix.n < 4:
                    if pix.colorspace and pix.colorspace.n == 1:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    merged = fitz.Pixmap(pix, mask_pix)
                    pix = merged
            except Exception:
                pass
        if pix.n == 1:
            mode = "L"
        elif pix.n == 3:
            mode = "RGB"
        elif pix.n == 4:
            mode = "RGBA"
        else:
            pix = fitz.Pixmap(fitz.csRGB, pix)
            mode = "RGB"
        img = Image.frombytes(mode, (pix.width, pix.height), pix.samples)
        if mode == "L":
            img = img.convert("RGB")
        return img
    except Exception:
        return None
    finally:
        pix = None
        mask_pix = None
        merged = None


def _is_low_variance_blank(img: Image.Image) -> bool:
    sample = img.convert("RGB").resize((48, 48), Image.Resampling.BILINEAR)
    stat = ImageStat.Stat(sample)
    avg_std = sum(stat.stddev) / 3.0
    return avg_std < 8.5


def _trim_empty_margins(img: Image.Image) -> Image.Image:
    if img.mode == "RGBA":
        alpha = img.getchannel("A")
        bbox = alpha.getbbox()
        if bbox:
            w, h = img.size
            x0, y0, x1, y1 = bbox
            if (x1 - x0) >= 40 and (y1 - y0) >= 40 and ((x1 - x0) < w or (y1 - y0) < h):
                pad = max(6, int(min(x1 - x0, y1 - y0) * 0.03))
                crop_box = (
                    max(0, x0 - pad),
                    max(0, y0 - pad),
                    min(w, x1 + pad),
                    min(h, y1 + pad),
                )
                return img.crop(crop_box)
    return img


def _enhance_and_save_webp(img: Image.Image, dest_dir: Path) -> tuple[str, int, int]:
    cleaned = _trim_empty_margins(img)
    w, h = cleaned.size
    longest = max(w, h)

    # Gentle high-quality upscale for smaller extracted images (capped at 2x to avoid blur)
    if 100 <= longest < 760:
        scale = min(2.0, 900.0 / float(longest))
        new_w = max(1, int(round(w * scale)))
        new_h = max(1, int(round(h * scale)))
        cleaned = cleaned.resize((new_w, new_h), Image.Resampling.LANCZOS)
    elif longest > 1400:
        cleaned.thumbnail((1400, 1400), Image.Resampling.LANCZOS)

    # Mild edge crispness enhancement (preserve alpha if RGBA)
    if cleaned.mode == "RGBA":
        rgb = cleaned.convert("RGB")
        alpha = cleaned.getchannel("A")
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1.0, percent=115, threshold=3))
        rgb = ImageEnhance.Contrast(rgb).enhance(1.04)
        cleaned = rgb.convert("RGBA")
        cleaned.putalpha(alpha)
    else:
        cleaned = cleaned.convert("RGB")
        cleaned = cleaned.filter(ImageFilter.UnsharpMask(radius=1.0, percent=115, threshold=3))
        cleaned = ImageEnhance.Contrast(cleaned).enhance(1.04)

    filename = f"{uuid.uuid4().hex}.webp"
    dest_path = dest_dir / filename
    cleaned.save(dest_path, format="WEBP", quality=88, method=4)
    fw, fh = cleaned.size
    return f"/api/public/product-images/{filename}", fw, fh


def _has_real_transparency(img: Image.Image) -> bool:
    if img.mode != "RGBA":
        return False
    alpha = img.getchannel("A")
    extrema = alpha.getextrema()
    if not extrema:
        return False
    return extrema[0] < 240


def _white_corner_ratio(img: Image.Image) -> float:
    """Measure how many edge/corner pixels are near-white (studio product shot vs scenic banner)."""
    rgb = img.convert("RGB").resize((32, 32), Image.Resampling.BILINEAR)
    px = rgb.load()
    border_pts = []
    for x in range(32):
        border_pts.append(px[x, 0])
        border_pts.append(px[x, 31])
    for y in range(1, 31):
        border_pts.append(px[0, y])
        border_pts.append(px[31, y])
    white_cnt = sum(1 for (r, g, b) in border_pts if r >= 232 and g >= 232 and b >= 232)
    return white_cnt / float(len(border_pts))


def _image_stream_signature(doc: Any, xref: int) -> str | None:
    try:
        raw = doc.extract_image(xref)
        if not raw or not raw.get("image"):
            return None
        w = int(raw.get("width") or 0)
        h = int(raw.get("height") or 0)
        blob = raw["image"]
        hsh = hashlib.md5(blob).hexdigest()
        return f"{w}x{h}:{hsh}"
    except Exception:
        return None


def _build_repeated_asset_counts(doc: Any) -> tuple[dict[int, int], dict[str, int], dict[int, str]]:
    """Count across all pages how often each xref AND identical image stream repeats."""
    xref_pages: dict[int, set[int]] = {}
    sig_pages: dict[str, set[int]] = {}
    xref_to_sig: dict[int, str] = {}

    for page_idx in range(len(doc)):
        try:
            imgs = doc[page_idx].get_images(full=True)
        except Exception:
            continue
        for info in imgs:
            xref = info[0]
            if xref not in xref_pages:
                xref_pages[xref] = set()
            xref_pages[xref].add(page_idx)
            if xref not in xref_to_sig:
                sig = _image_stream_signature(doc, xref)
                if sig:
                    xref_to_sig[xref] = sig
            sig = xref_to_sig.get(xref)
            if sig:
                if sig not in sig_pages:
                    sig_pages[sig] = set()
                sig_pages[sig].add(page_idx)

    xref_counts = {x: len(ps) for x, ps in xref_pages.items()}
    sig_counts = {s: len(ps) for s, ps in sig_pages.items()}
    return xref_counts, sig_counts, xref_to_sig


def _extract_page_candidates(
    doc: Any,
    page_num_1based: int,
    xref_counts: dict[int, int],
    sig_counts: dict[str, int],
    xref_to_sig: dict[int, str],
    seen_hashes: set[str],
    max_candidates: int = 3,
) -> list[tuple[float, Image.Image]]:
    idx = page_num_1based - 1
    if idx < 0 or idx >= len(doc):
        return []
    page = doc[idx]
    page_rect = page.rect
    page_w = max(1.0, float(page_rect.width))
    page_h = max(1.0, float(page_rect.height))
    page_area = max(1.0, page_w * page_h)

    unique_candidates: list[tuple[float, Image.Image]] = []
    relaxed_candidates: list[tuple[float, Image.Image]] = []
    seen_xrefs_on_page: set[int] = set()

    for info in page.get_images(full=True):
        xref = info[0]
        smask = info[1]
        if xref in seen_xrefs_on_page:
            continue
        seen_xrefs_on_page.add(xref)

        sig = xref_to_sig.get(xref)
        repeat_count = max(
            xref_counts.get(xref, 1),
            sig_counts.get(sig, 1) if sig else 1,
        )
        # Hard-drop any logo, decorative banner, or background reused on >= 3 pages
        if repeat_count >= 3:
            continue

        rects = []
        try:
            rects = page.get_image_rects(xref)
        except Exception:
            rects = []

        best_area_ratio = 0.22
        best_width_ratio = 0.45
        best_rect = None
        if rects:
            for r in rects:
                r_w = max(0.0, float(r.width))
                r_h = max(0.0, float(r.height))
                r_area = r_w * r_h
                area_ratio = r_area / page_area
                w_ratio = r_w / page_w
                # Skip full-page or near-full-page backgrounds
                if area_ratio > 0.72:
                    continue
                # Skip full-width decorative header/footer banners (opaque)
                if smask <= 0 and w_ratio >= 0.80:
                    continue
                # Skip top banner/logo strip
                if r.y1 <= page_h * 0.16 and (area_ratio < 0.06 or w_ratio >= 0.60):
                    continue
                # Skip bottom decorative banner/footer strip
                if r.y0 >= page_h * 0.78 and (area_ratio < 0.08 or (smask <= 0 and w_ratio >= 0.55)):
                    continue
                if best_rect is None or r_area > (best_rect.width * best_rect.height):
                    best_rect = r
                    best_area_ratio = area_ratio
                    best_width_ratio = w_ratio
            if best_rect is None:
                continue

        img = _pixmap_to_pil_image(doc, xref, smask)
        if img is None:
            continue

        w, h = img.size
        if w < 95 or h < 95:
            continue
        aspect = w / float(h)
        if aspect > 4.2 or aspect < 0.22:
            continue
        if _is_low_variance_blank(img):
            continue

        has_alpha = _has_real_transparency(img)
        white_border = 1.0 if has_alpha else _white_corner_ratio(img)

        # Reject wide opaque scenic/decorative banners (e.g. pool photo headers/footers)
        if not has_alpha and white_border < 0.35 and (aspect >= 1.85 or best_width_ratio >= 0.65):
            continue
        # Reject repeated opaque non-white photos (even if repeated on just 2 pages)
        if repeat_count >= 2 and not has_alpha and white_border < 0.45:
            continue

        thumb_bytes = img.convert("RGB").resize((24, 24), Image.Resampling.BILINEAR).tobytes()
        digest = hashlib.md5(thumb_bytes).hexdigest()
        if digest in seen_hashes:
            continue
        seen_hashes.add(digest)

        # Score: strongly prioritize transparent cutouts & clean white-studio product shots
        pixel_score = min(1.4, (w * h) / (550.0 * 550.0))
        cutout_bonus = 3.2 if has_alpha else (1.8 * white_border)
        banner_penalty = -2.2 if (not has_alpha and white_border < 0.25 and aspect > 1.55) else 0.0
        # Slight preference for images placed in the upper/middle showcase zone
        zone_bonus = 0.4 if (best_rect is not None and page_h * 0.12 <= best_rect.y0 <= page_h * 0.62) else 0.0
        score = cutout_bonus + pixel_score + min(1.0, best_area_ratio * 2.2) + zone_bonus + banner_penalty

        if repeat_count == 1:
            unique_candidates.append((score, img))
        else:
            relaxed_candidates.append((score - 1.0, img))

    pool = unique_candidates if unique_candidates else relaxed_candidates
    pool.sort(key=lambda pair: pair[0], reverse=True)
    return pool[:max_candidates]


def _render_page_fallback_crop(doc: Any, page_num_1based: int) -> Image.Image | None:
    idx = page_num_1based - 1
    if idx < 0 or idx >= len(doc):
        return None
    page = doc[idx]
    rect = page.rect
    # Crop out top brand banner (~13%) and bottom margin (~6%)
    clip = fitz.Rect(
        rect.x0 + rect.width * 0.03,
        rect.y0 + rect.height * 0.13,
        rect.x1 - rect.width * 0.03,
        rect.y1 - rect.height * 0.06,
    )
    pix = page.get_pixmap(matrix=fitz.Matrix(2.0, 2.0), clip=clip, alpha=False)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    pix = None
    return img


def extract_catalog_images_from_pdf(
    pdf_path: Path,
    dest_products_dir: Path,
    target_product_ids: list[str],
    existing_products_by_id: dict[str, dict[str, Any]],
    *,
    replace_existing: bool = False,
    max_per_product: int = 4,
) -> dict[str, Any]:
    if fitz is None:
        raise RuntimeError("کتابخانه PyMuPDF (fitz) روی سرور نصب نشده است.")
    if not pdf_path.exists() or not pdf_path.is_file():
        raise FileNotFoundError("فایل PDF کاتالوگ روی سرور یافت نشد.")

    dest_products_dir.mkdir(parents=True, exist_ok=True)
    max_limit = max(1, min(6, int(max_per_product or 4)))

    results: list[dict[str, Any]] = []
    updated_map: dict[str, list[str]] = {}
    total_saved = 0

    with fitz.open(str(pdf_path)) as doc:
        xref_counts, sig_counts, xref_to_sig = _build_repeated_asset_counts(doc)
        total_pages = len(doc)

        for pid in target_product_ids:
            prod = existing_products_by_id.get(pid)
            if not prod:
                continue
            current_imgs = [str(u).strip() for u in (prod.get("images") or []) if str(u).strip()]
            if current_imgs and not replace_existing:
                results.append(
                    {
                        "product_id": pid,
                        "title": prod.get("title") or pid,
                        "status": "skipped_existing",
                        "extracted_count": 0,
                        "images": current_imgs,
                    }
                )
                continue

            pages = PRODUCT_PDF_PAGES.get(pid) or []
            if not pages:
                results.append(
                    {
                        "product_id": pid,
                        "title": prod.get("title") or pid,
                        "status": "no_page_mapping",
                        "extracted_count": 0,
                        "images": current_imgs,
                    }
                )
                continue

            seen_hashes: set[str] = set()
            collected_imgs: list[Image.Image] = []
            per_page_cap = 2 if len(pages) == 1 else (2 if len(pages) <= 3 else 1)

            for pno in pages:
                if len(collected_imgs) >= max_limit:
                    break
                page_cands = _extract_page_candidates(
                    doc,
                    pno,
                    xref_counts,
                    sig_counts,
                    xref_to_sig,
                    seen_hashes,
                    max_candidates=per_page_cap,
                )
                for _, pil_img in page_cands:
                    collected_imgs.append(pil_img)
                    if len(collected_imgs) >= max_limit:
                        break

            used_fallback = False
            if not collected_imgs and pages:
                fb = _render_page_fallback_crop(doc, pages[0])
                if fb is not None:
                    collected_imgs.append(fb)
                    used_fallback = True

            saved_urls: list[str] = []
            for pil_img in collected_imgs[:max_limit]:
                url, _, _ = _enhance_and_save_webp(pil_img, dest_products_dir)
                saved_urls.append(url)
                total_saved += 1

            updated_map[pid] = saved_urls
            results.append(
                {
                    "product_id": pid,
                    "title": prod.get("title") or pid,
                    "status": "fallback_page_render" if used_fallback else "extracted",
                    "extracted_count": len(saved_urls),
                    "pages": pages,
                    "images": saved_urls,
                }
            )

    return {
        "pdf_pages": total_pages,
        "total_images_saved": total_saved,
        "updated_products_count": len(updated_map),
        "updated_map": updated_map,
        "items": results,
    }
