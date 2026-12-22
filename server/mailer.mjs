import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

// =============================================================================
// BUDEVİR (budevir.com) — %100 TÜRKİYE İÇİ SMTP E-POSTA DOĞRULAMA MOTORU
// - İsimtescil HybridMail SSL/TLS (giden.mailmatik.com:465) ile şifreli gönderim
// - Tek kullanımlık (disposable) geçici mail alan adlarını engeller
// - Gmail/Googlemail nokta/+alias kanonikleştirme ile çoklu sahte hesap önler
// - SMTP header enjeksiyonu ve zaman aşımı (Slowloris) korumalıdır
// =============================================================================

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '20minutemail.com',
  'burnermail.io',
  'crazymailing.com',
  'discard.email',
  'dispostable.com',
  'dropmail.me',
  'emailfake.com',
  'emailondeck.com',
  'fakeinbox.com',
  'fakemail.net',
  'generator.email',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'inboxbear.com',
  'inboxkitten.com',
  'internxt.com',
  'jetable.org',
  'mail-temp.com',
  'mailcatch.com',
  'maildrop.cc',
  'mailinator.com',
  'mailinator.net',
  'mailnesia.com',
  'mintemail.com',
  'minuteinbox.com',
  'mohmal.com',
  'moakt.com',
  'mytemp.email',
  'nada.email',
  'pokemail.net',
  'sharklasers.com',
  'spam4.me',
  'spambox.us',
  'spamgourmet.com',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempinbox.com',
  'tempmail.com',
  'tempmail.de',
  'tempmail.net',
  'tempmail.plus',
  'tempmailo.com',
  'tempr.email',
  'throwawaymail.com',
  'tmpmail.net',
  'tmpmail.org',
  'trashmail.com',
  'trashmail.de',
  'trashmail.me',
  'trashmail.net',
  'trashmail.org',
  'wegwerfmail.de',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]);

const SUBADDRESS_DOT_COLLAPSE_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

// RFC 5233: '+' alt adreslemesinin aynı posta kutusuna teslim edildiği bilinen sağlayıcılar
// Özel/kurumsal alan adlarında '+' ayrı posta kutusu olabileceğinden silme uygulanmaz.
const SUBADDRESS_PLUS_STRIP_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'hotmail.com.tr',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'fastmail.com',
  'fastmail.fm',
  'yandex.com',
]);

export function normalizeEmailInput(raw) {
  if (typeof raw !== 'string') return '';
  if (/[\u0000-\u001F\u007F]/.test(raw)) return '';
  return raw
    .normalize('NFC')
    .trim()
    .replace(/\u0130/g, 'i')
    .toLowerCase()
    .replace(/\u0307/g, '')
    .slice(0, 256);
}

export function isValidStrictEmail(email) {
  if (typeof email !== 'string' || email.length < 6 || email.length > 100) return false;
  if (email.includes('..') || email.startsWith('.') || email.endsWith('.')) return false;
  const parts = email.split('@');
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
    domain.endsWith('-') ||
    domain.split('.').some((label) => !label || label.startsWith('-') || label.endsWith('-'))
  ) {
    return false;
  }
  return /^[a-z0-9._%+-]{2,64}@[a-z0-9.-]{2,63}\.[a-z]{2,12}$/.test(email);
}

