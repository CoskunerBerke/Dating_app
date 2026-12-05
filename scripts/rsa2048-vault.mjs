#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// =============================================================================
// BUDEVİR (budevir.com) — RSA-2048-OAEP-SHA256 + AES-256-GCM YÖNETİCİ KASA ARACI
// Komutlar:
//   1) node scripts/rsa2048-vault.mjs keygen [klasor]
//        -> RSA-2048 anahtar çifti üretir (.pem) ve Radore .env satırlarını yazdırır.
//   2) node scripts/rsa2048-vault.mjs decrypt-hex <private.pem> <hex>
//        -> PostgreSQL'den alınan BDR2 şifreli BYTEA hex sütununu yalnızca kendi
//           RSA-2048 Private Key'inizle açar.
//   3) node scripts/rsa2048-vault.mjs encrypt-file <public.pem|b64> <girdi> <cikti.bdr2>
//        -> Dosyayı (ör. veritabanı yedeğini) RSA-2048 hibrit zarfıyla şifreler.
//   4) node scripts/rsa2048-vault.mjs decrypt-file <private.pem> <girdi.bdr2> <cikti>
//        -> RSA-2048 hibrit şifreli (.bdr2) yedeği yalnızca Private Key ile açar.
// =============================================================================

const BDR2_MAGIC = Buffer.from('BDR2', 'ascii');
const [, , cmd, ...args] = process.argv;

function loadPemInput(pathOrB64) {
  if (fs.existsSync(pathOrB64)) {
    return fs.readFileSync(pathOrB64, 'utf8');
  }
  const s = String(pathOrB64 || '').trim();
  if (s.includes('-----BEGIN ')) return s.replace(/\\n/g, '\n');
  return Buffer.from(s, 'base64').toString('utf8');
}

