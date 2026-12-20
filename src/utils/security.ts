/**
 * Kurumsal Güvenlik, Girdi Doğrulama ve Veri Sızıntısı Önleme Katmanı
 * (OWASP ASVS Level 2 & 6698 Sayılı KVKK Madde 12 Teknik Tedbirleri)
 */

export const TURKIYE_ILLER: string[] = [
  'İstanbul',
  'Ankara',
  'İzmir',
  'Bursa',
  'Antalya',
  'Adana',
  'Konya',
  'Gaziantep',
  'Kocaeli',
  'Mersin',
  'Kayseri',
  'Eskişehir',
  'Samsun',
  'Trabzon',
  'Diyarbakır',
  'Sakarya',
  'Tekirdağ',
  'Muğla',
  'Aydın',
  'Balıkesir',
  'Manisa',
  'Denizli',
  'Hatay',
  'Şanlıurfa',
  'Malatya',
  'Erzurum',
  'Sivas',
  'Kahramanmaraş',
  'Van',
  'Elazığ',
  'Ordu',
  'Giresun',
  'Rize',
  'Çanakkale',
  'Edirne',
  'Kırklareli',
  'Zonguldak',
  'Bolu',
  'Düzce',
  'Afyonkarahisar',
  'Kütahya',
  'Uşak',
  'Isparta',
  'Burdur',
  'Aksaray',
  'Nevşehir',
  'Niğde',
  'Kırıkkale',
  'Kırşehir',
  'Yozgat',
  'Çorum',
  'Amasya',
  'Tokat',
  'Sinop',
  'Kastamonu',
  'Çankırı',
  'Karabük',
  'Bartın',
  'Artvin',
  'Gümüşhane',
  'Bayburt',
  'Erzincan',
  'Tunceli',
  'Bingöl',
  'Muş',
  'Bitlis',
  'Hakkâri',
  'Şırnak',
  'Mardin',
  'Batman',
  'Siirt',
  'Adıyaman',
  'Osmaniye',
  'Kilis',
  'Karaman',
  'Yalova',
  'Bilecik',
  'Ağrı',
  'Kars',
  'Iğdır',
  'Ardahan',
];

