import React from 'react';
import {
  Zap,
  RefreshCw,
  Clock,
  Sparkles,
  MinusCircle,
  Circle,
  Star,
  CircleDot,
  CircleDashed,
  Wrench,
  Briefcase,
  Store,
  User,
  ShieldAlert,
  MessageCircle,
  Send,
  AtSign,
  MessageSquare,
  Instagram,
  CheckCircle2,
  PhoneForwarded,
  PhoneMissed,
  XCircle,
  Ban,
  Waves,
  Flame,
  Droplets,
  PauseCircle,
  Layers,
  Bookmark,
  Folder,
  X,
} from 'lucide-react';

export const SOFT_CLASSIFICATION_META = {
  active_weekly: {
    label: 'بالفعل (هفتگی)',
    shortLabel: 'بالفعل هفتگی',
    icon: Zap,
    iconCls: 'text-zinc-300',
  },
  active_periodic: {
    label: 'بالفعل (۲-۳ ماهه)',
    shortLabel: 'بالفعل دوره‌ای',
    icon: RefreshCw,
    iconCls: 'text-zinc-300',
  },
  inactive_buyer: {
    label: 'غیرفعال (+۳ ماه)',
    shortLabel: 'غیرفعال',
    icon: Clock,
    iconCls: 'text-zinc-400',
  },
  potential_buyer: {
    label: 'خریدار بالقوه',
    shortLabel: 'بالقوه',
    icon: Sparkles,
    iconCls: 'text-zinc-300',
  },
  unresponsive: {
    label: 'خریدار پرت',
    shortLabel: 'بی‌پاسخ',
    icon: MinusCircle,
    iconCls: 'text-zinc-400',
  },
  other: {
    label: 'تعامل کم / سایر',
    shortLabel: 'سایر',
    icon: Circle,
    iconCls: 'text-zinc-500',
  },
};

export const SOFT_GRADE_META = {
  strong: {
    label: 'مشتری قوی',
    shortLabel: 'قوی',
    icon: Star,
    iconCls: 'text-zinc-200',
  },
  medium: {
    label: 'مشتری متوسط',
    shortLabel: 'متوسط',
    icon: CircleDot,
    iconCls: 'text-zinc-300',
  },
  weak: {
    label: 'مشتری ضعیف',
    shortLabel: 'ضعیف',
    icon: CircleDashed,
    iconCls: 'text-zinc-400',
  },
};

export const SOFT_ROLE_META = {
  installer: {
    label: 'مجری',
    icon: Wrench,
    iconCls: 'text-zinc-300',
  },
  contractor: {
    label: 'پیمانکار',
    icon: Briefcase,
    iconCls: 'text-zinc-300',
  },
  reseller: {
    label: 'همکار / فروشگاه',
    icon: Store,
    iconCls: 'text-zinc-300',
  },
  end_user: {
    label: 'مصرف‌کننده نهایی',
    icon: User,
    iconCls: 'text-zinc-400',
  },
  competitor: {
    label: 'رقیب',
    icon: ShieldAlert,
    iconCls: 'text-zinc-100',
    isDanger: true,
  },
};

export const SOFT_CHANNEL_META = {
  whatsapp: {
    label: 'واتساپ',
    icon: MessageCircle,
    iconCls: 'text-zinc-300',
  },
  rubika: {
    label: 'روبیکا',
    icon: AtSign,
    iconCls: 'text-zinc-300',
  },
  eitaa: {
    label: 'ایتا',
    icon: MessageSquare,
    iconCls: 'text-zinc-300',
  },
  telegram: {
    label: 'تلگرام',
    icon: Send,
    iconCls: 'text-zinc-300',
  },
  bale: {
    label: 'بله',
    icon: MessageCircle,
    iconCls: 'text-zinc-300',
  },
  instagram: {
    label: 'اینستاگرام',
    icon: Instagram,
    iconCls: 'text-zinc-300',
  },
};

