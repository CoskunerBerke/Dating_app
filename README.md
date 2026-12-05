# BuDevir (`budevir.com`) — Güvenli ve Uyum Odaklı Tanışma Platformu

**BuDevir**, 6698 sayılı KVKK ve TCK 135–138 standartlarına uygun olarak **%100 Türkiye sınırları içinde (İstanbul Tier-III Veri Merkezi)** çalışacak şekilde mimarisi kurulmuş, Türkiye içi SMTP TLS 6 haneli e-posta doğrulamalı, 9 soruluk kırmızı çizgi filtreli ve karşılıklı iletişim onaylı tanışma uygulamasıdır.

## Mimari & Güvenlik
- **Ön Yüz:** React + TypeScript + Vite (`@fontsource` yerel fontlarla sıfır yurt dışı kaynak çağrısı; doğrudan İstanbul Nginx TLS 1.3 üzerinden sunulur).
- **Arka Yüz (`server/index.mjs`):** Yalnızca `127.0.0.1:4000` üzerinde çalışan, read-only rootfs ve non-root (`node`) konteynerde koşan sıfır-framework Node.js 22 API. Oturumlar `HttpOnly; SameSite=Strict; Secure` çerezi ve kalıcı PostgreSQL iptal tablosuyla korunur.
- **Veritabanı (`database/turkiye_kvkk_schema.sql`):** Dış internete kapalı (`internal: true`) PostgreSQL 16 + `RSA-2048-OAEP-SHA256 + AES-256-GCM (BDR2)` hibrit sütun şifreleme + `Row-Level Security (RLS)` + `NOBYPASSRLS` çalışma rolü (`budevir_runtime`) + değiştirilemez erişim/imha denetim logları.
- **Kurulum & Canlı Güncelleme:** `deploy/TURKIYE_SUNUCU_KURULUM_REHBERI.md`, `deploy/install-turkiye-server.sh`, `deploy/update-budevir.sh`, `deploy/backup-turkiye-db.sh`.
- **0-TL Telegram X Taslak Asistanı:** `deploy/setup-x-autoposter.sh` & `scripts/x-autoposter/`.
