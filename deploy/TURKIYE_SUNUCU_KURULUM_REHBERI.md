# MİZAN — %100 Türkiye İçi KVKK & TCK Uyumlu Sunucu Satın Alma ve Kurulum Rehberi

Bu rehber, **Vercel demosundan çıkıp** kullanıcıların tüm kişisel ve özel nitelikli verilerini **%100 Türkiye Cumhuriyeti sınırları içindeki (İstanbul / Ankara)** sunucularda, **TCK 135–138** ve **6698 sayılı KVKK m.6 & m.9** kurallarına uygun şekilde yayına alman için hazırlanmıştır.

---

## 1. İsimtescil'den Ne Almalısın, Ne Almamalısın?

| Hizmet | Almalı mısın? | Neden? |
| :--- | :--- | :--- |
| **Domain (.com.tr / .com)** | **EVET (İsimtescil'den al)** | Yerli kayıt kuruluşu, kolay DNS yönetimi. |
| **Paylaşımlı Web Hosting (cPanel)** | **HAYIR — KESİNLİKLE ALMA!** | Yüzlerce başka siteyle ortak sunucuda çalışır; Node.js API, izole PostgreSQL, KMS şifreleme ve KVKK 2018/10 izolasyonu yapılamaz. |
| **Ücretli Standart SSL** | **Gerek Yok (Başlangıçta alma)** | Sunucuda `Certbot (Let's Encrypt)` ile ücretsiz ve otomatik yenilenen TLS 1.3 SSL kuruyoruz. |
| **İzole Sunucu + Veritabanı** | **EVET (Aşağıdaki 2 seçenekten biri)** | Tüm trafik, API ve PostgreSQL Türkiye dışına 1 byte bile çıkmadan çalışır. |

---

## 2. Önerilen 2 Türkiye Sunucu & Veritabanı Mimarisi

### Seçenek A — En Kurumsal ve En Sağlam (Önerilen): **Huawei Cloud Türkiye (`tr-west-1` İstanbul)**
Büyüdüğünde başının hiç ağrımayacağı, KVKK 2018/10'un tüm maddelerini kutudan çıktığı gibi karşılayan yapı:
1. **Huawei Cloud ECS (İstanbul `tr-west-1`):** Ubuntu 24.04 LTS — `2 vCPU / 4 GB RAM` (veya `4 vCPU / 8 GB RAM`) -> Nginx (Statik Web Sitesi) + Mizan Node.js API burada çalışır.
2. **Huawei Cloud RDS for PostgreSQL 16 (İstanbul `tr-west-1`, Private VPC):** İnternete tamamen kapalı özel ağda yönetilen PostgreSQL veritabanı + otomatik şifreli günlük yedekleme.
3. **Huawei Cloud KMS (Key Management Service):** `VAULT_MASTER_KEY_HEX` anahtarını veritabanından ayrı donanımsal kasada tutar.
4. **Huawei Cloud WAF + Anti-DDoS + CTS:** Otomatik saldırı duvarı ve değiştirilemez erişim logları.

### Seçenek B — Bütçe Dostu Başlangıç (%100 Yerli VDS): **Radore (İstanbul) veya İsimtescil Türkiye VDS**
İlk yayında maliyeti düşük tutmak istersen:
1. **1 Adet Türkiye Lokasyonlu VDS (Ubuntu 24.04 LTS):** En az `4 vCPU / 8 GB RAM / 80 GB NVMe SSD`.
2. Bu sunucuda hazırladığımız `deploy/docker-compose.turkiye.yml` ile:
   - **PostgreSQL 16** yalnızca Docker'ın iç özel ağında çalışır (port `5432` internete 0 erişim!).
   - **Mizan API (`server/index.mjs`)** yalnızca `127.0.0.1:4000` portunda çalışır.
   - **Nginx (TLS 1.3)** doğrudan `dist/` web arayüzünü ve `/api/*` uçlarını HTTPS ile sunar.
3. Kullanıcı sayısı arttığında `DATABASE_URL`'i değiştirerek tek satırda Huawei Cloud RDS veya ayrı bir TR DB sunucusuna geçersin.

---

## 3. SMS & E-posta Sağlayıcıları (Yurt Dışına Çıkmadan!)
* **SMS OTP (Zorunlu):** BTK lisanslı Türkiye operatörü **Netgsm** (veya **İletiMerkezi**) kurumsal SMS hesabı aç. (`NETGSM_USERCODE`, `NETGSM_PASSWORD`, `NETGSM_MSGHEADER` bilgilerini sunucunun `.env` dosyasına gir.)
* **E-posta:** İsimtescil veya Türkiye lokasyonlu kurumsal mail sunucusu kullan (ABD tabanlı servislere kullanıcı e-postası aktarma).

---

## 4. Adım Adım Kurulum Komutları (Ubuntu 24.04 Türkiye Sunucusu)

### Adım 1 — İsimtescil DNS Ayarı
İsimtescil panelinde domainin DNS ayarlarına girip iki adet `A` kaydı ekle:
* `@` -> `SUNUCU_TURKIYE_IP_ADRESIN`
* `www` -> `SUNUCU_TURKIYE_IP_ADRESIN`

### Adım 2 — Sunucu Güvenlik Duvarı (UFW — Sadece SSH, 80, 443 Açık!)
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ufw nginx certbot python3-certbot-nginx docker.io docker-compose-v2 fail2ban

sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp     # (Kurulumdan sonra SSH'ı sadece kendi IP'ne veya VPN'e kısıtla)
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

### Adım 3 — Kriptografik Master Anahtarları Üret (256-bit CSPRNG)
```bash
# 1) Veritabanı AES-256-GCM Master Anahtarı:
openssl rand -hex 32

# 2) SMS OTP & Oturum HMAC-SHA256 Anahtarı:
openssl rand -hex 32

# 3) PostgreSQL Güçlü Parolası:
openssl rand -base64 24
```

### Adım 4 — Projeyi Çek, Arayüzü Derle ve Türkiye API + PostgreSQL'i Başlat
```bash
sudo mkdir -p /var/www/mizan
sudo chown -R $USER:$USER /var/www/mizan
git clone https://github.com/CoskunerBerke/Dating_app.git /var/www/mizan
cd /var/www/mizan

# Frontend statik arayüzü derle (dist/ klasörü oluşur)
npm ci && npm run build

# Sadece root/uygulama tarafından okunabilen .env dosyasını oluştur
cat << 'EOF' > /var/www/mizan/deploy/.env
POSTGRES_PASSWORD=BURAYA_URETTIGIN_GUCLU_DB_PAROLASI
ALLOWED_ORIGIN=https://SENIN_DOMAININ.com.tr
VAULT_MASTER_KEY_HEX=BURAYA_64_KARAKTER_AES_MASTER_KEY
SMS_HMAC_SECRET=BURAYA_64_KARAKTER_HMAC_SECRET
SMS_SANDBOX_MODE=false
NETGSM_USERCODE=NETGSM_KULLANICI_KODUN
NETGSM_PASSWORD=NETGSM_SIFREN
NETGSM_MSGHEADER=MIZAN
EOF
chmod 600 /var/www/mizan/deploy/.env

# PostgreSQL 16 + Şifreli API Sunucusunu başlat
cd /var/www/mizan/deploy
docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build
```

### Adım 5 — Sertleştirilmiş Nginx & Ücretsiz TLS 1.3 SSL Kurulumu
```bash
sudo cp /var/www/mizan/deploy/nginx-turkiye-kvkk.conf /etc/nginx/sites-available/mizan.conf
sudo sed -i 's/SENIN_DOMAININ.com.tr/GERCEK_DOMAININ.com.tr/g' /etc/nginx/sites-available/mizan.conf
sudo ln -sf /etc/nginx/sites-available/mizan.conf /etc/nginx/sites-enabled/mizan.conf
sudo rm -f /etc/nginx/sites-enabled/default

# Ücretsiz otomatik yenilenen TLS 1.3 SSL sertifikası al
sudo certbot --nginx -d GERCEK_DOMAININ.com.tr -d www.GERCEK_DOMAININ.com.tr
sudo nginx -t && sudo systemctl reload nginx
```

### Adım 6 — Sağlık Kontrolü
```bash
curl -s https://GERCEK_DOMAININ.com.tr/api/health
# Beklenen Çıktı:
# {"ok":true,"region":"TR-ISTANBUL-DC1","database":"connected","kvkkResidency":"TURKIYE"}
```
