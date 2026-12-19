import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Globe,
  RefreshCw,
  ExternalLink,
  Copy,
  Check,
  Phone,
  MessageCircle,
  Eye,
  Plus,
  Trash2,
  Save,
  Flame,
  User,
  SlidersHorizontal,
  Smartphone,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  ImagePlus,
  Layers,
  Table2,
  Calculator,
  Loader2,
  Sparkles,
  Download,
  AlertTriangle,
} from 'lucide-react';
import {
  fetchCatalogSiteSettings,
  updateCatalogSiteSettings,
  uploadCatalogProductImage,
  fetchCatalogPdfBatches,
  runCatalogPdfExtraction,
  resolveCatalogDuplicateImage,
  cleanupCatalogDuplicateGalleries,
  downloadCatalogImagesZip,
  fetchCatalogRadar,
  getPublicCatalogShortUrl,
} from '../api';
import { formatPersianDate, copyToClipboard } from '../utils/format';
import {
  openPhoneDialerNativeOrWeb,
  openWhatsAppChatDirect,
  openExternalUrlNativeOrWeb,
} from '../utils/native';

const EVENT_TYPE_LABEL = {
  open: 'باز کردن ویترین محصولات',
  product: 'مشاهده جزئیات محصول',
  calc: 'استفاده از محاسبه‌گر',
  whatsapp: 'کلیک روی واتساپ',
  download: 'دانلود کاتالوگ',
  call: 'کلیک روی تماس دفتر',
};

const CATEGORY_ICON_OPTIONS = [
  { value: 'pump', label: 'پمپ و تصفیه' },
  { value: 'filter', label: 'فیلتر شنی' },
  { value: 'heating', label: 'مبدل و گرمایش' },
  { value: 'chlorine', label: 'کلرزن و چراغ' },
  { value: 'sauna', label: 'سونا و جکوزی' },
  { value: 'generator', label: 'موتور برق' },
];

const CALC_TAG_OPTIONS = [
  { value: 'pool_pump', label: 'پمپ استخر' },
  { value: 'pool_filter', label: 'فیلتر شنی استخر' },
  { value: 'pool_heater', label: 'مبدل حرارتی استخر' },
  { value: 'pool_chlorine', label: 'کلرزن و ضدعفونی' },
  { value: 'pool_light', label: 'چراغ استخری' },
  { value: 'jacuzzi_pump', label: 'پمپ جت جکوزی' },
  { value: 'jacuzzi_filter', label: 'فیلتر جکوزی' },
  { value: 'jacuzzi_heater', label: 'گرمایش جکوزی' },
  { value: 'sauna_heater', label: 'هیتر سونا خشک' },
  { value: 'steam_generator', label: 'بخارساز سونا بخار' },
];

