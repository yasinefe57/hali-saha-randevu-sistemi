
 # Faz 3 — Kimlik doğrulama ve yetkilendirme

## Görevler
- [x] Müşteri için e-posta veya telefon doğrulamalı kayıt akışı.
- [x] Admin tarafından kullanıcı/çalışan daveti veya oluşturulması.
- [x] Güvenli giriş/çıkış, parola sıfırlama ve oturum yenileme.
- [x] Yönetici hesaplarında MFA.
- [x] Rol tabanlı yetkilendirme + her kaynağa erişimde sahiplik/tenant kontrolü.
- [x] Login, parola sıfırlama ve doğrulama uçlarında rate limit.
- [x] Hesap kilitleme yerine kontrollü gecikme ve kötüye kullanım koruması.
- [x] Oturum iptali, cihaz/oturum listesi ve güvenlik olayları.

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
