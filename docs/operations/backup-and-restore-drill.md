# Yedekleme ve Geri Yükleme Tatbikatı

## 1. Yedekleme Politikası
- **Tam Yedek (Full Backup):** Her gece 05:30'da (kapanış sonrası) otomatik `pg_dump` / managed snapshot.
- **Artımlı Yedek (WAL / Point-in-Time Recovery):** 5 dakikalık RPO hedefiyle sürekli arşivleme.
- **Saklama Süresi:** Günlük yedekler 14 gün, haftalık yedekler 3 ay şifreli (AES-256) olarak saklanır.

## 2. Geri Yükleme Tatbikatı (Staging)
- Ayda en az 1 kez Staging ortamına son production yedeğinden geri yükleme tatbikatı yapılır.
- Tatbikat sonrası `health` endpoint'i, son rezervasyon kayıtları ve bütünlük kontrolleri doğrulanır.
