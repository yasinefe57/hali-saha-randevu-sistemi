# Faz 11 — Güvenlik ve KVKK

## Uygulama güvenliği
- [ ] OWASP Top 10/ASVS kontrol listesi.
- [ ] TLS zorunluluğu, güvenli cookie ve güvenlik header'ları.
- [ ] CSRF, XSS, SQL injection, SSRF, path traversal ve dosya yükleme önlemleri.
- [ ] Her istekte authentication + authorization + tenant scope.
- [ ] Rate limit, bot/spam ve hesap ele geçirme önlemleri.
- [ ] Admin MFA ve hassas işlemde yeniden doğrulama.
- [ ] Secret manager; production sırlarını kaynak kodda veya logda tutma.
- [ ] Bağımlılık/container/SAST taramaları.
- [ ] Audit log ve anormal aktivite alarmı.
- [ ] Sızma testi ve açık kapatma süreci.

## KVKK ve ödeme
- [ ] Veri envanteri ve veri minimizasyonu.
- [ ] Aydınlatma metni, gerekli izinler ve saklama/imha politikası.
- [ ] Kullanıcı erişim/düzeltme/silme talepleri için süreç.
- [ ] Loglarda gereksiz kişisel veri, parola, token veya kart verisi tutmama.
- [ ] Ödeme kartı verisini uygulamada saklamama; PCI kapsamını sağlayıcı çözümüyle azaltma.
- [ ] Hukuki metinleri Türkiye mevzuatına hâkim uzmanla doğrulama.

**Kabul kriteri:** Kritik/yüksek güvenlik bulgusu açıkken canlıya çıkış yapılmaz.