function decryptBdr2Buffer(privateKeyPem, packedBuf) {
  if (!packedBuf || packedBuf.length < 34 || !packedBuf.subarray(0, 4).equals(BDR2_MAGIC)) {
    throw new Error('Geçersiz BDR2 (RSA-2048) şifreli paket başlığı.');
  }
  const wrappedLen = packedBuf.readUInt16BE(4);
  const headerEnd = 6 + wrappedLen;
  if (wrappedLen < 256 || packedBuf.length < headerEnd + 28) {
    throw new Error('Bozuk BDR2 zarf uzunluğu.');
  }
  const wrappedDek = packedBuf.subarray(6, headerEnd);
  const iv = packedBuf.subarray(headerEnd, headerEnd + 12);
  const authTag = packedBuf.subarray(headerEnd + 12, headerEnd + 28);
  const ciphertext = packedBuf.subarray(headerEnd + 28);

  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const dek = crypto.privateDecrypt(
    {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    wrappedDek
  );

  try {
    if (dek.length !== 32) {
      throw new Error('Geçersiz DEK uzunluğu (256-bit bekleniyor).');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', dek, iv);
    decipher.setAAD(BDR2_MAGIC);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } finally {
    dek.fill(0);
  }
}

function encryptBdr2Buffer(publicKeyPem, rawBuf) {
  const publicKey = crypto.createPublicKey(publicKeyPem);
  if (
    publicKey.asymmetricKeyType !== 'rsa' ||
    (publicKey.asymmetricKeyDetails?.modulusLength || 0) < 2048
  ) {
    throw new Error('Public Key en az RSA-2048 olmalıdır.');
  }
  const dek = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
    cipher.setAAD(BDR2_MAGIC);
    const ciphertext = Buffer.concat([cipher.update(rawBuf), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const wrappedDek = crypto.publicEncrypt(
      {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      dek
    );
    const lenBuf = Buffer.alloc(2);
    lenBuf.writeUInt16BE(wrappedDek.length, 0);
    return Buffer.concat([BDR2_MAGIC, lenBuf, wrappedDek, iv, authTag, ciphertext]);
  } finally {
    dek.fill(0);
  }
}

if (cmd === 'keygen') {
  const dirArg = args.find((a) => !a.startsWith('--'));
  const outDir = path.resolve(dirArg || 'keys');
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const privPath = path.join(outDir, 'budevir_rsa2048_private.pem');
  const pubPath = path.join(outDir, 'budevir_rsa2048_public.pem');

  if (fs.existsSync(privPath) && !args.includes('--force')) {
    console.error(`UYARI: ${privPath} zaten mevcut! Mevcut anahtarın üzerine yazmamak için durduruldu (üzerine yazmak için --force ekleyin).`);
    process.exit(1);
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  fs.writeFileSync(privPath, privateKey, { mode: 0o600 });
  fs.writeFileSync(pubPath, publicKey, { mode: 0o644 });

  const pubB64 = Buffer.from(publicKey, 'utf8').toString('base64');
  const privB64 = Buffer.from(privateKey, 'utf8').toString('base64');

  console.log('RSA-2048 anahtar çifti başarıyla üretildi:');
  console.log('  Private Key (GİZLİ TUT, GİTHUB A ATMA!):', privPath);
  console.log('  Public Key:', pubPath);
  console.log('');
  console.log('--- RADORE /var/www/mizan/deploy/.env İÇİNE EKLENECEK SATIRLAR ---');
  console.log(`VAULT_RSA_PUBLIC_KEY_B64=${pubB64}`);
  console.log(`VAULT_RSA_PRIVATE_KEY_B64=${privB64}`);
  process.exit(0);
}

if (cmd === 'decrypt-hex') {
  const [privArg, hexArg] = args;
  if (!privArg || !hexArg) {
    console.error('Kullanım: node scripts/rsa2048-vault.mjs decrypt-hex <private.pem> <hex>');
    process.exit(1);
  }
  const cleanHex = String(hexArg).trim().replace(/^\\x/i, '').replace(/^0x/i, '');
  if (!cleanHex || cleanHex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleanHex)) {
    console.error('HATA: Geçersiz hex biçimi (çift uzunlukta [0-9a-fA-F] bekleniyor).');
    process.exit(1);
  }
  const packed = Buffer.from(cleanHex, 'hex');
  const plainBuf = decryptBdr2Buffer(loadPemInput(privArg), packed);
  console.log(plainBuf.toString('utf8'));
  process.exit(0);
}

if (cmd === 'encrypt-file') {
  const [pubArg, inPath, outPath] = args;
  if (!pubArg || !inPath || !outPath) {
    console.error('Kullanım: node scripts/rsa2048-vault.mjs encrypt-file <public.pem|b64> <girdi> <cikti.bdr2>');
    process.exit(1);
  }
  const rawBuf = fs.readFileSync(inPath);
  const sealed = encryptBdr2Buffer(loadPemInput(pubArg), rawBuf);
  fs.writeFileSync(outPath, sealed, { mode: 0o600 });
  console.log(`RSA-2048 hibrit şifreleme tamamlandı: ${outPath} (${sealed.length} byte)`);
  process.exit(0);
}

if (cmd === 'decrypt-file') {
  const [privArg, inPath, outPath] = args;
  if (!privArg || !inPath || !outPath) {
    console.error('Kullanım: node scripts/rsa2048-vault.mjs decrypt-file <private.pem> <girdi.bdr2> <cikti>');
    process.exit(1);
  }
  const packed = fs.readFileSync(inPath);
  const plainBuf = decryptBdr2Buffer(loadPemInput(privArg), packed);
  fs.writeFileSync(outPath, plainBuf, { mode: 0o600 });
  console.log(`RSA-2048 şifre çözme tamamlandı: ${outPath} (${plainBuf.length} byte)`);
  process.exit(0);
}

console.log('BuDevir RSA-2048 Kasa Aracı');
console.log('Komutlar:');
console.log('  node scripts/rsa2048-vault.mjs keygen [klasor]');
console.log('  node scripts/rsa2048-vault.mjs decrypt-hex <private.pem> <hex>');
console.log('  node scripts/rsa2048-vault.mjs encrypt-file <public.pem|b64> <girdi> <cikti.bdr2>');
console.log('  node scripts/rsa2048-vault.mjs decrypt-file <private.pem> <girdi.bdr2> <cikti>');
process.exit(1);