export const SOFT_INTERACTION_META = {
  answered: {
    label: 'جواب داد',
    icon: CheckCircle2,
    iconCls: 'text-zinc-300',
  },
  callback: {
    label: 'تماس مجدد',
    icon: PhoneForwarded,
    iconCls: 'text-zinc-300',
  },
  followup: {
    label: 'نیاز به پیگیری',
    icon: Clock,
    iconCls: 'text-zinc-300',
  },
  no_answer: {
    label: 'جواب نداد',
    icon: PhoneMissed,
    iconCls: 'text-zinc-400',
  },
  not_interested: {
    label: 'فعلاً نیاز ندارد',
    icon: XCircle,
    iconCls: 'text-zinc-400',
  },
  irrelevant: {
    label: 'نامرتبط',
    icon: Ban,
    iconCls: 'text-zinc-500',
  },
};

export const FOLDER_ICON_BY_KEY = {
  emerald: { icon: CheckCircle2, label: 'فعال / تیک' },
  slate: { icon: PauseCircle, label: 'غیرفعال / توقف' },
  cyan: { icon: Waves, label: 'استخری / موج' },
  orange: { icon: Flame, label: 'موتورخانه / شعله' },
  blue: { icon: Droplets, label: 'پمپ آب / قطره' },
  amber: { icon: Zap, label: 'موتور برق / رعد' },
  purple: { icon: Layers, label: 'چندمنظوره / لایه' },
  rose: { icon: Bookmark, label: 'نشان / ویژه' },
};

export function getFolderIconComponent(folder) {
  const name = String(folder?.name || '').trim();
  if (/استخر|جکوزی|سونا/.test(name)) return Waves;
  if (/موتورخانه|گرمایش|پکیج|دیگ|شوفاژ/.test(name)) return Flame;
  if (/پمپ|تحت فشار|آب/.test(name)) return Droplets;
  if (/موتور برق|ژنراتور|برق/.test(name)) return Zap;
  if (/غیر\s*فعال|راکد|آرشیو/.test(name)) return PauseCircle;
  if (/^فعال$|مشتری فعال/.test(name)) return CheckCircle2;
  const colorKey = folder?.color;
  if (colorKey && FOLDER_ICON_BY_KEY[colorKey]) {
    return FOLDER_ICON_BY_KEY[colorKey].icon;
  }
  return Folder;
}

export function FolderIcon({ folder, colorKey, className = 'w-3.5 h-3.5 shrink-0 text-zinc-400' }) {
  const Icon = folder
    ? getFolderIconComponent(folder)
    : (colorKey && FOLDER_ICON_BY_KEY[colorKey]?.icon) || Folder;
  return <Icon className={className} />;
}

export function FolderBadge({ folder, compact = false, onRemove, className = '' }) {
  if (!folder) return null;
  const Icon = getFolderIconComponent(folder);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-zinc-700/80 bg-zinc-900/75 text-zinc-200 font-medium ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      } ${className}`}
    >
      <Icon className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} shrink-0 text-zinc-400`} />
      <span className="truncate">{folder.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="text-zinc-400 hover:text-zinc-100 transition mr-0.5"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </span>
  );
}

export function ClassificationIcon({ value, className = 'w-3.5 h-3.5 shrink-0 text-zinc-400' }) {
  const meta = value ? SOFT_CLASSIFICATION_META[value] : null;
  const Icon = meta?.icon || Circle;
  return <Icon className={className} />;
}

const META_MAPS = {
  classification: SOFT_CLASSIFICATION_META,
  grade: SOFT_GRADE_META,
  role: SOFT_ROLE_META,
  channel: SOFT_CHANNEL_META,
  interaction: SOFT_INTERACTION_META,
};

export default function SoftBadge({
  type,
  value,
  compact = false,
  prefix = '',
  className = '',
  title,
}) {
  const map = META_MAPS[type];
  const meta = map && value ? map[value] : null;
  if (!meta) return null;

  const Icon = meta.icon;
  const text = compact && meta.shortLabel ? meta.shortLabel : meta.label;
  const surfaceCls = meta.isDanger
    ? 'bg-zinc-800 border border-zinc-500 text-zinc-100 font-semibold'
    : 'soft-pill-muted font-medium';

  return (
    <span
      title={title || meta.label}
      className={`inline-flex items-center gap-1 rounded-full ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      } ${surfaceCls} ${className}`}
    >
      <Icon className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} shrink-0 ${meta.iconCls}`} />
      <span>
        {prefix}
        {text}
      </span>
    </span>
  );
}
