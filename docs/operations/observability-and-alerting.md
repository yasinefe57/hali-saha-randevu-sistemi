# Gözlemlenebilirlik (Log, Metrik, Tracing ve Alarm)

- **Yapısal Loglama:** JSON formatında `service`, `timestamp`, `level`, `message`, `traceId` ve `tenantId` alanları.
- **Sağlık Kontrolü:** `/api/health` endpoint'i veritabanı, Redis ve outbox durumunu raporlar.
- **Metrikler:** HTTP p95/p99 gecikme, 5xx hata oranı, aktif rezervasyon hold sayısı, outbox kuyruk derinliği.
- **Alarmlar:**
  - 5xx hata oranı > %1 (5 dakika boyunca) -> Acil bildirim.
  - `/api/health` başarısız -> Anında pager/Slack uyarısı.
  - Ödeme webhook hata oranı > %2 -> Finans/Operasyon uyarısı.