export function sanitizeUserText(
  input: string,
  maxLength = 180,
  allowNewlines = false
): string {
  if (!input || typeof input !== 'string') return '';
  const controlPattern = allowNewlines
    ? /[\u0000-\u0009\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g
    : /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
  return input
    .normalize('NFC')
    .replace(/[<>`\\]/g, '') // HTML/script enjeksiyon karakterlerini temizle, Türkçe kesme (') korunsun
    .replace(/javascript:/gi, '')
    .replace(/data:/gi, '')
    .replace(/vbscript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/(__proto__|constructor|prototype)/gi, '')
    .replace(controlPattern, '')
    .slice(0, maxLength);
}

export function sanitizePersonName(input: string, maxLength = 35): string {
  if (!input || typeof input !== 'string') return '';
  return sanitizeUserText(input.replace(/\u2019/g, "'"), maxLength)
    .replace(/[^a-zA-ZçÇğĞıİöÖşŞüÜâÂîÎûÛ\s'-]/g, '')
    .replace(/\s{2,}/g, ' ');
}

export function hasAtLeastTwoLetters(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const letters = input.match(/[a-zA-ZçÇğĞıİöÖşŞüÜâÂîÎûÛ]/g);
  return Boolean(letters && letters.length >= 2);
}

export function formatTurkishMobileInput(input: string): string {
  let digits = input.replace(/[^0-9]/g, '');
  if (digits.startsWith('00905')) {
    digits = '0' + digits.slice(4);
  } else if (digits.startsWith('905')) {
    digits = '0' + digits.slice(2);
  } else if (digits.startsWith('5')) {
    digits = '0' + digits;
  }
  digits = digits.slice(0, 11);
  if (digits.length <= 4) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
}

export function normalizeWhatsAppNumber(input: string): string {
  const digits = input.replace(/[^0-9]/g, '');
  if (digits.startsWith('00905') && digits.length === 14) {
    return digits.slice(2);
  }
  if (digits.startsWith('905') && digits.length === 12) {
    return digits;
  }
  if (digits.startsWith('05') && digits.length === 11) {
    return '9' + digits;
  }
  if (digits.startsWith('5') && digits.length === 10) {
    return '90' + digits;
  }
  return digits.slice(0, 13);
}

export function isValidTurkishMobile(input: string): boolean {
  const norm = normalizeWhatsAppNumber(input);
  if (!/^905[0-9]{9}$/.test(norm)) return false;
  if (/^905(\d)\1{8}$/.test(norm)) return false;
  return true;
}

export function sanitizeEmail(input: string): string {
  if (!input || typeof input !== 'string') return '';
  // NOT: Tire (-) karakteri sınıf sonunda olmalı; NFD/NFC Türkçe büyük İ (U+0130) -> ASCII i dönüşümü yapılır.
  return input
    .normalize('NFC')
    .trim()
    .replace(/\u0130/g, 'i')
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/[^a-z0-9._%+@-]/g, '')
    .slice(0, 100);
}

export function isValidEmail(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  // Sunucu (server/mailer.mjs) ile birebir: kısaltmadan önce uzunluk kontrolü yap
  const rawNormalized = input
    .normalize('NFC')
    .replace(/\u0130/g, 'i')
    .replace(/[\u0000-\u001F\u007F\r\n<>`'"\\;\s]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\u0307/g, '');
  if (!rawNormalized || rawNormalized.length < 6 || rawNormalized.length > 100) {
    return false;
  }
  const clean = sanitizeEmail(rawNormalized);
  if (clean !== rawNormalized) return false;
  if (clean.includes('..') || clean.startsWith('.') || clean.endsWith('.')) return false;
  const parts = clean.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.startsWith('+') ||
    local.endsWith('+') ||
    local.startsWith('-') ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.startsWith('-') ||
    domain.endsWith('-')
  ) {
    return false;
  }
  if (
    domain
      .split('.')
      .some((label) => !label || label.startsWith('-') || label.endsWith('-'))
  ) {
    return false;
  }
  return /^[a-z0-9._%+-]{2,64}@[a-z0-9.-]{2,63}\.[a-z]{2,12}$/.test(clean);
}

export function sanitizeInstagramHandle(input: string): string {
  if (!input || typeof input !== 'string') return '';
  return input
    .trim()
    .replace(/^https?:\/\/(?:www\.|m\.)?instagram\.com\/([^/?#]+).*$/i, '$1')
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '')
    .slice(0, 30);
}

export function isValidInstagramHandle(input: string): boolean {
  const clean = sanitizeInstagramHandle(input);
  if (clean.startsWith('.') || clean.endsWith('.') || clean.includes('..')) {
    return false;
  }
  return /^[a-zA-Z0-9._]{2,30}$/.test(clean);
}

export function getMaxAdultBirthDateIso(): string {
  const now = new Date();
  const maxYear = now.getFullYear() - 18;
  const monthIdx = now.getMonth();
  const rawDay = now.getDate();
  // 29 Şubat (artık yıl) gününde 18 yıl önceki artık olmayan yılda geçersiz 29 Şubat üretilmesini önle
  const clampedDate = new Date(maxYear, monthIdx, rawDay);
  const safeDay =
    clampedDate.getMonth() !== monthIdx ? 28 : rawDay;
  const month = String(monthIdx + 1).padStart(2, '0');
  const day = String(safeDay).padStart(2, '0');
  return `${maxYear}-${month}-${day}`;
}

export function getMinAdultBirthDateIso(now: Date = new Date()): string {
  // 90 yaşındaki kullanıcıların (91 yaşına girecekleri günden 1 gün öncesine kadar) tarih seçebilmesi gerekir
  const y = now.getFullYear() - 91;
  const m = now.getMonth();
  const d = now.getDate();
  const base = new Date(y, m, d);
  const clamped =
    base.getMonth() !== m ? new Date(y, m + 1, 1) : new Date(y, m, d + 1);
  const yyyy = clamped.getFullYear();
  const mm = String(clamped.getMonth() + 1).padStart(2, '0');
  const dd = String(clamped.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function calculateAgeFromBirthDate(birthDateIso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDateIso)) return 0;
  const [y, m, d] = birthDateIso.split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  if (
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return 0;
  }
  const now = new Date();
  let age = now.getFullYear() - y;
  const monthDiff = now.getMonth() + 1 - m;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < d)) {
    age--;
  }
  return Math.max(0, Math.min(110, age));
}

export function isValidAdultBirthDate(birthDateIso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDateIso)) return false;
  const [y, m, d] = birthDateIso.split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  // 31 Şubat gibi geçersiz takvim tarihlerini kesin olarak reddet
  if (
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return false;
  }
  const age = calculateAgeFromBirthDate(birthDateIso);
  return age >= 18 && age <= 90;
}

export function buildSafeContactUrl(
  channel: 'whatsapp' | 'instagram' | 'email',
  rawValue: string
): string | null {
  if (channel === 'whatsapp') {
    const phone = normalizeWhatsAppNumber(rawValue);
    if (!/^905[0-9]{9}$/.test(phone)) return null;
    return `https://wa.me/${phone}`;
  }
  if (channel === 'instagram') {
    const trimmed = String(rawValue || '').trim();
    const stripped = trimmed
      .replace(/^https?:\/\/(?:www\.|m\.)?instagram\.com\/([^/?#]+).*$/i, '$1')
      .replace(/^@+/, '');
    if (/[:/?#\\]/.test(stripped)) return null;
    if (!isValidInstagramHandle(stripped)) return null;
    return `https://www.instagram.com/${encodeURIComponent(stripped)}/`;
  }
  if (channel === 'email') {
    const email = sanitizeEmail(rawValue);
    if (!isValidEmail(email)) return null;
    // RFC 6068: mailto adresinde @ ve + korunur, % ise olası %3F/%0A parametre kaçışına karşı %25 yapılır
    return `mailto:${email.replace(/%/g, '%25')}`;
  }
  return null;
}
