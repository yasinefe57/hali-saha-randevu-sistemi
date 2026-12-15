# Veritabanı Yedekleme, Geri Yükleme ve Migration Rollback Stratejisi — Faz 2

## 1. Amaç ve Kapsam
Bu belge, PostgreSQL veritabanının olağanüstü durumlarda veri kaybı olmadan kurtarılabilmesi (RPO < 5 dakika, RTO < 30 dakika), otomatik yedekleme düzeni ve hatalı migration senaryolarında güvenli geri alma (rollback) adımlarını tanımlar.

---

## 2. Otomatik Yedekleme Planı

### A. Günlük Tam Yedekleme (Full Logical Dump)
- **Araç:** `pg_dump`
- **Format:** Custom compressed binary (`-Fc`)
- **Sıklık:** Her gece saat 04:30 (işletmelerin kapanış saati olan 05:00 öncesi en düşük aktivite penceresi)
- **Komut Örneği:**
  ```bash
  pg_dump -h $DB_HOST -U $DB_USER -d $DB_NAME -Fc -f /backups/halisaha_backup_$(date +%Y%m%d_%H%M%S).dump
  ```
- **Saklama Politikası:**
  - Son 7 günün günlük yedekleri sıcak diskte saklanır.
  - Son 4 haftanın haftalık yedeği S3 uyumlu soğuk depolama kasasında (Glacier/Infrequent Access) saklanır.
  - Yedekler AES-256 ile şifrelenir.

### B. Sürekli Arşivleme ve Noktadan Kurtarma (WAL / PITR)
- Üretim ortamında PostgreSQL Write-Ahead Log (WAL) arşivleme aktiftir (`archive_mode = on`).
- Bu sayede herhangi bir veri bozulması anında 5 dakikadan daha az bir veri kaybıyla istenen saniyeye geri dönülebilir (Point-In-Time Recovery).

---

## 3. Geri Yükleme (Restore / Disaster Recovery) Prosedürü

1. **Uygulamayı Bakım Moduna Al:**
   API ve web trafiği kesilir, aktif transaction'ların bitmesi beklenir.
2. **Hedef Veritabanını Hazırla:**
   ```bash
   dropdb -h $DB_HOST -U $DB_USER halisaha_db
   createdb -h $DB_HOST -U $DB_USER halisaha_db
   ```
3. **Yedekten Geri Yükle:**
   ```bash
   pg_restore -h $DB_HOST -U $DB_USER -d halisaha_db -v /backups/halisaha_backup_YYYYMMDD.dump
   ```
4. **Bütünlük Kontrollerini Çalıştır:**
   - Tablo satır sayıları ve son işlem kayıtları doğrulanır.
   - `pg_isready` ve health-check uçları sorgulanır.
5. **Bakım Modunu Kapat:**
   Uygulama trafiğe açılır.

---

## 4. Migration ve Rollback (Geri Alma) Stratejisi

### Migration İlkeleri
1. **İleriye Dönük Uyumluluk (Expand and Contract):**
   - Kolon silme veya ad değiştirme işlemleri tek adımda yapılmaz.
   - Önce yeni kolon eklenir, çift yazma yapılır, eski kolon sonraki sürümde kaldırılır.
2. **Kilit (Lock) Süresini Minimize Etme:**
   - Büyük tablolarda indeks eklenirken `CREATE INDEX CONCURRENTLY` tercih edilir.
   - Tablo üzerinde uzun süreli exclusive lock alınmasını önlemek için yoğun maç saatlerinde migration çalıştırılmaz.

### Hatalı Migration Durumunda Rollback Prosedürü
1. Prisma migration durumunu incele:
   ```bash
   npx prisma migrate status
   ```
2. Eğer migration başarısız olduysa (`failed`), veritabanında migration tablosu temizlenir:
   ```bash
   npx prisma migrate resolve --rolled-back <migration_name>
   ```
3. Geri alma SQL scripti (`down.sql`) hazırlanarak çalıştırılır veya son temiz yedekten restore edilir.
4. Kod ve şema bir önceki kararlı commit'e döndürülür.