export function isDisposableEmailDomain(email) {
  const atIdx = email.lastIndexOf('@');
  if (atIdx < 0) return true;
  const domain = email.slice(atIdx + 1).toLowerCase();
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

/**
 * Çoklu sahte hesap saldırılarını (ornek+1@gmail.com, o.r.n.e.k@gmail.com)
 * engellemek için kör indeks (email_blind_hash) üretiminde kullanılan kanonik biçim.
 */
export function canonicalizeEmailForBlindHash(rawEmail) {
  const email = normalizeEmailInput(rawEmail);
  const atIdx = email.lastIndexOf('@');
  if (atIdx < 1) return email;
  let local = email.slice(0, atIdx);
  let domain = email.slice(atIdx + 1);

  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  } else if (domain === 'yandex.com.tr' || domain === 'yandex.ru' || domain === 'ya.ru') {
    domain = 'yandex.com';
  }
  if (SUBADDRESS_PLUS_STRIP_DOMAINS.has(domain)) {
    const plusIdx = local.indexOf('+');
    if (plusIdx > 0) {
      local = local.slice(0, plusIdx);
    }
  }
  if (SUBADDRESS_DOT_COLLAPSE_DOMAINS.has(domain)) {
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

export function isSmtpConfigured() {
  return Boolean(
    String(process.env.SMTP_HOST || '').trim() &&
      String(process.env.SMTP_USER || '').trim() &&
      String(process.env.SMTP_PASS || '').trim()
  );
}

let cachedTransporter = null;
let cachedKey = '';

function getSmtpTransporter() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const parsedPort = Number(process.env.SMTP_PORT || 465);
  const port =
    Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 465;
  const secureEnv = String(process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' : port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const passHash = crypto.createHash('sha256').update(pass).digest('hex').slice(0, 16);
  const key = `${host}|${port}|${secure}|${user}|${passHash}`;

  if (cachedTransporter && cachedKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure,
    auth: { user, pass },
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 6_000,
    greetingTimeout: 6_000,
    socketTimeout: 8_000,
    tls: {
      rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false',
      minVersion: 'TLSv1.2',
    },
  });
  cachedKey = key;
  return cachedTransporter;
}

export async function sendBuDevirOtpEmail(toEmail, otpCode) {
  const cleanTo = normalizeEmailInput(toEmail);
  if (!isValidStrictEmail(cleanTo)) {
    throw new Error('INVALID_RECIPIENT');
  }
  const cleanCode = String(otpCode || '').replace(/\D/g, '').slice(0, 6);
  if (cleanCode.length !== 6) {
    throw new Error('INVALID_OTP_CODE');
  }

  const smtpUser = String(process.env.SMTP_USER || '')
    .replace(/[\r\n\u0000-\u001F\u007F]/g, '')
    .trim();
  const rawFrom = String(process.env.SMTP_FROM || '')
    .replace(/[\r\n\u0000-\u001F\u007F]/g, '')
    .trim();
  const fromHeader = rawFrom || `BuDevir Doğrulama <${smtpUser}>`;

  const transporter = getSmtpTransporter();

  const textBody = [
    'BuDevir Tek Kullanımlık Doğrulama Kodu',
    '',
    `Doğrulama kodunuz: ${cleanCode}`,
    '',
    'Bu kod 2 dakika boyunca geçerlidir ve yalnızca bir kez kullanılabilir.',
    'Güvenliğiniz için bu kodu kimseyle paylaşmayınız.',
    '',
    'Bu isteği siz yapmadıysanız bu e-postayı güvenle yok sayabilirsiniz.',
    'BuDevir (budevir.com) · Bu devirde bulmak zor.',
  ].join('\n');

  const htmlBody = `<!doctype html>
<html lang="tr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#F7F7F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111113;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="padding:22px 28px;border-bottom:1px solid #F1F1F4;background:#111113;color:#FFFFFF;">
        <span style="font-size:20px;font-weight:800;letter-spacing:-0.03em;">BuDevir<span style="color:#E11D48;">.</span></span>
        <span style="float:right;font-size:11px;color:#A1A1AA;line-height:26px;">budevir.com</span>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#B91C3C;">Tek Kullanımlık Doğrulama Kodu</p>
        <h1 style="margin:0 0 14px;font-size:22px;font-weight:800;line-height:1.3;color:#111113;">E-posta adresini doğrula</h1>
        <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#52525B;">
          BuDevir hesabına giriş yapmak veya yeni üyeliğini tamamlamak için aşağıdaki 6 haneli kodu ekrana gir:
        </p>
        <div style="margin:0 0 22px;padding:18px 20px;background:#FFF1F2;border:1px solid #FECDD3;border-radius:12px;text-align:center;">
          <span style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:0.28em;color:#111113;">${cleanCode}</span>
        </div>
        <p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:#52525B;">
          Bu kod <strong>2 dakika</strong> boyunca geçerlidir ve yalnızca 1 kez kullanılabilir. Güvenliğin için bu kodu kimseyle paylaşma.
        </p>
        <p style="margin:0;font-size:12px;line-height:1.6;color:#71717A;">
          Bu işlemi sen başlatmadıysan herhangi bir işlem yapmana gerek yoktur; hesabın güvendedir.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;border-top:1px solid #F1F1F4;background:#FAFAFB;font-size:11px;color:#71717A;">
        <strong style="color:#111113;">BuDevir</strong> · Bu devirde bulmak zor. · budevir.com
      </td>
    </tr>
  </table>
</body>
</html>`;

  const sendPromise = transporter.sendMail({
    from: fromHeader,
    to: cleanTo,
    subject: `BuDevir Doğrulama Kodunuz: ${cleanCode}`,
    text: textBody,
    html: htmlBody,
    headers: {
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'All',
    },
  });

  // Zaman aşımı yarışı kaybettiğinde geç gelen SMTP reddi unhandledRejection üretmesin
  sendPromise.catch(() => {});

  // Toplam SMTP beklemesini 15sn ile sınırla (yavaş/takılı SMTP oturumları API'yi kilitlerse kes)
  let timeoutId = null;
  try {
    await Promise.race([
      sendPromise,
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          const err = new Error('SMTP_TOTAL_TIMEOUT');
          err.code = 'ETIMEDOUT';
          reject(err);
        }, 15_000);
        timeoutId.unref?.();
      }),
    ]);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

