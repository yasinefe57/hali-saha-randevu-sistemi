"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

function slugifyTurkish(value: string): string {
  return value
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

export default function BusinessRegisterPage() {
  // Yetkili bilgileri
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [verificationChannel, setVerificationChannel] = useState<"EMAIL" | "PHONE">("EMAIL");
  const [kvkkConsent, setKvkkConsent] = useState(false);

  // İşletme bilgileri
  const [businessName, setBusinessName] = useState("");
  const [businessSlug, setBusinessSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [companyType, setCompanyType] = useState<"INDIVIDUAL" | "CORPORATE" | "CLUB">("INDIVIDUAL");
  const [taxNumber, setTaxNumber] = useState("");
  const [taxOffice, setTaxOffice] = useState("");
  const [iban, setIban] = useState("");
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [address, setAddress] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [description, setDescription] = useState("");

  const [registeredUserId, setRegisteredUserId] = useState<string | null>(null);
  const [createdTenantSlug, setCreatedTenantSlug] = useState<string | null>(null);
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function handleBusinessNameChange(val: string) {
    setBusinessName(val);
    if (!slugEdited) {
      setBusinessSlug(slugifyTurkish(val));
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await fetch("/api/auth/register-owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          kvkkConsent,
          verificationChannel,
          businessName,
          ...(businessSlug.trim() ? { businessSlug: businessSlug.trim() } : {}),
          companyType,
          taxNumber,
          taxOffice,
          iban,
          city,
          district,
          address,
          ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
          ...(contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
        }),
      });
      const payload = (await res.json()) as {
        data?: { userId?: string; tenantSlug?: string; devOtpCode?: string; message?: string };
        error?: { message?: string };
      };

      if (!res.ok || !payload.data?.userId) {
        setError(payload.error?.message ?? "İşletme kaydı başarısız oldu.");
        return;
      }

      setRegisteredUserId(payload.data.userId);
      setCreatedTenantSlug(payload.data.tenantSlug ?? null);
      if (payload.data.devOtpCode) {
        setDevOtpCode(payload.data.devOtpCode);
        setOtpCode(payload.data.devOtpCode);
      }
      setMessage(payload.data.message ?? "Doğrulama kodu gönderildi.");
    } catch {
      setError("Sunucu bağlantı hatası. Lütfen tekrar deneyin.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    if (!registeredUserId) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: registeredUserId,
          channel: verificationChannel,
          code: otpCode,
        }),
      });
      const payload = (await res.json()) as { error?: { message?: string } };

      if (!res.ok) {
        setError(payload.error?.message ?? "Doğrulama başarısız.");
        return;
      }

      setVerified(true);
      setMessage(
        "İşletme hesabınız doğrulandı! Şimdi İşletme Girişi yaparak panelinizi ve sahalarınızı yönetebilirsiniz."
      );
    } catch {
      setError("Doğrulama sırasında bağlantı hatası oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-wrapper">
      <div className="glass-card" style={{ maxWidth: 660 }}>
        <div className="section-eyebrow">İşletme &amp; Tesis Başvurusu</div>
        <h1 style={{ margin: "0 0 0.4rem", fontSize: "1.65rem" }}>Yeni İşletme Hesabı Oluştur</h1>
        <p style={{ margin: "0 0 1.35rem", fontSize: "0.92rem", color: "var(--text-muted)" }}>
          Halı saha tesisinizi sisteme kaydedin, şubelerinizi ve sahalarınızı ekleyip online rezervasyon almaya başlayın.
        </p>

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        {message && (
          <div role="status" className="alert-success">
            {message}
            {createdTenantSlug && (
              <div style={{ marginTop: "0.35rem", fontSize: "0.85rem" }}>
                Tesis URL kısa adı: <strong>/sahalar/{createdTenantSlug}</strong>
              </div>
            )}
          </div>
        )}

        {!registeredUserId ? (
          <form onSubmit={handleRegister} className="form-stack">
            <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <div className="form-field">
                <label htmlFor="owner-fullName" className="form-label">
                  Yetkili Ad Soyad
                </label>
                <input
                  id="owner-fullName"
                  type="text"
                  required
                  minLength={2}
                  placeholder="Kemal Demir"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="owner-phone" className="form-label">
                  Yetkili Telefon (TR)
                </label>
                <input
                  id="owner-phone"
                  type="tel"
                  required
                  placeholder="05551234567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            </div>

            <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <div className="form-field">
                <label htmlFor="owner-email" className="form-label">
                  Yetkili E-posta
                </label>
                <input
                  id="owner-email"
                  type="email"
                  required
                  placeholder="yonetici@tesisiniz.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="owner-password" className="form-label">
                  Parola (En az 8 karakter)
                </label>
                <input
                  id="owner-password"
                  type="password"
                  required
                  minLength={8}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            </div>

            <div
              style={{
                borderTop: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                paddingTop: "1rem",
                marginTop: "0.25rem",
              }}
            >
              <div className="section-eyebrow" style={{ marginBottom: "0.75rem" }}>
                Tesis &amp; Vergi Bilgileri
              </div>

              <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                <div className="form-field">
                  <label htmlFor="businessName" className="form-label">
                    İşletme / Tesis Adı
                  </label>
                  <input
                    id="businessName"
                    type="text"
                    required
                    minLength={2}
                    placeholder="Yıldız Halı Saha Spor Kompleksi"
                    value={businessName}
                    onChange={(e) => handleBusinessNameChange(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="businessSlug" className="form-label">
                    URL Kısa Adı
                  </label>
                  <input
                    id="businessSlug"
                    type="text"
                    placeholder="yildiz-hali-saha"
                    value={businessSlug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setBusinessSlug(e.target.value);
                    }}
                    style={{ width: "100%" }}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", marginTop: "0.75rem" }}>
                <div className="form-field">
                  <label htmlFor="companyType" className="form-label">
                    Şirket Türü
                  </label>
                  <select
                    id="companyType"
                    value={companyType}
                    onChange={(e) => setCompanyType(e.target.value as "INDIVIDUAL" | "CORPORATE" | "CLUB")}
                    style={{ width: "100%" }}
                  >
                    <option value="INDIVIDUAL">Şahıs İşletmesi</option>
                    <option value="CORPORATE">Şirket (Ltd / A.Ş.)</option>
                    <option value="CLUB">Spor Kulübü / Belediye</option>
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="taxNumber" className="form-label">
                    VKN / TCKN
                  </label>
                  <input
                    id="taxNumber"
                    type="text"
                    required
                    minLength={10}
                    maxLength={11}
                    placeholder="1234567890"
                    value={taxNumber}
                    onChange={(e) => setTaxNumber(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="taxOffice" className="form-label">
                    Vergi Dairesi
                  </label>
                  <input
                    id="taxOffice"
                    type="text"
                    required
                    placeholder="Kadıköy"
                    value={taxOffice}
                    onChange={(e) => setTaxOffice(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>
              </div>

              <div className="form-field" style={{ marginTop: "0.75rem" }}>
                <label htmlFor="iban" className="form-label">
                  Kapora / Ödeme IBAN
                </label>
                <input
                  id="iban"
                  type="text"
                  required
                  placeholder="TR00 0000 0000 0000 0000 0000 00"
                  value={iban}
                  onChange={(e) => setIban(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>

              <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", marginTop: "0.75rem" }}>
                <div className="form-field">
                  <label htmlFor="city" className="form-label">
                    İl
                  </label>
                  <input
                    id="city"
                    type="text"
                    required
                    placeholder="İstanbul"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="district" className="form-label">
                    İlçe
                  </label>
                  <input
                    id="district"
                    type="text"
                    required
                    placeholder="Kadıköy"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>
              </div>

              <div className="form-field" style={{ marginTop: "0.75rem" }}>
                <label htmlFor="address" className="form-label">
                  Açık Adres
                </label>
                <input
                  id="address"
                  type="text"
                  required
                  placeholder="Mahalle, Cadde, No"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>

              <div style={{ display: "grid", gap: "0.85rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", marginTop: "0.75rem" }}>
                <div className="form-field">
                  <label htmlFor="contactPhone" className="form-label">
                    Tesis İletişim Telefonu (Opsiyonel)
                  </label>
                  <input
                    id="contactPhone"
                    type="tel"
                    placeholder="02165550000"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="contactEmail" className="form-label">
                    Tesis İletişim E-postası (Opsiyonel)
                  </label>
                  <input
                    id="contactEmail"
                    type="email"
                    placeholder="iletisim@tesisiniz.com"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>
              </div>

              <div className="form-field" style={{ marginTop: "0.75rem" }}>
                <label htmlFor="description" className="form-label">
                  Tesis Açıklaması (Opsiyonel)
                </label>
                <textarea
                  id="description"
                  rows={2}
                  placeholder="Duş, otopark, kafeterya, kapalı/açık saha özellikleri..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="owner-channel" className="form-label">
                Doğrulama Kanalı
              </label>
              <select
                id="owner-channel"
                value={verificationChannel}
                onChange={(e) => setVerificationChannel(e.target.value as "EMAIL" | "PHONE")}
                style={{ width: "100%" }}
              >
                <option value="EMAIL">E-posta ile doğrula</option>
                <option value="PHONE">SMS (Telefon) ile doğrula</option>
              </select>
            </div>

            <label style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", fontSize: "0.86rem", color: "var(--text-muted)" }}>
              <input
                type="checkbox"
                checked={kvkkConsent}
                onChange={(e) => setKvkkConsent(e.target.checked)}
                required
                style={{ marginTop: "0.2rem" }}
              />
              <span>KVKK Aydınlatma Metni ve İşletme Üyelik Sözleşmesi&apos;ni onaylıyorum.</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ width: "100%", marginTop: "0.25rem" }}
            >
              {loading ? "İşletme oluşturuluyor..." : "Yeni İşletme Hesabı Oluştur"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="form-stack">
            {devOtpCode && (
              <div className="alert-success" style={{ fontSize: "0.86rem" }}>
                Geliştirme modu doğrulama kodunuz: <strong>{devOtpCode}</strong>
              </div>
            )}

            {!verified && (
              <>
                <div className="form-field">
                  <label htmlFor="owner-otpCode" className="form-label">
                    6 Haneli Doğrulama Kodu
                  </label>
                  <input
                    id="owner-otpCode"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    placeholder="123456"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    style={{ width: "100%", letterSpacing: 6, textAlign: "center", fontSize: "1.1rem" }}
                  />
                </div>

                <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: "100%" }}>
                  {loading ? "Doğrulanıyor..." : "Kodu Onayla"}
                </button>
              </>
            )}

            <Link href="/isletme/giris" className="btn btn-primary" style={{ width: "100%", textAlign: "center" }}>
              İşletme Girişine Git
            </Link>
          </form>
        )}

        <p style={{ marginTop: "1.25rem", marginBottom: 0, fontSize: "0.9rem", textAlign: "center", color: "var(--text-muted)" }}>
          Zaten işletme hesabınız var mı? <Link href="/isletme/giris">İşletme Girişi Yap</Link>
        </p>

        <div
          style={{
            marginTop: "1.25rem",
            paddingTop: "1rem",
            borderTop: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
            textAlign: "center",
            fontSize: "0.85rem",
            color: "var(--text-muted)",
          }}
        >
          <span>Oyuncu olarak saha mı arayacaksınız? </span>
          <Link href="/giris">Müşteri Girişi</Link>
          {" · "}
          <Link href="/kayit">Müşteri Üye Ol</Link>
        </div>
      </div>
    </main>
  );
}
