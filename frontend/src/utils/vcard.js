export const DEFAULT_VCARD_FORMAT = '{business_name} - {contact_name} ({city})';

export const VCARD_PLACEHOLDERS = [
  { token: '{business_name}', label: 'نام فروشگاه' },
  { token: '{contact_name}', label: 'نام مخاطب' },
  { token: '{role}', label: 'سمت' },
  { token: '{city}', label: 'شهر' },
  { token: '{tag}', label: 'اولین تگ' },
];

function normalizeNameForCompare(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[._\-–—،,|/()\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTrailingShortSuffix(norm) {
  return norm.replace(/\s+[a-z]$/i, '').replace(/\s+/g, '').trim();
}

function areNamesRedundant(a, b) {
  const na = normalizeNameForCompare(a);
  const nb = normalizeNameForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;
  const ca = stripTrailingShortSuffix(na);
  const cb = stripTrailingShortSuffix(nb);
  if (ca.length >= 3 && cb.length >= 3 && (ca === cb || ca.includes(cb) || cb.includes(ca))) {
    return true;
  }
  return false;
}

export function formatVCardDisplayName(
  formatTemplate = DEFAULT_VCARD_FORMAT,
  { businessName = '', contactName = '', role = '', city = '', tag = '', fallbackPhone = '' } = {}
) {
  const tpl = (formatTemplate || DEFAULT_VCARD_FORMAT).trim() || DEFAULT_VCARD_FORMAT;
  const cleanBiz = (businessName || '').trim();
  let cleanContact = (contactName || '').trim();
  if (cleanBiz && cleanContact && areNamesRedundant(cleanBiz, cleanContact)) {
    cleanContact = '';
  }

  let result = tpl
    .split('{business_name}').join(cleanBiz)
    .split('{contact_name}').join(cleanContact)
    .split('{role}').join((role || '').trim())
    .split('{city}').join((city || '').trim())
    .split('{tag}').join((tag || '').trim());

  // حذف پرانتزها/براکت‌های خالی مثل () یا (  ) یا []
  result = result
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/«\s*»/g, '');

  // حذف جداکننده‌های اضافی در ابتدا، انتها یا پشت‌سرهم (- ، | /)
  result = result
    .replace(/\s*[-–—|،/]\s*(?=[-–—|،/])/g, ' ')
    .replace(/^\s*[-–—|،/]+\s*/g, '')
    .replace(/\s*[-–—|،/]+\s*$/g, '')
    .replace(/\s*\(\s*[-–—|،/]+\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!result) {
    return (businessName || contactName || fallbackPhone || 'مشتری دفترچه سیاه').trim();
  }
  return result;
}

function escapeVCardValue(val) {
  return String(val || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function isMobilePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return /^0?9\d{9}$/.test(digits) || /^989\d{9}$/.test(digits);
}

export function buildSingleVCard({
  displayName,
  org = '',
  title = '',
  mobilePhone = '',
  workPhone = '',
  city = '',
  district = '',
  address = '',
  note = '',
}) {
  const fn = escapeVCardValue(displayName);
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN;CHARSET=UTF-8:${fn}`,
    `N;CHARSET=UTF-8:;${fn};;;`,
  ];

  if (org) {
    lines.push(`ORG;CHARSET=UTF-8:${escapeVCardValue(org)}`);
  }
  if (title) {
    lines.push(`TITLE;CHARSET=UTF-8:${escapeVCardValue(title)}`);
  }
  if (mobilePhone) {
    lines.push(`TEL;TYPE=CELL:${escapeVCardValue(mobilePhone)}`);
  }
  if (workPhone && workPhone !== mobilePhone) {
    lines.push(`TEL;TYPE=WORK:${escapeVCardValue(workPhone)}`);
  }
  if (address || city || district) {
    const street = [district, address].filter(Boolean).join('، ');
    lines.push(`ADR;TYPE=WORK;CHARSET=UTF-8:;;${escapeVCardValue(street)};${escapeVCardValue(city)};;;`);
  }
  if (note) {
    lines.push(`NOTE;CHARSET=UTF-8:${escapeVCardValue(note)}`);
  }

  lines.push('END:VCARD');
  return lines.join('\r\n');
}

export function buildBusinessVCards(business, formatTemplate = DEFAULT_VCARD_FORMAT, singleContact = null) {
  if (!business) return '';
  const firstTag = business.tags?.[0]?.name || '';
  const bizPhone = business.phone_normalized || '';
  const bizIsMobile = isMobilePhone(bizPhone);
  const noteParts = [
    business.source ? `منبع: ${business.source}` : '',
    business.tags?.length ? `تگ‌ها: ${business.tags.map((t) => t.name).join('، ')}` : '',
  ].filter(Boolean);

  if (singleContact) {
    const cPhone = singleContact.mobile_normalized || '';
    const displayName = formatVCardDisplayName(formatTemplate, {
      businessName: business.name || '',
      contactName: singleContact.full_name || '',
      role: singleContact.role || '',
      city: business.city || '',
      tag: firstTag,
      fallbackPhone: cPhone || bizPhone,
    });
    return buildSingleVCard({
      displayName,
      org: business.name || '',
      title: singleContact.role || '',
      mobilePhone: cPhone || (bizIsMobile ? bizPhone : ''),
      workPhone: !bizIsMobile ? bizPhone : (cPhone && bizPhone !== cPhone ? bizPhone : ''),
      city: business.city || '',
      district: business.district || '',
      address: business.address || '',
      note: [singleContact.notes, ...noteParts].filter(Boolean).join(' | '),
    });
  }

  const contacts = business.contacts || [];
  if (contacts.length > 0) {
    return contacts
      .map((c, idx) => {
        const cPhone = c.mobile_normalized || '';
        const displayName = formatVCardDisplayName(formatTemplate, {
          businessName: business.name || '',
          contactName: c.full_name || '',
          role: c.role || '',
          city: business.city || '',
          tag: firstTag,
          fallbackPhone: cPhone || bizPhone,
        });
        return buildSingleVCard({
          displayName,
          org: business.name || '',
          title: c.role || '',
          mobilePhone: cPhone || (idx === 0 && bizIsMobile ? bizPhone : ''),
          workPhone: idx === 0 && !bizIsMobile ? bizPhone : (idx === 0 && cPhone && bizPhone !== cPhone ? bizPhone : ''),
          city: business.city || '',
          district: business.district || '',
          address: business.address || '',
          note: [c.notes, ...noteParts].filter(Boolean).join(' | '),
        });
      })
      .join('\r\n');
  }

  const displayName = formatVCardDisplayName(formatTemplate, {
    businessName: business.name || '',
    contactName: '',
    role: '',
    city: business.city || '',
    tag: firstTag,
    fallbackPhone: bizPhone,
  });

  return buildSingleVCard({
    displayName,
    org: business.name || '',
    mobilePhone: bizIsMobile ? bizPhone : '',
    workPhone: !bizIsMobile ? bizPhone : '',
    city: business.city || '',
    district: business.district || '',
    address: business.address || '',
    note: noteParts.join(' | '),
  });
}

export function buildBulkVCards(businesses = [], formatTemplate = DEFAULT_VCARD_FORMAT) {
  return businesses
    .map((biz) => buildBusinessVCards(biz, formatTemplate, null))
    .filter(Boolean)
    .join('\r\n');
}

export function downloadVCardFile(vcfContent, filename = 'contacts.vcf') {
  if (!vcfContent) return;
  const blob = new Blob([vcfContent], { type: 'text/vcard;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.vcf') ? filename : `${filename}.vcf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