function escapeHtmlEmail(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendBuDevirNewMatchAlertEmail(toEmail, firstName = '') {
  const cleanTo = normalizeEmailInput(toEmail);
  if (!isValidStrictEmail(cleanTo)) {
    throw new Error('INVALID_RECIPIENT');
  }

  const safeFirstName = String(firstName || '')
    .replace(/[\r\n\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 40);
  const greetingText = safeFirstName ? `Merhaba ${safeFirstName},` : 'Merhaba,';
  const greetingHtml = safeFirstName
    ? `Merhaba ${escapeHtmlEmail(safeFirstName)},`
    : 'Merhaba,';

  const smtpUser = String(process.env.SMTP_USER || '')
    .replace(/[\r\n\u0000-\u001F\u007F]/g, '')
    .trim();
  const rawFrom = String(process.env.SMTP_FROM || '')
    .replace(/[\r\n\u0000-\u001F\u007F]/g, '')
    .trim();
  const fromHeader = rawFrom || `BuDevir <${smtpUser}>`;

  const siteUrl = 'https://budevir.com';
  const transporter = getSmtpTransporter();

  const textBody = [
    greetingText,
    '',
    'BuDevir’de tercihlerine ve kırmızı çizgilerine uyan yeni bir üye katıldı.',
    '',
    'Dilediğin zaman budevir.com üzerinden e-posta adresinle giriş yapıp Adaylar ekranından inceleyebilirsin:',
    siteUrl,
    '',
    'Bu e-postayı yalnızca sen bildirim açtığın için gönderdik; 24 saat içinde birden fazla bildirim göndermeyiz.',
    'Bildirimi dilediğin zaman Adaylar ekranından tek tıkla kapatabilirsin.',
    '',
    'BuDevir (budevir.com) · Bu devirde bulmak zor.',
  ].join('\n');

  const htmlBody = `<!doctype html>
<html lang="tr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:28px 12px;background:#F8F6F1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#24211E;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#FCFBF8;border:1px solid #DDD7CE;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="padding:22px 28px;border-bottom:1px solid #DDD7CE;background:#F8F6F1;">
        <span style="font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:600;letter-spacing:-0.02em;color:#24211E;">Bu<span style="color:#982E3B;">Devir</span></span>
        <span style="float:right;font-size:12px;color:#68625B;line-height:28px;">budevir.com</span>
      </td>
    </tr>
    <tr>
      <td style="padding:30px 28px;">
        <p style="margin:0 0 10px;font-size:14px;color:#68625B;">${greetingHtml}</p>
        <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:600;line-height:1.25;color:#24211E;">Kriterlerine uyan yeni biri katıldı.</h1>
        <p style="margin:0 0 24px;font-size:15px;line-height:1.65;color:#24211E;">
          Dokuz sorudaki tercihlerine ve kırmızı çizgilerine uyan yeni bir üye BuDevir’e katıldı. Dilediğin zaman giriş yapıp adayını sakin bir şekilde inceleyebilirsin.
        </p>
        <div style="margin:0 0 26px;">
          <a href="${siteUrl}" style="display:inline-block;padding:13px 24px;background:#982E3B;color:#FFFFFF;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600;">BuDevir’e giriş yap &rarr;</a>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#68625B;">
          Bu bilgi e-postasını bildirim tercihin açık olduğu için gönderdik. Günde en fazla bir kez gönderilir; istersen Adaylar ekranından tek tıkla kapatabilirsin.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;border-top:1px solid #DDD7CE;background:#F8F6F1;font-size:12px;color:#68625B;">
        <strong style="color:#24211E;">BuDevir</strong> · Bu devirde bulmak zor. · budevir.com
      </td>
    </tr>
  </table>
</body>
</html>`;

  const sendPromise = transporter.sendMail({
    from: fromHeader,
    to: cleanTo,
    subject: 'BuDevir — Kriterlerine uyan yeni biri katıldı',
    text: textBody,
    html: htmlBody,
    headers: {
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'All',
    },
  });

  sendPromise.catch(() => {});

  let timeoutId = null;
  try {
    await Promise.race([
      sendPromise,
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          const err = new Error('SMTP_TOTAL_TIMEOUT');
          err.code = 'ETIMEDOUT';
          reject(err);
        }, 15_000);
        timeoutId.unref?.();
      }),
    ]);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}
