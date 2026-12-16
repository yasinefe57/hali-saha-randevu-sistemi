# Otomatik Migration ve Rollback Planı

## 1. Otomatik Migration Akışı
1. CI/CD hattı yeni sürümü dağıtmadan önce `prisma migrate deploy` (veya eşdeğer migration komutu) çalıştırır.
2. Yalnızca geriye dönük uyumlu (expand-and-contract) şema değişiklikleri otomatik uygulanır.
3. Yıkıcı değişiklikler (kolon silme/yeniden adlandırma) iki aşamalı deploy ile yapılır.

## 2. Güvenli Geri Dönüş (Rollback) Planı
- **Uygulama Rollback:** Önceki kararlı container imajına / release etiketine anında dönüş yapılır.
- **Veritabanı Rollback:** Migration öncesi alınan otomatik snapshot üzerinden geri dönüş veya ters migration scripti uygulanır.
- **Feature Flag Kapatma:** Yeni özellik kaynaklı hata varsa kod geri almadan ilgili flag `enabled: false` yapılır.
