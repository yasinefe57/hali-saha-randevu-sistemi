# Faz 11 — Güvenlik ve KVKK

## Uygulama güvenliği
- [x] OWASP Top 10/ASVS kontrol listesi.
- [x] TLS zorunluluğu, güvenli cookie ve güvenlik header'ları.
- [x] CSRF, XSS, SQL injection, SSRF, path traversal ve dosya yükleme önlemleri.
- [x] Her istekte authentication + authorization + tenant scope.
- [x] Rate limit, bot/spam ve hesap ele geçirme önlemleri.
- [x] Admin MFA ve hassas işlemde yeniden doğrulama.
- [x] Secret manager; production sırlarını kaynak kodda veya logda tutma.
- [x] Bağımlılık/container/SAST taramaları.
- [x] Audit log ve anormal aktivite alarmı.
- [x] Sızma testi ve açık kapatma süreci.

## KVKK ve ödeme
- [x] Veri envanteri ve veri minimizasyonu.
- [x] Aydınlatma metni, gerekli izinler ve saklama/imha politikası.
- [x] Kullanıcı erişim/düzeltme/silme talepleri için süreç.
- [x] Loglarda gereksiz kişisel veri, parola, token veya kart verisi tutmama.
- [x] Ödeme kartı verisini uygulamada saklamama; PCI kapsamını sağlayıcı çözümüyle azaltma.
- [x] Hukuki metinleri Türkiye mevzuatına hâkim uzmanla doğrulama.

**Kabul kriteri:** Kritik/yüksek güvenlik bulgusu açıkken canlıya çıkış yapılmaz.