function formatRelativeFa(isoStr) {
  if (!isoStr) return '';
  try {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
    if (diffSec < 60) return 'لحظاتی پیش';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins.toLocaleString('fa-IR')} دقیقه پیش`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs.toLocaleString('fa-IR')} ساعت پیش`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days.toLocaleString('fa-IR')} روز پیش`;
    return formatPersianDate(isoStr);
  } catch {
    return formatPersianDate(isoStr);
  }
}

export default function CatalogRadarPanel({
  onSelectBusiness,
  onCloseSettings,
}) {
  const [subTab, setSubTab] = useState('radar'); // 'radar' | 'site' | 'preview'
  const [onlyOpened, setOnlyOpened] = useState(true);
  const [radar, setRadar] = useState(null);
  const [loadingRadar, setLoadingRadar] = useState(true);
  const [expandedRadarLeadId, setExpandedRadarLeadId] = useState(null);

  const [siteForm, setSiteForm] = useState({
    brand_name: '',
    tagline: '',
    hero_note: '',
    whatsapp_phone: '',
    call_phone: '',
    categories: [],
    products: [],
  });
  const [showCategoriesBox, setShowCategoriesBox] = useState(false);
  const [showDuplicateBox, setShowDuplicateBox] = useState(true);
  const [resolvingDupKey, setResolvingDupKey] = useState(null);
  const [cleaningGalleryDups, setCleaningGalleryDups] = useState(false);
  const [showPdfExtractor, setShowPdfExtractor] = useState(true);
  const [pdfMeta, setPdfMeta] = useState(null);
  const [selectedPdfId, setSelectedPdfId] = useState('');
  const [replaceExistingImgs, setReplaceExistingImgs] = useState(false);
  const [extractingKey, setExtractingKey] = useState(null);
  const [downloadingZipMode, setDownloadingZipMode] = useState(null);
  const [expandedProductIdx, setExpandedProductIdx] = useState(0);
  const [uploadingIdx, setUploadingIdx] = useState(-1);
  const [loadingSite, setLoadingSite] = useState(false);
  const [savingSite, setSavingSite] = useState(false);
  const [previewKey, setPreviewKey] = useState(1);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const generalUrl = getPublicCatalogShortUrl('');

  const loadPdfMeta = useCallback(async () => {
    try {
      const data = await fetchCatalogPdfBatches();
      setPdfMeta(data);
      if (data?.available_pdfs?.length > 0) {
        setSelectedPdfId((prev) => prev || String(data.available_pdfs[0].id));
      }
    } catch {
      // optional helper panel
    }
  }, []);

  const loadRadar = useCallback(async () => {
    setLoadingRadar(true);
    setError(null);
    try {
      const data = await fetchCatalogRadar({ onlyOpened, limit: 100 });
      setRadar(data);
    } catch (err) {
      setError(err?.response?.data?.detail || 'خطا در دریافت آمار رادار ویترین.');
    } finally {
      setLoadingRadar(false);
    }
  }, [onlyOpened]);

  const loadSite = useCallback(async () => {
    setLoadingSite(true);
    setError(null);
    try {
      const data = await fetchCatalogSiteSettings();
      setSiteForm({
        brand_name: data.brand_name || '',
        tagline: data.tagline || '',
        hero_note: data.hero_note || '',
        whatsapp_phone: data.whatsapp_phone || '',
        call_phone: data.call_phone || '',
        categories: Array.isArray(data.categories) ? data.categories : [],
        products: Array.isArray(data.products) ? data.products : [],
      });
    } catch (err) {
      setError(err?.response?.data?.detail || 'خطا در بارگذاری تنظیمات ویترین محصولات.');
    } finally {
      setLoadingSite(false);
    }
  }, []);

  useEffect(() => {
    loadRadar();
  }, [loadRadar]);

  useEffect(() => {
    loadSite();
  }, [loadSite]);

  useEffect(() => {
    loadPdfMeta();
  }, [loadPdfMeta]);

  const handleRunPdfExtract = async ({ batchId = null, productId = null, forceReplace = null }) => {
    const key = productId || batchId || 'all';
    setExtractingKey(key);
    setError(null);
    setNotice(null);
    try {
      const res = await runCatalogPdfExtraction({
        batchId,
        productId,
        fileId: selectedPdfId ? Number(selectedPdfId) : null,
        replaceExisting: forceReplace !== null ? forceReplace : replaceExistingImgs,
        maxPerProduct: 3,
      });
      await Promise.all([loadSite(), loadPdfMeta()]);
      setPreviewKey((k) => k + 1);
      const savedCnt = Number(res?.total_images_saved || 0);
      const prodCnt = Number(res?.updated_products_count || 0);
      if (savedCnt > 0) {
        setNotice(
          `${savedCnt.toLocaleString('fa-IR')} تصویر با کیفیت بهینه (WebP) برای ${prodCnt.toLocaleString('fa-IR')} محصول استخراج و منتشر شد.`
        );
      } else {
        setNotice('محصولی برای استخراج جدید وجود نداشت (برای بازاستخراج، گزینه «جایگزینی عکس‌های فعلی» را تیک بزنید).');
      }
      setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err?.response?.data?.detail || 'خطا در استخراج تصاویر از PDF کاتالوگ.');
    } finally {
      setExtractingKey(null);
    }
  };

  const handleDownloadImagesZip = async (onlyCover = false, onlySplit = false) => {
    const mode = onlySplit ? 'split' : onlyCover ? 'covers' : 'all';
    setDownloadingZipMode(mode);
    setError(null);
    setNotice(null);
    try {
      const res = await downloadCatalogImagesZip({ fmt: 'png', onlyCover, onlySplit });
      setNotice(`فایل ZIP تصاویر (${res.filename}) آماده و دانلود شد.`);
      setTimeout(() => setNotice(null), 4000);
    } catch (err) {
      let detail = 'خطا در ساخت فایل ZIP تصاویر محصولات.';
      if (err?.response?.data instanceof Blob) {
        try {
          const txt = await err.response.data.text();
          const parsed = JSON.parse(txt);
          if (parsed?.detail) detail = parsed.detail;
        } catch {
          // ignore blob parse error
        }
      } else if (err?.response?.data?.detail) {
        detail = err.response.data.detail;
      }
      setError(detail);
    } finally {
      setDownloadingZipMode(null);
    }
  };

  const handleResolveDuplicateImage = async (imageUrl, keepProductId = '', keepTitle = '') => {
    const key = `${imageUrl}::${keepProductId || 'none'}`;
    setResolvingDupKey(key);
    setError(null);
    setNotice(null);
    try {
      const res = await resolveCatalogDuplicateImage({
        imageUrl,
        keepProductId,
      });
      await Promise.all([loadSite(), loadPdfMeta()]);
      setPreviewKey((k) => k + 1);
      const removedCnt = Number(res?.removed_from || 0);
      if (keepProductId) {
        setNotice(
          `تصویر فقط روی «${keepTitle || keepProductId}» نگه داشته شد و از ${removedCnt.toLocaleString('fa-IR')} محصول تکراری پاک شد.`
        );
      } else {
        setNotice(
          `تصویر تکراری از ${removedCnt.toLocaleString('fa-IR')} محصول پاک شد.`
        );
      }
      setTimeout(() => setNotice(null), 4500);
    } catch (err) {
      setError(err?.response?.data?.detail || 'خطا در اصلاح تصویر تکراری.');
    } finally {
      setResolvingDupKey(null);
    }
  };

  const handleCleanupDuplicateGalleries = async () => {
    setCleaningGalleryDups(true);
    setError(null);
    setNotice(null);
    try {
      const res = await cleanupCatalogDuplicateGalleries();
      await Promise.all([loadSite(), loadPdfMeta()]);
      setPreviewKey((k) => k + 1);
      const removed = Number(res?.removed_refs || 0);
      const prods = Number(res?.updated_products || 0);
      if (removed > 0) {
        setNotice(
          `${removed.toLocaleString('fa-IR')} عکس گالری/نمودار تکراری (غیرکاور) از ${prods.toLocaleString('fa-IR')} محصول پاکسازی شد.`
        );
      } else {
        setNotice('عکس گالری تکراری (غیرکاور) برای پاکسازی وجود نداشت.');
      }
      setTimeout(() => setNotice(null), 4500);
    } catch (err) {
      setError(err?.response?.data?.detail || 'خطا در پاکسازی گالری‌های تکراری.');
    } finally {
      setCleaningGalleryDups(false);
    }
  };

  const duplicateImages = useMemo(() => {
    const catTitleById = new Map(
      (siteForm.categories || []).map((c) => [String(c?.id || ''), String(c?.title || '')])
    );
    const byKey = new Map();
    (siteForm.products || []).forEach((prod, idx) => {
      const pid = String(prod?.id || '').trim();
      if (!pid) return;
      const imgs = Array.isArray(prod?.images) ? prod.images : [];
      const seenInProd = new Set();
      const rawSeries = String(prod?.series_code || '').trim();
      const shortSeries = rawSeries.includes('•')
        ? rawSeries.split('•').slice(1).join('•').trim()
        : rawSeries;
      const rawTitle = String(prod?.title || pid).trim();
      const brand = String(prod?.brand || '').trim();
      const displayTitle =
        brand && !rawTitle.toUpperCase().includes(brand.toUpperCase())
          ? `${brand} — ${rawTitle}`
          : rawTitle;
      const catTitle = catTitleById.get(String(prod?.category_id || '')) || '';

      imgs.forEach((rawUrl, imIdx) => {
        const cleanUrl = String(rawUrl || '').trim();
        if (!cleanUrl) return;
        const fname = cleanUrl.split('?')[0].split('/').pop() || cleanUrl;
        if (seenInProd.has(fname)) return;
        seenInProd.add(fname);
        if (!byKey.has(fname)) {
          byKey.set(fname, {
            key: fname,
            imageUrl: cleanUrl,
            hasCover: false,
            hasGallery: false,
            products: [],
          });
        }
        const bucket = byKey.get(fname);
        if (imIdx === 0) bucket.hasCover = true;
        else bucket.hasGallery = true;
        bucket.products.push({
          id: pid,
          title: rawTitle,
          displayTitle,
          brand,
          shortSeries: shortSeries || pid,
          catTitle,
          imIdx,
          isCover: imIdx === 0,
          idx,
        });
      });
    });
    return Array.from(byKey.values())
      .filter((entry) => entry.products.length > 1)
      .sort((a, b) => Number(b.hasCover) - Number(a.hasCover));
  }, [siteForm.products, siteForm.categories]);

  const duplicateGalleryItemsCount = useMemo(
    () => duplicateImages.filter((e) => e.hasGallery).length,
    [duplicateImages]
  );

  const missingMappedCount = useMemo(() => {
    const mappedSet = new Set(pdfMeta?.mapped_product_ids || []);
    return (siteForm.products || []).filter((p) => {
      const hasImgs = Array.isArray(p?.images) && p.images.some((u) => String(u || '').trim());
      if (hasImgs) return false;
      return mappedSet.size === 0 || mappedSet.has(p?.id);
    }).length;
  }, [siteForm.products, pdfMeta]);

  const funnelStats = useMemo(() => {
    const total = Number(radar?.total_links || 0);
    const opened = Number(radar?.opened_links || 0);
    const waClicks = Number(radar?.total_whatsapp_clicks || 0);
    const callClicks = Number(radar?.total_call_clicks || 0);
    const productViews = Number(radar?.total_product_views || 0);
    const calcUses = Number(radar?.total_calc_uses || 0);
    const openRate = total > 0 ? Math.min(100, Math.round((opened / total) * 100)) : 0;
    const actionRate =
      opened > 0 ? Math.min(100, Math.round(((waClicks + callClicks) / opened) * 100)) : 0;
    return {
      total,
      opened,
      waClicks,
      callClicks,
      productViews,
      calcUses,
      openRate,
      actionRate,
    };
  }, [radar]);

  const handleCopyGeneral = async () => {
    const ok = await copyToClipboard(generalUrl);
    if (ok) {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    }
  };

  // Category Handlers
  const handleAddCategory = () => {
    setSiteForm((prev) => ({
      ...prev,
      categories: [
        ...prev.categories,
        {
          id: `cat-${Date.now().toString(36)}`,
          title: '',
          subtitle: '',
          icon: 'pump',
          sort_order: prev.categories.length + 1,
          active: true,
        },
      ],
    }));
    setShowCategoriesBox(true);
  };

  const handleCategoryField = (idx, field, value) => {
    setSiteForm((prev) => {
      const next = [...prev.categories];
      next[idx] = { ...next[idx], [field]: value };
      return { ...prev, categories: next };
    });
  };

  const handleRemoveCategory = (idx) => {
    setSiteForm((prev) => ({
      ...prev,
      categories: prev.categories.filter((_, i) => i !== idx),
    }));
  };

  // Product Handlers
  const handleProductField = (index, field, value) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      next[index] = { ...next[index], [field]: value };
      return { ...prev, products: next };
    });
  };

  const handleAddProduct = () => {
    setSiteForm((prev) => {
      const nextIdx = prev.products.length;
      const defaultCatId = prev.categories[0]?.id || 'pool-pumps';
      setExpandedProductIdx(nextIdx);
      return {
        ...prev,
        products: [
          ...prev.products,
          {
            id: `item-${Date.now().toString(36)}`,
            category_id: defaultCatId,
            title: '',
            series_code: '',
            brand: 'EMAUX',
            badge: 'موجود در انبار',
            subtitle: '',
            description: '',
            images: [],
            highlights: [],
            quick_specs: [
              { label: 'گارانتی', value: '۲۴ ماه شرکتی' },
            ],
            spec_columns: ['مدل', 'توان / ظرفیت', 'سایز اتصال', 'مشخصه فنی'],
            models: [
              { code: '', cells: ['', '', '', ''] },
            ],
            calc_tags: [],
            wa_text: '',
            active: true,
            sort_order: nextIdx + 1,
          },
        ],
      };
    });
  };

  const handleRemoveProduct = (index) => {
    setSiteForm((prev) => ({
      ...prev,
      products: prev.products.filter((_, i) => i !== index),
    }));
    setExpandedProductIdx(-1);
  };

  const handleUploadImage = async (prodIdx, fileList) => {
    if (!fileList || fileList.length === 0) return;
    setUploadingIdx(prodIdx);
    setError(null);
    try {
      const uploadedUrls = [];
      for (const f of Array.from(fileList)) {
        const res = await uploadCatalogProductImage(f);
        if (res?.url) uploadedUrls.push(res.url);
      }
      if (uploadedUrls.length > 0) {
        setSiteForm((prev) => {
          const next = [...prev.products];
          const curImgs = Array.isArray(next[prodIdx]?.images) ? next[prodIdx].images : [];
          next[prodIdx] = {
            ...next[prodIdx],
            images: [...curImgs, ...uploadedUrls].slice(0, 8),
          };
          return { ...prev, products: next };
        });
      }
    } catch (err) {
      setError(err?.response?.data?.detail || 'خطا در آپلود تصویر محصول.');
    } finally {
      setUploadingIdx(-1);
    }
  };

  const handleRemoveImage = (prodIdx, imgIdx) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      const curImgs = Array.isArray(next[prodIdx]?.images) ? next[prodIdx].images : [];
      next[prodIdx] = {
        ...next[prodIdx],
        images: curImgs.filter((_, i) => i !== imgIdx),
      };
      return { ...prev, products: next };
    });
  };

  const handleMakeCoverImage = (prodIdx, imgIdx) => {
    if (imgIdx <= 0) return;
    setSiteForm((prev) => {
      const next = [...prev.products];
      const curImgs = Array.isArray(next[prodIdx]?.images) ? [...next[prodIdx].images] : [];
      if (imgIdx >= curImgs.length) return prev;
      const [picked] = curImgs.splice(imgIdx, 1);
      curImgs.unshift(picked);
      next[prodIdx] = {
        ...next[prodIdx],
        images: curImgs,
      };
      return { ...prev, products: next };
    });
  };

  const toggleCalcTag = (prodIdx, tagVal) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      const cur = Array.isArray(next[prodIdx]?.calc_tags) ? next[prodIdx].calc_tags : [];
      const updated = cur.includes(tagVal)
        ? cur.filter((t) => t !== tagVal)
        : [...cur, tagVal];
      next[prodIdx] = { ...next[prodIdx], calc_tags: updated };
      return { ...prev, products: next };
    });
  };

  // Spec Columns & Model Rows Editors
  const handleAddSpecColumn = (prodIdx) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      const item = next[prodIdx];
      const cols = [...(item.spec_columns || ['مدل']), `ستون ${(item.spec_columns?.length || 1) + 1}`];
      const models = (item.models || []).map((m) => ({
        ...m,
        cells: [...(m.cells || []), ''],
      }));
      next[prodIdx] = { ...item, spec_columns: cols, models };
      return { ...prev, products: next };
    });
  };

  const handleRenameSpecColumn = (prodIdx, colIdx, val) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      const item = next[prodIdx];
      const cols = [...(item.spec_columns || [])];
      cols[colIdx] = val;
      next[prodIdx] = { ...item, spec_columns: cols };
      return { ...prev, products: next };
    });
  };

  const handleRemoveSpecColumn = (prodIdx, colIdx) => {
    if (colIdx === 0) return; // keep model code column
    setSiteForm((prev) => {
      const next = [...prev.products];
      const item = next[prodIdx];
      const cols = (item.spec_columns || []).filter((_, i) => i !== colIdx);
      const models = (item.models || []).map((m) => ({
        ...m,
        cells: (m.cells || []).filter((_, i) => i !== colIdx),
      }));
      next[prodIdx] = { ...item, spec_columns: cols, models };
      return { ...prev, products: next };
    });
  };

  const handleAddModelRow = (prodIdx) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      const item = next[prodIdx];
      const colLen = Math.max(1, (item.spec_columns || []).length);
      const models = [...(item.models || []), { code: '', cells: Array(colLen).fill('') }];
      next[prodIdx] = { ...item, models };
      return { ...prev, products: next };
    });
  };

  const handleModelCellChange = (prodIdx, rowIdx, colIdx, val) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      const item = next[prodIdx];
      const models = [...(item.models || [])];
      const row = { ...models[rowIdx] };
      const cells = [...(row.cells || [])];
      cells[colIdx] = val;
      row.cells = cells;
      if (colIdx === 0) {
        row.code = val;
      }
      models[rowIdx] = row;
      next[prodIdx] = { ...item, models };
      return { ...prev, products: next };
    });
  };

  const handleRemoveModelRow = (prodIdx, rowIdx) => {
    setSiteForm((prev) => {
      const next = [...prev.products];
      const item = next[prodIdx];
      const models = (item.models || []).filter((_, i) => i !== rowIdx);
      next[prodIdx] = { ...item, models };
      return { ...prev, products: next };
    });
  };

  const handleSaveSite = async (e) => {
    e.preventDefault();
    if (!siteForm.brand_name.trim() || !siteForm.tagline.trim()) {
      setError('نام برند و شعار زیرعنوان الزامی است.');
      return;
    }
    setSavingSite(true);
    setError(null);
    setNotice(null);
    try {
      const cleanedCategories = (siteForm.categories || [])
        .filter((c) => String(c.title || '').trim())
        .map((c, idx) => ({
          id: String(c.id || `cat-${idx + 1}`).slice(0, 48),
          title: String(c.title || '').trim().slice(0, 100),
          subtitle: String(c.subtitle || '').trim().slice(0, 200),
          icon: String(c.icon || 'pump').slice(0, 32),
          sort_order: idx + 1,
          active: c.active !== false,
        }));

      const cleanedProducts = (siteForm.products || [])
        .filter((p) => String(p.title || '').trim())
        .map((p, idx) => {
          const cols = (p.spec_columns || [])
            .map((c) => String(c || '').trim().slice(0, 48))
            .filter(Boolean);
          const cleanModels = (p.models || [])
            .map((m) => {
              const cells = (m.cells || []).map((x) => String(x || '').trim().slice(0, 80));
              const mCode = String(m.code || cells[0] || '').trim().slice(0, 64);
              if (!mCode) return null;
              if (cells.length === 0) cells.push(mCode);
              else cells[0] = mCode;
              return { code: mCode, cells };
            })
            .filter(Boolean);

          const cleanQuickSpecs = (p.quick_specs || [])
            .filter((qs) => String(qs.label || '').trim() && String(qs.value || '').trim())
            .map((qs) => ({
              label: String(qs.label).trim().slice(0, 48),
              value: String(qs.value).trim().slice(0, 64),
            }));

          return {
            id: String(p.id || `prod-${idx + 1}`).slice(0, 48),
            category_id: String(p.category_id || '').trim().slice(0, 48),
            title: String(p.title || '').trim().slice(0, 140),
            series_code: String(p.series_code || '').trim().slice(0, 80),
            brand: String(p.brand || 'EMAX').trim().slice(0, 60),
            badge: String(p.badge || '').trim().slice(0, 60),
            subtitle: String(p.subtitle || '').trim().slice(0, 320),
            description: String(p.description || '').trim().slice(0, 2500),
            images: (p.images || []).filter(Boolean).slice(0, 8),
            highlights: (p.highlights || [])
              .map((h) => String(h || '').trim().slice(0, 240))
              .filter(Boolean)
              .slice(0, 16),
            quick_specs: cleanQuickSpecs.slice(0, 6),
            spec_columns: cols.slice(0, 12),
            models: cleanModels.slice(0, 60),
            calc_tags: (p.calc_tags || []).filter(Boolean).slice(0, 12),
            wa_text: String(p.wa_text || '').trim().slice(0, 320),
            active: p.active !== false,
            sort_order: idx + 1,
          };
        });

      const saved = await updateCatalogSiteSettings({
        brand_name: siteForm.brand_name.trim(),
        tagline: siteForm.tagline.trim(),
        hero_note: siteForm.hero_note.trim() || null,
        whatsapp_phone: siteForm.whatsapp_phone.trim() || null,
        call_phone: siteForm.call_phone.trim() || null,
        default_file_id: null,
        categories: cleanedCategories,
        products: cleanedProducts,
      });
      setSiteForm({
        brand_name: saved.brand_name || '',
        tagline: saved.tagline || '',
        hero_note: saved.hero_note || '',
        whatsapp_phone: saved.whatsapp_phone || '',
        call_phone: saved.call_phone || '',
        categories: Array.isArray(saved.categories) ? saved.categories : [],
        products: Array.isArray(saved.products) ? saved.products : [],
      });
      setPreviewKey((k) => k + 1);
      setNotice('ویترین محصولات و دسته‌بندی‌ها با موفقیت ذخیره و منتشر شد.');
      setTimeout(() => setNotice(null), 3500);
    } catch (err) {
      setError(err?.response?.data?.detail || 'خطا در ذخیره تنظیمات ویترین محصولات.');
    } finally {
      setSavingSite(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Clean Top Studio Header */}
      <div className="soft-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-zinc-800/80 border border-zinc-700/60 flex items-center justify-center text-zinc-200 shrink-0">
              <Globe className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-100 truncate">
                ویترین محصولات، محاسبه‌گر و رادار لیدها
              </h3>
              <div className="text-[11px] text-zinc-400 font-mono truncate" dir="ltr">
                {generalUrl}
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyGeneral}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/70 bg-zinc-950/70 hover:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition"
          >
            {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-zinc-400" />}
            {copiedUrl ? 'کپی شد' : 'کپی آدرس'}
          </button>
          <button
            type="button"
            onClick={() => openExternalUrlNativeOrWeb(generalUrl)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            مشاهده صفحه
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Segmented Control */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-950/75 border border-zinc-800/80">
          <button
            type="button"
            onClick={() => setSubTab('radar')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'radar'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            رادار لیدها
            {funnelStats.opened > 0 && (
              <span className="px-1.5 py-0.2 rounded-md bg-zinc-950 text-[10px] text-amber-300">
                {funnelStats.opened.toLocaleString('fa-IR')}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('site')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'site'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            مدیریت محصولات و دسته‌ها
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('preview');
              setPreviewKey((k) => k + 1);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'preview'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            پیش‌نمایش موبایل
          </button>
        </div>

        {subTab === 'radar' && (
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyOpened}
                onChange={(e) => setOnlyOpened(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 text-blue-500"
              />
              فقط بازدیدکرده‌ها
            </label>
            <button
              type="button"
              onClick={loadRadar}
              disabled={loadingRadar}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/70 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] text-zinc-300 transition"
            >
              <RefreshCw className={`w-3 h-3 ${loadingRadar ? 'animate-spin' : ''}`} />
              بروزرسانی
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: RADAR */}
      {subTab === 'radar' && (
        <div className="space-y-3.5">
          {/* Clean Funnel Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="soft-surface rounded-2xl p-3 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>لینک‌های ارسالی</span>
                <Globe className="w-3.5 h-3.5 text-zinc-500" />
              </div>
              <div className="text-lg font-bold text-zinc-100">
                {funnelStats.total.toLocaleString('fa-IR')}
              </div>
              <div className="text-[10px] text-zinc-500">
                بازدید امروز: {(radar?.today_opens || 0).toLocaleString('fa-IR')}
              </div>
            </div>

            <div className="soft-surface rounded-2xl p-3 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>بازدیدکرده‌ها</span>
                <Eye className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-bold text-zinc-100">
                  {funnelStats.opened.toLocaleString('fa-IR')}
                </span>
                <span className="text-[10px] text-amber-300 font-medium">
                  ({funnelStats.openRate.toLocaleString('fa-IR')}٪)
                </span>
              </div>
              <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-amber-400 rounded-full transition-all"
                  style={{ width: `${funnelStats.openRate}%` }}
                />
              </div>
            </div>

            <div className="soft-surface rounded-2xl p-3 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>ورود به واتساپ / تماس</span>
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-lg font-bold text-emerald-300">
                  {(funnelStats.waClicks + funnelStats.callClicks).toLocaleString('fa-IR')}
                </span>
                <span className="text-[10px] text-emerald-300/80 font-medium">
                  ({funnelStats.actionRate.toLocaleString('fa-IR')}٪)
                </span>
              </div>
              <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 rounded-full transition-all"
                  style={{ width: `${funnelStats.actionRate}%` }}
                />
              </div>
            </div>

            <div className="soft-surface rounded-2xl p-3 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>بررسی محصول / محاسبه‌گر</span>
                <Calculator className="w-3.5 h-3.5 text-blue-400" />
              </div>
              <div className="text-lg font-bold text-blue-300">
                {(funnelStats.productViews + funnelStats.calcUses).toLocaleString('fa-IR')}
              </div>
              <div className="text-[10px] text-zinc-500">
                محصول: {funnelStats.productViews.toLocaleString('fa-IR')} • محاسبه: {funnelStats.calcUses.toLocaleString('fa-IR')}
              </div>
            </div>
          </div>

          {/* Hot Leads List */}
          {loadingRadar && !radar ? (
            <div className="text-center py-10 text-xs text-zinc-500">در حال بارگذاری رادار...</div>
          ) : !radar?.hot_leads?.length ? (
            <div className="soft-surface rounded-2xl p-8 text-center space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-zinc-800/80 border border-zinc-700/60 mx-auto flex items-center justify-center text-zinc-400">
                <Flame className="w-5 h-5" />
              </div>
              <div className="text-xs font-semibold text-zinc-200">
                {onlyOpened
                  ? 'هنوز هیچ مشتری روی لینک اختصاصی کلیک نکرده است'
                  : 'هنوز لینک اختصاصی برای مشتریان ساخته نشده است'}
              </div>
              <p className="text-[11px] text-zinc-500 max-w-sm mx-auto leading-relaxed">
                از لیست «امروز من» یا «استخر واتساپ» مشتریان را انتخاب کرده و صف پیامک را باز کنید؛ به محض مشاهده محصولات یا استفاده از محاسبه‌گر، اینجا ظاهر می‌شود.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {radar.hot_leads.map((lead) => {
                const isHot =
                  lead.whatsapp_click_count > 0 ||
                  lead.call_click_count > 0 ||
                  lead.calc_count > 0;
                return (
                  <div
                    key={lead.link_id}
                    className="soft-surface soft-card-hover rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            isHot
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'soft-pill-muted text-amber-300'
                          }`}
                        >
                          {isHot ? 'داغ' : 'بازدید'}
                        </span>
                        <span className="text-xs font-bold text-zinc-100 truncate">
                          {lead.business_name || `مشتری #${lead.business_id}`}
                        </span>
                        {lead.phone_normalized && (
                          <span className="text-[11px] font-mono text-zinc-400" dir="ltr">
                            {lead.phone_normalized}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-zinc-400">
                        <span>بازدید: {lead.open_count.toLocaleString('fa-IR')}</span>
                        {lead.product_view_count > 0 && (
                          <span className="text-sky-300">
                            • محصول: {lead.product_view_count.toLocaleString('fa-IR')}
                          </span>
                        )}
                        {lead.calc_count > 0 && (
                          <span className="text-amber-300 font-medium">
                            • محاسبه‌گر: {lead.calc_count.toLocaleString('fa-IR')}
                          </span>
                        )}
                        {lead.whatsapp_click_count > 0 && (
                          <span className="text-emerald-300 font-medium">
                            • واتساپ: {lead.whatsapp_click_count.toLocaleString('fa-IR')}
                          </span>
                        )}
                        {lead.call_click_count > 0 && (
                          <span className="text-violet-300">
                            • تماس: {lead.call_click_count.toLocaleString('fa-IR')}
                          </span>
                        )}
                        {lead.last_opened_at && (
                          <span className="text-zinc-500">
                            • {formatRelativeFa(lead.last_opened_at)}
                          </span>
                        )}
                      </div>

                      {Array.isArray(lead.viewed_products) && lead.viewed_products.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          <span className="text-[10px] text-sky-400/90 font-semibold shrink-0">
                            محصولات دیده‌شده:
                          </span>
                          {lead.viewed_products.map((vp, vpIdx) => (
                            <span
                              key={`${lead.link_id}-vp-${vpIdx}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-200 max-w-full"
                              title={vp.last_viewed_at ? formatPersianDate(vp.last_viewed_at) : vp.title}
                            >
                              <Eye className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                              <span className="truncate max-w-[220px]">{vp.title}</span>
                              {vp.view_count > 1 && (
                                <span className="text-[9px] text-sky-300/80 font-mono">
                                  ×{vp.view_count.toLocaleString('fa-IR')}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}

                      {(lead.last_event_detail || lead.last_event_type) && (
                        <div className="flex items-center gap-2 flex-wrap text-[11px] text-zinc-300">
                          <span className="truncate">
                            آخرین فعالیت:{' '}
                            <span className="font-medium text-zinc-100">
                              {lead.last_event_detail || EVENT_TYPE_LABEL[lead.last_event_type]}
                            </span>
                          </span>
                          {Array.isArray(lead.recent_events) && lead.recent_events.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRadarLeadId((cur) => (cur === lead.link_id ? null : lead.link_id))
                              }
                              className="inline-flex items-center gap-0.5 text-[10px] text-blue-400 hover:text-blue-300 transition shrink-0"
                            >
                              {expandedRadarLeadId === lead.link_id ? (
                                <>
                                  <ChevronUp className="w-3 h-3" />
                                  بستن جزئیات
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3 h-3" />
                                  تاریخچه ({lead.recent_events.length.toLocaleString('fa-IR')})
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}

                      {expandedRadarLeadId === lead.link_id &&
                        Array.isArray(lead.recent_events) &&
                        lead.recent_events.length > 0 && (
                          <div className="mt-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5 space-y-1.5">
                            {lead.recent_events.map((ev) => (
                              <div
                                key={ev.id}
                                className="flex items-center justify-between gap-2 text-[10px] border-b border-zinc-800/50 last:border-b-0 pb-1 last:pb-0"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 shrink-0">
                                    {EVENT_TYPE_LABEL[ev.event_type] || ev.event_type}
                                  </span>
                                  <span className="text-zinc-200 truncate">
                                    {ev.detail || EVENT_TYPE_LABEL[ev.event_type] || ''}
                                  </span>
                                </div>
                                <span className="text-zinc-500 shrink-0 whitespace-nowrap">
                                  {formatRelativeFa(ev.created_at)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {lead.phone_normalized && (
                        <button
                          type="button"
                          onClick={() => openPhoneDialerNativeOrWeb(lead.phone_normalized)}
                          className="inline-flex items-center gap-1 rounded-xl border border-zinc-700/70 bg-zinc-950/70 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition"
                        >
                          <Phone className="w-3.5 h-3.5 text-zinc-400" />
                          تماس
                        </button>
                      )}
                      {lead.phone_normalized && (
                        <button
                          type="button"
                          onClick={() =>
                            openWhatsAppChatDirect(lead.phone_normalized, {
                              business: {
                                id: lead.business_id,
                                name: lead.business_name,
                                phone_normalized: lead.phone_normalized,
                              },
                            })
                          }
                          title="باز کردن چت واتساپ"
                          className="inline-flex items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 p-1.5 text-emerald-300 transition"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {onSelectBusiness && (
                        <button
                          type="button"
                          onClick={() => {
                            if (onCloseSettings) onCloseSettings();
                            onSelectBusiness(lead.business_id, lead.stage);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-blue-600/90 hover:bg-blue-500 px-2.5 py-1.5 text-[11px] font-semibold text-white transition"
                        >
                          <User className="w-3.5 h-3.5" />
                          پرونده
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SHOWROOM, CATEGORIES & PRODUCTS EDITOR */}
      {subTab === 'site' && (
        <form onSubmit={handleSaveSite} className="space-y-4">
          {loadingSite ? (
            <div className="text-center py-10 text-xs text-zinc-500">در حال بارگذاری تنظیمات...</div>
          ) : (
            <>
              <div className="soft-surface rounded-2xl p-4 space-y-3.5">
                <div className="text-xs font-bold text-zinc-100">اطلاعات برند و راه‌های ارتباطی</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">نام برند / شرکت</label>
                    <input
                      type="text"
                      value={siteForm.brand_name}
                      onChange={(e) => setSiteForm((p) => ({ ...p, brand_name: e.target.value }))}
                      className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/75 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">شعار و معرفی کوتاه</label>
                    <input
                      type="text"
                      value={siteForm.tagline}
                      onChange={(e) => setSiteForm((p) => ({ ...p, tagline: e.target.value }))}
                      className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/75 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    نوار اطلاعات هدر (نام فروشنده، تلفن دفتر، مزایا)
                  </label>
                  <textarea
                    rows={2}
                    value={siteForm.hero_note}
                    onChange={(e) => setSiteForm((p) => ({ ...p, hero_note: e.target.value }))}
                    className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/75 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      شماره واتساپ مقصد (مشتری به این خط پیام می‌دهد)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="09120000000"
                      value={siteForm.whatsapp_phone}
                      onChange={(e) => setSiteForm((p) => ({ ...p, whatsapp_phone: e.target.value }))}
                      className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/75 px-3 py-2 text-xs font-mono text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      شماره تماس و پیامک اولویت اول
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="09120000000"
                      value={siteForm.call_phone}
                      onChange={(e) => setSiteForm((p) => ({ ...p, call_phone: e.target.value }))}
                      className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/75 px-3 py-2 text-xs font-mono text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Categories Manager */}
              <div className="soft-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCategoriesBox((v) => !v)}
                    className="flex items-center gap-2 text-right"
                  >
                    <Layers className="w-4 h-4 text-blue-400" />
                    <div>
                      <div className="text-xs font-bold text-zinc-100">
                        دسته‌بندی‌های ویترین ({siteForm.categories.length.toLocaleString('fa-IR')})
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        تب‌های فیلتر بالای لیست محصولات (پمپ، فیلتر، مبدل، سونا، موتور برق...)
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleAddCategory}
                      className="inline-flex items-center gap-1 rounded-xl border border-zinc-700/80 bg-zinc-950/75 hover:bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-400" />
                      دسته جدید
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCategoriesBox((v) => !v)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800"
                    >
                      {showCategoriesBox ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {showCategoriesBox && (
                  <div className="space-y-2 pt-2 border-t border-zinc-800/80">
                    {siteForm.categories.map((cat, cIdx) => (
                      <div
                        key={cat.id || cIdx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-2.5"
                      >
                        <input
                          type="text"
                          placeholder="نام دسته‌بندی"
                          value={cat.title}
                          onChange={(e) => handleCategoryField(cIdx, 'title', e.target.value)}
                          className="sm:col-span-5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                        />
                        <select
                          value={cat.icon || 'pump'}
                          onChange={(e) => handleCategoryField(cIdx, 'icon', e.target.value)}
                          className="sm:col-span-3 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                        >
                          {CATEGORY_ICON_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <label className="sm:col-span-2 inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cat.active !== false}
                            onChange={(e) => handleCategoryField(cIdx, 'active', e.target.checked)}
                            className="rounded border-zinc-700 bg-zinc-900 text-blue-500"
                          />
                          فعال
                        </label>
                        <div className="sm:col-span-2 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveCategory(cIdx)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 1-Click Duplicate Image Resolver Card */}
              {duplicateImages.length > 0 && (
                <div className="soft-surface rounded-2xl p-4 space-y-3 border border-amber-500/30">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDuplicateBox((v) => !v)}
                      className="flex items-center gap-2 text-right min-w-0"
                    >
                      <span className="w-7 h-7 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-amber-200 truncate">
                          رفع ۱-کلیکی عکس‌های تکراری ({duplicateImages.length.toLocaleString('fa-IR')} عکس مشترک)
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          برای هر عکس مشخص کنید دقیقاً متعلق به کدام محصول است تا از بقیه زیرمجموعه‌های تکراری حذف شود.
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDuplicateBox((v) => !v)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 shrink-0"
                    >
                      {showDuplicateBox ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>

                  {showDuplicateBox && (
                    <div className="space-y-3 pt-2.5 border-t border-zinc-800/80">
                      {duplicateGalleryItemsCount > 0 && (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="text-[11px] text-amber-100/90 leading-relaxed">
                            <span className="font-bold">
                              {duplicateGalleryItemsCount.toLocaleString('fa-IR')} مورد از عکس‌های تکراری، عکس گالری/نمودار (غیرکاور) هستند.
                            </span>{' '}
                            با یک کلیک همه گالری‌های مشترک (عکس ۲ و ۳) را پاک کنید تا فقط کاورهای اصلی بمانند.
                          </div>
                          <button
                            type="button"
                            disabled={cleaningGalleryDups || Boolean(resolvingDupKey)}
                            onClick={handleCleanupDuplicateGalleries}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-3 py-1.5 text-[11px] font-semibold text-white transition shrink-0"
                          >
                            {cleaningGalleryDups ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            پاکسازی یکجا گالری‌های تکراری (غیرکاور)
                          </button>
                        </div>
                      )}

                      <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-0.5">
                        {duplicateImages.map((entry) => (
                          <div
                            key={entry.key}
                            className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 flex flex-col lg:flex-row gap-3 items-start"
                          >
                            <div className="w-full lg:w-48 shrink-0 space-y-1.5">
                              <a
                                href={entry.imageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="کلیک برای مشاهده تصویر در اندازه کامل"
                                className="block w-full aspect-video rounded-lg overflow-hidden border border-zinc-700/90 bg-[#0e1b2a] hover:border-blue-400/70 transition"
                              >
                                <img
                                  src={entry.imageUrl}
                                  alt=""
                                  className="w-full h-full object-contain"
                                />
                              </a>
                              <div className="flex items-center justify-between gap-1 text-[10px]">
                                <span
                                  className={`px-1.5 py-0.5 rounded-md font-semibold border ${
                                    entry.hasCover
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                      : 'bg-zinc-800/90 text-zinc-300 border-zinc-700'
                                  }`}
                                >
                                  {entry.hasCover ? 'کاور اصلی' : 'عکس گالری / نمودار'}
                                </span>
                                <a
                                  href={entry.imageUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-0.5"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  بزرگ‌نمایی
                                </a>
                              </div>
                            </div>

                            <div className="flex-1 min-w-0 space-y-2 w-full">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-[11px] font-semibold text-zinc-200">
                                  این عکس روی {entry.products.length.toLocaleString('fa-IR')} محصول تکرار شده — فقط برای کدام محصول بماند؟
                                </span>
                                <button
                                  type="button"
                                  disabled={Boolean(resolvingDupKey) || cleaningGalleryDups}
                                  onClick={() => handleResolveDuplicateImage(entry.imageUrl, '', '')}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-40 px-2.5 py-1 text-[10.5px] font-medium text-rose-300 transition shrink-0"
                                >
                                  {resolvingDupKey === `${entry.imageUrl}::none` ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3 h-3" />
                                  )}
                                  حذف از همه
                                </button>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                                {entry.products.map((p) => {
                                  const btnKey = `${entry.imageUrl}::${p.id}`;
                                  const isBusy = resolvingDupKey === btnKey;
                                  return (
                                    <button
                                      key={p.id}
                                      type="button"
                                      disabled={Boolean(resolvingDupKey) || cleaningGalleryDups}
                                      onClick={() => handleResolveDuplicateImage(entry.imageUrl, p.id, p.title)}
                                      className="w-full rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 hover:border-emerald-400/60 disabled:opacity-40 px-2.5 py-2 text-right transition flex flex-col gap-1"
                                    >
                                      <div className="flex items-center justify-between gap-1.5 w-full">
                                        <span className="inline-flex items-center gap-1 min-w-0">
                                          {isBusy ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-300 shrink-0" />
                                          ) : (
                                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                          )}
                                          <span
                                            dir="ltr"
                                            className="px-1.5 py-0.5 rounded-md bg-zinc-900/90 border border-emerald-500/30 text-[10.5px] font-bold text-emerald-200 tracking-wide"
                                          >
                                            {p.shortSeries}
                                          </span>
                                        </span>
                                        <span className="text-[10px] text-zinc-400 shrink-0">
                                          {p.isCover
                                            ? 'کاور'
                                            : `گالری #${(p.imIdx + 1).toLocaleString('fa-IR')}`}
                                        </span>
                                      </div>
                                      <div className="text-[11.5px] font-medium text-zinc-100 leading-5 whitespace-normal break-words">
                                        {p.displayTitle}
                                      </div>
                                      {p.catTitle && (
                                        <div className="text-[10px] text-zinc-400">
                                          دسته: {p.catTitle}
                                        </div>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Batch PDF Image Extractor Studio */}
              {pdfMeta && (
                <div className="soft-surface rounded-2xl p-4 space-y-3 border border-blue-500/20">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPdfExtractor((v) => !v)}
                      className="flex items-center gap-2 text-right min-w-0"
                    >
                      <span className="w-7 h-7 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-300 flex items-center justify-center shrink-0">
                        <Sparkles className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-zinc-100 truncate">
                          استخراج خودکار و بخش‌بخش عکس از کاتالوگ PDF
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          عکس خام محصولات را بدون لوگوهای تکراری، تیکه‌تیکه استخراج و با کیفیت WebP ذخیره می‌کند.
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPdfExtractor((v) => !v)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 shrink-0"
                    >
                      {showPdfExtractor ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>

                  {showPdfExtractor && (
                    <div className="space-y-3 pt-2.5 border-t border-zinc-800/80">
                      {!pdfMeta.pymupdf_available ? (
                        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                          موتور PyMuPDF روی سرور فعال نیست. لطفاً کانتینر بک‌اند را ریبیلد کنید.
                        </div>
                      ) : !pdfMeta.available_pdfs?.length ? (
                        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 text-[11px] text-zinc-400">
                          فایل PDF کاتالوگ در «کتابخانه فایل‌ها» پیدا نشد. ابتدا PDF را در بخش کتابخانه فایل‌ها آپلود کنید.
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="flex-1 min-w-0">
                              <select
                                value={selectedPdfId}
                                onChange={(e) => setSelectedPdfId(e.target.value)}
                                className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/80 px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                              >
                                {pdfMeta.available_pdfs.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.title || f.filename}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer select-none shrink-0">
                              <input
                                type="checkbox"
                                checked={replaceExistingImgs}
                                onChange={(e) => setReplaceExistingImgs(e.target.checked)}
                                className="rounded border-zinc-700 bg-zinc-900 text-blue-500"
                              />
                              جایگزینی عکس‌های فعلی
                            </label>
                          </div>

                          <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="text-[11px] text-blue-100/90">
                              <span className="font-bold">استخراج سریع فقط برای محصولات بدون عکس:</span>{' '}
                              بدون دست‌زدن به عکس‌های استودیویی فعلی، فقط عکس خام محصولات خالی را از صفحه دقیق خودشان در PDF استخراج می‌کند.
                            </div>
                            <button
                              type="button"
                              disabled={Boolean(extractingKey) || missingMappedCount === 0}
                              onClick={() =>
                                handleRunPdfExtract({ batchId: 'missing_only', forceReplace: false })
                              }
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3 py-1.5 text-[11px] font-semibold text-white transition shrink-0"
                            >
                              {extractingKey === 'missing_only' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5" />
                              )}
                              {extractingKey === 'missing_only'
                                ? 'در حال استخراج...'
                                : missingMappedCount > 0
                                ? `استخراج محصولات بدون عکس (${missingMappedCount.toLocaleString('fa-IR')})`
                                : 'همه محصولات عکس دارند'}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {(pdfMeta.batches || []).map((batch) => {
                              const isRunning = extractingKey === batch.id;
                              const isDone = batch.total_products > 0 && batch.remaining === 0;
                              return (
                                <div
                                  key={batch.id}
                                  className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-2.5 flex items-center justify-between gap-2.5"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-semibold text-zinc-100 truncate">
                                        {batch.title}
                                      </span>
                                      <span
                                        className={`text-[10px] px-1.5 py-0.5 rounded-md shrink-0 ${
                                          isDone
                                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                            : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                                        }`}
                                      >
                                        {batch.with_images.toLocaleString('fa-IR')}/{batch.total_products.toLocaleString('fa-IR')}
                                      </span>
                                    </div>
                                    <div className="text-[10.5px] text-zinc-500 truncate">
                                      {batch.subtitle}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={Boolean(extractingKey)}
                                    onClick={() => handleRunPdfExtract({ batchId: batch.id })}
                                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition shrink-0 disabled:opacity-40 ${
                                      isDone && !replaceExistingImgs
                                        ? 'border border-zinc-700/80 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                                    }`}
                                  >
                                    {isRunning ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Sparkles className="w-3 h-3" />
                                    )}
                                    {isRunning
                                      ? 'در حال استخراج...'
                                      : isDone && !replaceExistingImgs
                                      ? 'انجام شده'
                                      : 'استخراج'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                            <span className="text-[11px] text-zinc-400">
                              خروجی مرتب عکس‌ها (پوشه‌بندی برند + فایل CSV راهنما) برای ادیت تکی:
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                disabled={Boolean(downloadingZipMode)}
                                onClick={() => handleDownloadImagesZip(true, true)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 px-3 py-1.5 text-[11px] font-semibold text-amber-200 transition"
                              >
                                {downloadingZipMode === 'split' ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                دانلود ZIP تفکیک‌شده‌ها (PNG)
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(downloadingZipMode)}
                                onClick={() => handleDownloadImagesZip(true, false)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 px-3 py-1.5 text-[11px] font-medium text-zinc-200 transition"
                              >
                                {downloadingZipMode === 'covers' ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5 text-amber-400" />
                                )}
                                دانلود ZIP کاورها (PNG)
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(downloadingZipMode)}
                                onClick={() => handleDownloadImagesZip(false, false)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition"
                              >
                                {downloadingZipMode === 'all' ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                دانلود ZIP همه عکس‌ها (PNG)
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Rich Product Cards & Technical Model Tables */}
              <div className="soft-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-zinc-100">
                      محصولات، گالری تصاویر و جداول مدل ({siteForm.products.length.toLocaleString('fa-IR')})
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      برای هر محصول می‌توانید عکس آپلود کنید، مزایای فنی بنویسید و جدول مدل‌ها بسازید.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddProduct}
                    className="inline-flex items-center gap-1 rounded-xl border border-zinc-700/80 bg-zinc-950/75 hover:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 text-emerald-400" />
                    افزودن محصول
                  </button>
                </div>

                <div className="space-y-2.5">
                  {siteForm.products.map((item, idx) => {
                    const isOpen = expandedProductIdx === idx;
                    const catObj = siteForm.categories.find((c) => c.id === item.category_id);
                    const modelCount = Array.isArray(item.models) ? item.models.length : 0;
                    const imgCount = Array.isArray(item.images) ? item.images.length : 0;

                    return (
                      <div
                        key={item.id || idx}
                        className="rounded-xl border border-zinc-800/90 bg-zinc-950/60 overflow-hidden"
                      >
                        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setExpandedProductIdx(isOpen ? -1 : idx)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-right"
                          >
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                            )}
                            <span className="text-xs font-semibold text-zinc-100 truncate">
                              {item.title || `محصول جدید #${idx + 1}`}
                            </span>
                            {catObj && (
                              <span className="text-[10px] px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/25 text-blue-300 shrink-0">
                                {catObj.title}
                              </span>
                            )}
                            {modelCount > 0 && (
                              <span className="soft-pill-muted text-[10px] px-2 py-0.5 rounded-full shrink-0">
                                {modelCount.toLocaleString('fa-IR')} مدل
                              </span>
                            )}
                            {imgCount > 0 && (
                              <span className="text-[10px] text-emerald-400 shrink-0">
                                ({imgCount.toLocaleString('fa-IR')} عکس)
                              </span>
                            )}
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <label className="inline-flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer px-1.5">
                              <input
                                type="checkbox"
                                checked={item.active !== false}
                                onChange={(e) => handleProductField(idx, 'active', e.target.checked)}
                                className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                              />
                              نمایش
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveProduct(idx)}
                              title="حذف محصول"
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {isOpen && (
                          <div className="px-3 pb-3.5 pt-2 border-t border-zinc-800/70 space-y-3">
                            {/* Row 1: Category, Brand, Series Code */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div>
                                <label className="block text-[10.5px] text-zinc-400 mb-1">دسته‌بندی</label>
                                <select
                                  value={item.category_id || ''}
                                  onChange={(e) => handleProductField(idx, 'category_id', e.target.value)}
                                  className="w-full rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                                >
                                  <option value="">بدون دسته‌بندی</option>
                                  {siteForm.categories.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.title}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10.5px] text-zinc-400 mb-1">برند</label>
                                <input
                                  type="text"
                                  placeholder="مثلاً EMAX یا MAX POWER"
                                  value={item.brand || ''}
                                  onChange={(e) => handleProductField(idx, 'brand', e.target.value)}
                                  className="w-full rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10.5px] text-zinc-400 mb-1">کد سری (انگلیسی)</label>
                                <input
                                  type="text"
                                  dir="ltr"
                                  placeholder="EMAX • EPH Series"
                                  value={item.series_code || ''}
                                  onChange={(e) => handleProductField(idx, 'series_code', e.target.value)}
                                  className="w-full rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-mono text-zinc-100 focus:border-blue-500 focus:outline-none"
                                />
                              </div>
                            </div>

                            {/* Row 2: Title & Badge */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="text"
                                placeholder="عنوان محصول (مثلاً پمپ تصفیه استخری ایماکس سری EPH)"
                                value={item.title}
                                onChange={(e) => handleProductField(idx, 'title', e.target.value)}
                                className="sm:col-span-2 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                              />
                              <input
                                type="text"
                                placeholder="برچسب (مثلاً پرفروش همکار)"
                                value={item.badge || ''}
                                onChange={(e) => handleProductField(idx, 'badge', e.target.value)}
                                className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                              />
                            </div>

                            {/* Row 3: Subtitle & Detailed Description */}
                            <textarea
                              rows={2}
                              placeholder="خلاصه معرفی روی کارت ویترین"
                              value={item.subtitle || ''}
                              onChange={(e) => handleProductField(idx, 'subtitle', e.target.value)}
                              className="w-full rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none resize-none"
                            />
                            <textarea
                              rows={2}
                              placeholder="توضیحات فنی کامل (داخل صفحه جزئیات محصول نمایش داده می‌شود)"
                              value={item.description || ''}
                              onChange={(e) => handleProductField(idx, 'description', e.target.value)}
                              className="w-full rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none resize-none"
                            />

                            {/* Row 4: Product Images Uploader */}
                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-[11px] font-semibold text-zinc-300">
                                  تصاویر محصول ({imgCount}/۸)
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {pdfMeta?.pymupdf_available &&
                                    pdfMeta?.available_pdfs?.length > 0 &&
                                    pdfMeta?.mapped_product_ids?.includes(item.id) && (
                                      <button
                                        type="button"
                                        disabled={Boolean(extractingKey)}
                                        onClick={() =>
                                          handleRunPdfExtract({
                                            productId: item.id,
                                            forceReplace: true,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 px-2 py-1 text-[11px] font-medium text-amber-200 transition disabled:opacity-40"
                                      >
                                        {extractingKey === item.id ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Sparkles className="w-3 h-3" />
                                        )}
                                        {extractingKey === item.id ? 'در حال استخراج...' : 'استخراج از PDF'}
                                      </button>
                                    )}
                                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-500/15 hover:bg-blue-500/25 px-2.5 py-1 text-[11px] font-medium text-blue-200 cursor-pointer transition">
                                    {uploadingIdx === idx ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <ImagePlus className="w-3.5 h-3.5" />
                                    )}
                                    {uploadingIdx === idx ? 'در حال آپلود...' : 'آپلود عکس محصول'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      multiple
                                      disabled={uploadingIdx === idx}
                                      onChange={(e) => {
                                        handleUploadImage(idx, e.target.files);
                                        e.target.value = '';
                                      }}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              </div>
                              {imgCount > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                  {(item.images || []).map((imgUrl, imIdx) => (
                                    <div
                                      key={`${imgUrl}-${imIdx}`}
                                      className={`relative w-28 aspect-video rounded-lg overflow-hidden border bg-[#0e1b2a] ${
                                        imIdx === 0 ? 'border-emerald-500 ring-1 ring-emerald-500/40' : 'border-zinc-700'
                                      }`}
                                    >
                                      <img
                                        src={imgUrl}
                                        alt=""
                                        className="w-full h-full object-cover"
                                      />
                                      {imIdx === 0 ? (
                                        <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-emerald-600/90 text-[9px] font-bold text-white">
                                          کاور
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handleMakeCoverImage(idx, imIdx)}
                                          className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-zinc-900/85 hover:bg-blue-600 text-[9px] font-medium text-zinc-200 transition"
                                          title="انتخاب به‌عنوان عکس اصلی کارت"
                                        >
                                          کاور کن
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveImage(idx, imIdx)}
                                        className="absolute top-0.5 left-0.5 w-5 h-5 rounded-md bg-black/75 text-rose-300 flex items-center justify-center text-xs"
                                        title="حذف تصویر"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-[10.5px] text-zinc-500">
                                  اگر عکسی آپلود نشود، شماتیک مهندسی استاندارد روی کارت نمایش داده می‌شود.
                                </div>
                              )}
                            </div>

                            {/* Row 5: Highlights (one per line) */}
                            <div>
                              <label className="block text-[10.5px] text-zinc-400 mb-1">
                                ویژگی‌های فنی کلیدی (هر ویژگی در یک خط)
                              </label>
                              <textarea
                                rows={3}
                                placeholder="سیم‌پیچ ۱۰۰٪ مس با کلاس عایق F&#10;شفت استیل ضدزنگ AISI 316&#10;۲۴ ماه گارانتی شرکتی"
                                value={(item.highlights || []).join('\n')}
                                onChange={(e) =>
                                  handleProductField(
                                    idx,
                                    'highlights',
                                    e.target.value.split('\n')
                                  )
                                }
                                className="w-full rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                              />
                            </div>

                            {/* Row 6: Dynamic Technical Models Table */}
                            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                                  <Table2 className="w-3.5 h-3.5 text-blue-400" />
                                  جدول مدل‌ها و مشخصات فنی ({modelCount.toLocaleString('fa-IR')} مدل)
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleAddSpecColumn(idx)}
                                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-[10.5px] text-zinc-300 hover:bg-zinc-800"
                                  >
                                    + ستون جدید
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleAddModelRow(idx)}
                                    className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2 py-1 text-[10.5px] text-emerald-200 hover:bg-emerald-500/25"
                                  >
                                    + ردیف مدل
                                  </button>
                                </div>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-[11px] border-collapse">
                                  <thead>
                                    <tr>
                                      {(item.spec_columns || ['مدل']).map((colName, cIdx) => (
                                        <th key={cIdx} className="p-1 text-right">
                                          <div className="flex items-center gap-1">
                                            <input
                                              type="text"
                                              value={colName}
                                              onChange={(e) =>
                                                handleRenameSpecColumn(idx, cIdx, e.target.value)
                                              }
                                              className="w-full min-w-[85px] rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-[10.5px] font-bold text-zinc-200"
                                            />
                                            {cIdx > 0 && (
                                              <button
                                                type="button"
                                                onClick={() => handleRemoveSpecColumn(idx, cIdx)}
                                                className="text-zinc-500 hover:text-rose-400 px-1"
                                                title="حذف ستون"
                                              >
                                                ×
                                              </button>
                                            )}
                                          </div>
                                        </th>
                                      ))}
                                      <th className="w-7" />
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(item.models || []).map((mRow, rIdx) => (
                                      <tr key={rIdx}>
                                        {(item.spec_columns || ['مدل']).map((_, cIdx) => (
                                          <td key={cIdx} className="p-1">
                                            <input
                                              type="text"
                                              placeholder={cIdx === 0 ? 'کد مدل' : '—'}
                                              value={(mRow.cells && mRow.cells[cIdx]) || ''}
                                              onChange={(e) =>
                                                handleModelCellChange(idx, rIdx, cIdx, e.target.value)
                                              }
                                              className="w-full min-w-[85px] rounded border border-zinc-800 bg-zinc-950/90 px-1.5 py-1 text-[11px] text-zinc-100"
                                            />
                                          </td>
                                        ))}
                                        <td className="p-1 text-center">
                                          <button
                                            type="button"
                                            onClick={() => handleRemoveModelRow(idx, rIdx)}
                                            className="text-zinc-500 hover:text-rose-400"
                                            title="حذف ردیف"
                                          >
                                            ×
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>

                            {/* Row 7: Calculator Match Tags */}
                            <div className="space-y-1.5">
                              <div className="text-[10.5px] text-zinc-400">
                                نمایش خودکار در پیشنهادهای ماشین‌حساب برای:
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {CALC_TAG_OPTIONS.map((opt) => {
                                  const checked = (item.calc_tags || []).includes(opt.value);
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      onClick={() => toggleCalcTag(idx, opt.value)}
                                      className={`px-2 py-1 rounded-lg text-[10.5px] border transition ${
                                        checked
                                          ? 'border-blue-500/60 bg-blue-500/15 text-blue-200 font-semibold'
                                          : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Row 8: WhatsApp Inquiry Text */}
                            <input
                              type="text"
                              placeholder="متن آماده واتساپ هنگام کلیک روی استعلام فوری"
                              value={item.wa_text || ''}
                              onChange={(e) => handleProductField(idx, 'wa_text', e.target.value)}
                              className="w-full rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-emerald-300 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubTab('preview');
                    setPreviewKey((k) => k + 1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-950/75 hover:bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-200 transition"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  پیش‌نمایش
                </button>
                <button
                  type="submit"
                  disabled={savingSite}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingSite ? 'در حال ذخیره...' : 'ذخیره و انتشار تغییرات'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* TAB 3: LIVE MOBILE PREVIEW */}
      {subTab === 'preview' && (
        <div className="soft-surface rounded-2xl p-4 flex flex-col items-center gap-3">
          <div className="w-full flex items-center justify-between gap-2 text-xs">
            <span className="text-zinc-300 font-medium">
              نمای واقعی صفحه روی گوشی مشتری (قابل کلیک و تست)
            </span>
            <button
              type="button"
              onClick={() => setPreviewKey((k) => k + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950/70 hover:bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-300"
            >
              <RefreshCw className="w-3 h-3" />
              بارگذاری مجدد
            </button>
          </div>
          <div className="w-full max-w-[390px] h-[640px] rounded-[28px] border-[6px] border-zinc-800 bg-white overflow-hidden shadow-2xl">
            <iframe
              key={previewKey}
              src={`/c?preview=${previewKey}`}
              title="پیش‌نمایش ویترین محصولات"
              className="w-full h-full border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
