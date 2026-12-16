# Ortam Ayrımı (Dev / Staging / Production)

| Ortam | Amaç | Veritabanı | Ödeme Sağlayıcı | Log Seviyesi |
| :--- | :--- | :--- | :--- | :--- |
| **Development** | Yerel geliştirme | Docker PostgreSQL (`localhost`) | Sandbox / Mock | `debug` |
| **Staging** | Yayın öncesi kabul ve tatbikat | İzole Staging PostgreSQL | Sandbox | `info` |
| **Production** | Canlı müşteri ve saha trafiği | Yönetilen HA PostgreSQL | Canlı (Live) | `warn` / `info` |

- Her ortamda `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, `PAYMENT_WEBHOOK_SECRET` ayrı secret manager veya `.env` üzerinden izole edilir.
- Staging ve Production arasında veri/kimlik paylaşımı yapılmaz.
