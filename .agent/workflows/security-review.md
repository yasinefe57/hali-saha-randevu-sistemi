# Güvenlik İnceleme İş Akışı

1. Değişen dosyaları ve veri akışını belirle.
2. Authentication, authorization ve tenant kapsamını kontrol et.
3. Girdi doğrulama, SQL/ORM kullanımı, XSS/CSRF ve dosya yükleme noktalarını incele.
4. Secret ve kişisel veri sızıntısı ihtimalini kontrol et.
5. Ödeme/webhook varsa imza doğrulama ve idempotency'yi kontrol et.
6. Rezervasyon varsa DB çakışma garantisini ve transaction sınırlarını kontrol et.
7. İlgili negatif testleri çalıştır.
8. Bulguları önem derecesine göre raporla; kritik/yüksek bulgu varsa yayına hazır olduğunu söyleme.
