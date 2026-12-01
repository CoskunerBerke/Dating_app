# BuDevir (`budevir.com`) — Güvenli ve Uyum Odaklı Tanışma Platformu

**BuDevir**, 6698 sayılı KVKK ve TCK 135–138 standartlarına uygun olarak **%100 Türkiye sınırları içinde (İstanbul Tier-III Veri Merkezi)** çalışacak şekilde mimarisi kurulmuş, SMS doğrulamalı, 9 soruluk kırmızı çizgi filtreli ve sıfır PDF kayıtlı e-Devlet adli sicil doğrulamalı tanışma uygulamasıdır.

## Mimari & Güvenlik
- **Ön Yüz:** React + TypeScript + Vite (doğrudan İstanbul Nginx TLS 1.3 üzerinden sunulur).
- **Arka Yüz (`server/index.mjs`):** Yalnızca `127.0.0.1:4000` üzerinde çalışan sıfır-framework Node.js 22 API.
- **Veritabanı (`database/turkiye_kvkk_schema.sql`):** Dış internete kapalı PostgreSQL 16 + `AES-256-GCM` sütun şifreleme + `Row-Level Security (RLS)` + değiştirilemez erişim/imha denetim logları.
- **Kurulum:** `deploy/TURKIYE_SUNUCU_KURULUM_REHBERI.md` & `deploy/install-turkiye-server.sh`.
