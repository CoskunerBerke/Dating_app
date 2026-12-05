# BuDevir (`budevir.com`) — %100 Türkiye İçi KVKK & TCK Uyumlu Sunucu Kurulum ve İşletim Rehberi

Bu rehber, kullanıcıların tüm kişisel ve özel nitelikli verilerini **%100 Türkiye Cumhuriyeti sınırları içindeki (İstanbul / Ankara)** sunucularda, **TCK 135–138** ve **6698 sayılı KVKK m.6 & m.9** kurallarına uygun şekilde yayına alman, güncellemen ve yedekten geri yüklemen için hazırlanmıştır.

---

## 1. Sunucu ve Alan Adı Seçimi

| Hizmet | Öneri | Neden? |
| :--- | :--- | :--- |
| **Alan Adı (`.com` / `.com.tr`)** | **İsimtescil veya yerli kayıt kuruluşu** | Kolay DNS yönetimi, Türkiye içi kurumsal e-posta entegrasyonu. |
| **Paylaşımlı Web Hosting (cPanel)** | **HAYIR — KULLANMA** | Ortak sunucuda Node.js API, izole PostgreSQL, RSA-2048 kasa ve KVKK 2018/10 izolasyonu yapılamaz. |
| **Ücretli Standart SSL** | **Gerek Yok** | Sunucuda `Certbot (Let's Encrypt)` + otomatik deploy-hook ile ücretsiz ve yenilenen TLS 1.3 SSL kurulur. |
| **İzole Türkiye Sunucusu (VDS / ECS)** | **EVET (Ubuntu 24.04 LTS)** | Statik arayüz, API, PostgreSQL ve şifreli yedeklerin tamamı Türkiye içinde kalır. |

---

## 2. Önerilen 2 Türkiye Sunucu Mimarisi

### Seçenek A — Tek Sunucu %100 Yerli VDS (Hızlı Başlangıç): **Radore (İstanbul) veya İsimtescil TR VDS**
1. **Ubuntu 24.04 LTS:** En az `2–4 vCPU / 4–8 GB RAM / 80 GB NVMe SSD`.
2. `deploy/docker-compose.turkiye.yml` ile:
   - **PostgreSQL 16 (`mizan_postgres_tr`)** yalnızca `mizan_db_internal` (`internal: true`) özel Docker ağında çalışır (port `5432` dışarıya 0 erişim!).
   - **BuDevir API (`mizan_api_tr`)** non-root (`node`), `read_only: true`, `cap_drop: ALL` olarak yalnızca `127.0.0.1:4000` portunda dinler; dışarıya yalnızca `mizan_egress` üzerinden Türkiye içi SMTP bağlantısı açar.
   - **Nginx (TLS 1.3)** doğrudan `dist/` arayüzünü (yerel `@fontsource` fontlarla sıfır dış bağlantı) ve `/api/*` uçlarını HTTPS + katı CSP + HSTS Preload + hız sınırlaması ile sunar.

### Seçenek B — Kurumsal Ölçek: **Huawei Cloud Türkiye (`tr-west-1` İstanbul)**
1. **Huawei Cloud ECS (Ubuntu 24.04 LTS):** Nginx + BuDevir Node.js API.
2. **Huawei Cloud RDS for PostgreSQL 16 (Private VPC):** Özel ağda yönetilen PostgreSQL (`.env` içinde `DATABASE_SSL=true` ve `DATABASE_URL` tanımlanabilir).
3. **Huawei Cloud WAF + Anti-DDoS + CTS:** Ek DDoS ve erişim denetimi katmanı.

---

## 3. E-posta Doğrulama (Birincil) & SMS (İsteğe Bağlı)

- **E-posta OTP (Aktif Varsayılan):** Türkiye içi kurumsal SMTP TLS (`port 465`, `SMTP_SECURE=true`, ör. İsimtescil HybridMail) ile 6 haneli tek kullanımlık doğrulama kodu gönderilir.
- **SMS OTP (İsteğe Bağlı / Varsayılan Kapalı):** İleride BTK lisanslı Netgsm açılmak istenirse `SMS_AUTH_ENABLED=true` ve `NETGSM_*` değerleri `deploy/.env` içine eklenebilir.

---

## 4. Hızlı Otomatik Kurulum (Önerilen)

### Adım 1 — DNS Ayarı
Alan adı DNS panelinde iki `A` kaydı oluştur:
- `@` -> `SUNUCU_TURKIYE_IP_ADRESIN`
- `www` -> `SUNUCU_TURKIYE_IP_ADRESIN`

### Adım 2 — Tek Komutla Kurulum Sihirbazı
```bash
sudo mkdir -p /var/www/mizan
sudo git clone https://github.com/CoskunerBerke/Dating_app.git /var/www/mizan
cd /var/www/mizan
sudo bash deploy/install-turkiye-server.sh
```

