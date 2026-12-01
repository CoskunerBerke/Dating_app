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

export function normalizeEmailInput(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F\r\n<>`'"\\;\s]/g, '')
    .trim()
    .toLowerCase()
    .slice(0, 100);
}

export function isValidStrictEmail(email) {
  if (!email || email.length < 6 || email.length > 100) return false;
  if (email.includes('..') || email.startsWith('.') || email.endsWith('.')) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (
    local.startsWith('.') ||
    local.endsWith('.') ||
    domain.startsWith('.') ||
    domain.startsWith('-') ||
    domain.endsWith('-')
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
  }
  const plusIdx = local.indexOf('+');
  if (plusIdx > 0) {
    local = local.slice(0, plusIdx);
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
  const port = Number(process.env.SMTP_PORT || 465);
  const secureEnv = String(process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' : port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const key = `${host}|${port}|${secure}|${user}`;

  if (cachedTransporter && cachedKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 10_000,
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

  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const fromHeader =
    String(process.env.SMTP_FROM || '').trim() || `BuDevir Doğrulama <${smtpUser}>`;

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
<body style="margin:0;padding:24px 12px;background:#F7F5F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#141413;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E2DDD3;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="padding:22px 28px;border-bottom:1px solid #EBE6DD;background:#141413;color:#F7F5F0;">
        <span style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:700;letter-spacing:-0.02em;">BuDevir</span>
        <span style="float:right;font-size:11px;color:#A8A296;line-height:26px;">budevir.com</span>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#1B4D3E;">Tek Kullanımlık Doğrulama Kodu</p>
        <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.3;color:#141413;">E-posta adresini doğrula</h1>
        <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#4F4A43;">
          BuDevir hesabına giriş yapmak veya yeni üyeliğini tamamlamak için aşağıdaki 6 haneli kodu ekrana gir:
        </p>
        <div style="margin:0 0 22px;padding:18px 20px;background:#FAF8F4;border:1px solid #D8D2C7;border-left:4px solid #1B4D3E;border-radius:6px;text-align:center;">
          <span style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:0.28em;color:#141413;">${cleanCode}</span>
        </div>
        <p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:#5C574F;">
          Bu kod <strong>2 dakika</strong> boyunca geçerlidir ve yalnızca 1 kez kullanılabilir. Güvenliğin için bu kodu kimseyle paylaşma.
        </p>
        <p style="margin:0;font-size:12px;line-height:1.6;color:#8B857B;">
          Bu işlemi sen başlatmadıysan herhangi bir işlem yapmana gerek yoktur; hesabın güvendedir.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;border-top:1px solid #EBE6DD;background:#FAF8F4;font-size:11px;color:#7A746B;">
        <strong style="color:#141413;">BuDevir</strong> · Bu devirde bulmak zor. · Veriler Türkiye sunucularında saklanır · KVKK: kvkk@budevir.com
      </td>
    </tr>
  </table>
</body>
</html>`;

  await transporter.sendMail({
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
}
