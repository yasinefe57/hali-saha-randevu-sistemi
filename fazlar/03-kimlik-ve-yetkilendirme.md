# Faz 3 — Kimlik doğrulama ve yetkilendirme

## Görevler
- [ ] Müşteri için e-posta veya telefon doğrulamalı kayıt akışı.
- [ ] Admin tarafından kullanıcı/çalışan daveti veya oluşturulması.
- [ ] Güvenli giriş/çıkış, parola sıfırlama ve oturum yenileme.
- [ ] Yönetici hesaplarında MFA.
- [ ] Rol tabanlı yetkilendirme + her kaynağa erişimde sahiplik/tenant kontrolü.
- [ ] Login, parola sıfırlama ve doğrulama uçlarında rate limit.
- [ ] Hesap kilitleme yerine kontrollü gecikme ve kötüye kullanım koruması.
- [ ] Oturum iptali, cihaz/oturum listesi ve güvenlik olayları.

## Güvenlik notları
- Parolayı düz metin veya geri çözülebilir şifreleme ile saklama.
- Güvenilir, güncel parola hash algoritması kullan (Argon2id tercih edilebilir).
- Session cookie için `HttpOnly`, `Secure`, uygun `SameSite` ayarları yap.
- Admin işlemlerinde yeniden doğrulama veya MFA iste.
- Yetki kontrolünü yalnızca menüleri gizleyerek yapma; her API isteğinde doğrula.

## Kabul kriterleri
- Müşteri işletme admin endpoint'lerine erişemiyor.
- İşletme A yöneticisi İşletme B verisini okuyamıyor/değiştiremiyor.
- Parola sıfırlama token'ı tek kullanımlık ve süreli.