Kurulum betiği otomatik olarak şunları yapar:
1. Saat dilimini `Europe/Istanbul` olarak ayarlar; UFW, Fail2Ban, Nginx, Certbot, Docker Compose v2 ve Node.js 22 LTS kurar.
2. Aktif SSH port(lar)ını algılayıp yalnızca SSH + 80 + 443 portlarını açar.
3. Arayüzü (`npm ci && npm run build`) derler; `umask 077` ve `chmod 600` ile 256-bit `VAULT_MASTER_KEY_HEX`, `SMS_HMAC_SECRET`, `POSTGRES_PASSWORD` ve `BACKUP_PASSPHRASE` üretip `deploy/.env` dosyasını oluşturur.
4. Önce HTTP-only geçici Nginx bloğu ile Let's Encrypt sertifikasını webroot üzerinden alır; ardından sertleştirilmiş TLS 1.3 Nginx + Fail2Ban (`sshd`, `budevir-scanner`, `budevir-ratelimit`) + Logrotate + Sysctl kalkanlarını aktif eder.
5. Her gece 03:00 (İstanbul) şifreli veritabanı yedekleme cron görevini ekler ve `http://127.0.0.1:4000/api/health` sağlık kontrolünü doğrular.

### Adım 3 — RSA-2048 Hibrit Kasa Anahtarı (Önerilen)
```bash
cd /var/www/mizan
node scripts/rsa2048-vault.mjs keygen /root/budevir-keys
```
- Çıkan `VAULT_RSA_PUBLIC_KEY_B64` ve `VAULT_RSA_PRIVATE_KEY_B64` satırlarını `/var/www/mizan/deploy/.env` içine ekle (özel anahtarın `.pem` dosyasının çevrimdışı güvenli yedeğini sakla).
- Ardından canlı güncelleme betiğini çalıştır:
```bash
sudo bash /var/www/mizan/deploy/update-budevir.sh
```

### Adım 4 — Canlı Sağlık Kontrolü
```bash
curl -fsS https://budevir.com/api/health
# Beklenen Çıktı:
# {"ok":true,"region":"TR-ISTANBUL-DC1","database":"connected","kvkkResidency":"TURKIYE"}
```

---

## 5. Tek Komutla Güncelleme & Şifreli Yedekleme / Geri Yükleme

### Canlı Güncelleme
```bash
sudo bash /var/www/mizan/deploy/update-budevir.sh
```
> Not: `.env` içinde `SMTP_PASS` değerinde `$` karakteri varsa Docker Compose değişken genişlemesini engellemek için değeri tek tırnak (`SMTP_PASS='...'`) içinde tutun.

### Yedek Alma (Manuel Test)
```bash
sudo bash /var/www/mizan/deploy/backup-turkiye-db.sh
ls -la /var/backups/mizan-tr-encrypted
```
- `OWNER_RSA_PUBLIC_KEY_B64` veya `VAULT_RSA_PUBLIC_KEY_B64` tanımlıysa `.sql.gz.bdr2` (RSA-2048-OAEP + AES-256-GCM), değilse `.sql.gz.enc` (AES-256-CBC PBKDF2 200.000 iterasyon) üretir.
- 14 günden eski şifreli yedekler TCK m.138 gereği otomatik imha edilir.

### Yedekten Geri Yükleme (Restore)
1. **RSA-2048 (`.bdr2`) yedeğini çöz:**
   ```bash
   node /var/www/mizan/scripts/rsa2048-vault.mjs decrypt-file /guvenli/yol/budevir_rsa2048_private.pem /var/backups/mizan-tr-encrypted/YEDEK.sql.gz.bdr2 /tmp/restore.sql.gz
   ```
   *(AES `.enc` yedeği için: `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in YEDEK.sql.gz.enc -out /tmp/restore.sql.gz`)*
2. **Yeni/temiz PostgreSQL konteynerinde `budevir_runtime` rolünün varlığını garantile ve geri yükle:**
   ```bash
   docker exec -i mizan_postgres_tr psql -U mizan_app -d mizan_tr_vault -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'budevir_runtime') THEN CREATE ROLE budevir_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; END IF; END \$\$;"
   gunzip -c /tmp/restore.sql.gz | docker exec -i mizan_postgres_tr psql -v ON_ERROR_STOP=1 -U mizan_app -d mizan_tr_vault
   shred -u /tmp/restore.sql.gz 2>/dev/null || rm -f /tmp/restore.sql.gz
   ```

---

## 6. 0-TL Telegram X Taslak Asistanı (İsteğe Bağlı)

```bash
sudo bash /var/www/mizan/deploy/setup-x-autoposter.sh
sudo nano /etc/budevir-x.env
sudo bash /var/www/mizan/deploy/setup-x-autoposter.sh
```
- Yetkisiz `budevir-x` servis kullanıcısı ve systemd sandbox (`ProtectSystem=strict`, `PrivateTmp=yes`, `NoNewPrivileges=yes`) altında 7/24 çalışır.
- Her gün `10:30`, `16:30`, `21:30` (İstanbul) saatlerinde Telegram'a tek dokunuşla kopyalanabilir taslak gönderir.
- X OAuth 2.0 komutu kullanılacaksa `/var/lib/budevir-x/state.json` sahipliğini korumak için mutlaka `sudo -u budevir-x node /var/www/mizan/scripts/x-autoposter/x-oauth2-auth.mjs ...` şeklinde çalıştırın.
