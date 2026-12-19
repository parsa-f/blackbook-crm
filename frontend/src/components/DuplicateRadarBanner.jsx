import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, PhoneCall } from 'lucide-react';
import { checkDuplicatePhone } from '../api';
import { toEnglishDigits } from '../utils/format';

export default function DuplicateRadarBanner({
  phone = '',
  excludeBusinessId = null,
  onJumpToExisting = null,
  className = '',
}) {
  const [matches, setMatches] = useState({ crm_matches: [], google_matches: [] });

  useEffect(() => {
    const cleanDigits = toEnglishDigits(phone || '').replace(/\D/g, '');
    if (cleanDigits.length < 7) {
      setMatches({ crm_matches: [], google_matches: [] });
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await checkDuplicatePhone(phone);
        if (!cancelled) {
          setMatches({
            crm_matches: res.crm_matches || [],
            google_matches: res.google_matches || [],
          });
        }
      } catch {
        if (!cancelled) {
          setMatches({ crm_matches: [], google_matches: [] });
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phone]);

  const crmMatches = (matches.crm_matches || []).filter(
    (m) => !excludeBusinessId || m.business_id !== excludeBusinessId
  );
  const googleMatches = matches.google_matches || [];

  if (crmMatches.length === 0 && googleMatches.length === 0) return null;

  return (
    <div className={`space-y-1.5 ${className}`}>
      {googleMatches.map((g) => (
        <div
          key={g.resource_name}
          className="rounded-xl border border-rose-500/45 bg-rose-500/15 px-3 py-2 text-xs text-rose-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-medium leading-relaxed">
              ⚠️ این شماره قبلاً در مخاطبین گوگل دفتر با نام «{g.display_name || g.raw_phone}» ثبت شده است.
            </p>
            {g.organization && (
              <p className="text-[11px] text-rose-300/80">سازمان: {g.organization}</p>
            )}
          </div>
        </div>
      ))}

      {crmMatches.map((m, idx) => {
        const isPool = m.stage === 'pool';
        const isPhonebook = m.stage === 'phonebook';
        const isArchived = m.stage === 'archived';
        return (
          <div
            key={`${m.business_id || 'other'}-${m.owner_name || ''}-${idx}`}
            className={`rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 flex-wrap ${
              isPool
                ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                : isPhonebook
                ? 'border-purple-500/40 bg-purple-500/10 text-purple-200'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <PhoneCall
                className={`w-3.5 h-3.5 shrink-0 ${
                  isPool ? 'text-cyan-400' : isPhonebook ? 'text-purple-400' : 'text-amber-400'
                }`}
              />
              {isPool && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/35 text-cyan-200 font-semibold shrink-0">
                  در بایگانی واتساپ
                </span>
              )}
              {isPhonebook && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-500/35 text-purple-200 font-semibold shrink-0">
                  در مخاطبین گوشی
                </span>
              )}
              {isArchived && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 shrink-0">
                  بایگانی‌شده
                </span>
              )}
              {m.is_other_owner ? (
                <span className="truncate">
                  ⚠️ این شماره قبلاً در CRM توسط <strong>«{m.owner_name || 'همکار دیگر'}»</strong> ثبت شده است.
                </span>
              ) : (
                <span className="truncate">
                  {isPool
                    ? 'در بایگانی واتساپ موجود است: '
                    : isPhonebook
                    ? 'در مخاطبین گوشی موجود است: '
                    : isArchived
                    ? 'در بایگانی دائمی موجود است: '
                    : 'در CRM هم موجود است: '}
                  <strong dir="auto">{m.business_name || m.contact_name || m.phone}</strong>
                  {m.owner_name && !isPool && !isPhonebook ? ` (ثبت‌کننده: ${m.owner_name})` : ''}
                </span>
              )}
            </div>
            {!m.is_other_owner && m.business_id && onJumpToExisting && (
              <button
                type="button"
                onClick={() => onJumpToExisting(m.business_id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium shrink-0 transition ${
                  isPool
                    ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100'
                    : isPhonebook
                    ? 'bg-purple-500/20 hover:bg-purple-500/30 text-purple-100'
                    : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-100'
                }`}
              >
                {isPool ? 'باز کردن از بایگانی' : isPhonebook ? 'باز کردن از مخاطبین' : 'باز کردن پروفایل'}
                <ArrowLeft className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
