"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

type AccountType = "CUSTOMER" | "OWNER";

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

export default function RegisterPage() {
  const [accountType, setAccountType] = useState<AccountType>("CUSTOMER");

  // Ortak yetkili / kullanıcı bilgileri
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [verificationChannel, setVerificationChannel] = useState<"EMAIL" | "PHONE">("EMAIL");
  const [kvkkConsent, setKvkkConsent] = useState(false);

  // İşletme hesabı bilgileri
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
  const [otpCode, setOtpCode] = useState("");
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
      const endpoint =
        accountType === "OWNER" ? "/api/auth/register-owner" : "/api/auth/register";

      const bodyPayload =
        accountType === "OWNER"
          ? {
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
            }
          : {
              fullName,
              email,
              phone,
              password,
              kvkkConsent,
              verificationChannel,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const payload = (await res.json()) as {
        data?: { userId?: string; tenantSlug?: string; message?: string };
        error?: { message?: string };
      };

      if (!res.ok || !payload.data?.userId) {
        setError(payload.error?.message ?? "Kayıt işlemi başarısız oldu.");
        return;
      }

      setRegisteredUserId(payload.data.userId);
      setCreatedTenantSlug(payload.data.tenantSlug ?? null);
      setMessage(payload.data.message ?? "Doğrulama kodu gönderildi.");
    } catch {
      setError("Sunucu bağlantı hatası. Veritabanı servisinin çalıştığından emin olun.");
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

      setMessage(
        accountType === "OWNER"
          ? "Yetkili hesabınız doğrulandı! İşletme başvurunuz Platform Yöneticisi tarafından onaylandığında (/yonetim/platform üzerinden) yönetim paneliniz (/yonetim/isletme) aktif olacaktır."
          : "Hesabınız doğrulandı! Giriş sayfasına geçebilirsiniz."
      );
    } catch {
      setError("Sunucu bağlantı hatası.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-wrapper" style={{ maxWidth: accountType === "OWNER" ? 640 : 500 }}>
      <div className="glass-card">
        <div className="section-eyebrow">
          {accountType === "OWNER" ? "Tesis & İşletme Başvurusu" : "Yeni Hesap"}
        </div>
        <h1 style={{ margin: "0 0 0.4rem", fontSize: "1.65rem" }}>
          {accountType === "OWNER" ? "İşletme Hesabı Oluştur" : "Müşteri Kaydı"}
        </h1>
        <p style={{ margin: "0 0 1.25rem", fontSize: "0.92rem", color: "var(--text-muted)" }}>
          {accountType === "OWNER"
            ? "Halı saha tesisinizi sisteme ekleyin; online rezervasyon, kapora, fiyat kuralı ve ekip yönetimini tek panelden yönetin."
            : "Hızlı saha rezervasyonu, bekleme listesi ve dijital makbuzlar için hemen üye ol."}
        </p>

        {!registeredUserId && (
          <div
            role="tablist"
            aria-label="Hesap Türü"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "0.5rem",
              marginBottom: "1.35rem",
              padding: "0.3rem",
              borderRadius: "var(--radius-md)",
              background: "rgba(15, 23, 42, 0.45)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={accountType === "CUSTOMER"}
              onClick={() => {
                setAccountType("CUSTOMER");
                setError(null);
              }}
              className={accountType === "CUSTOMER" ? "btn btn-primary" : "btn btn-ghost"}
              style={{ width: "100%", fontSize: "0.88rem" }}
            >
              Oyuncu / Müşteri
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={accountType === "OWNER"}
              onClick={() => {
                setAccountType("OWNER");
                setError(null);
              }}
              className={accountType === "OWNER" ? "btn btn-primary" : "btn btn-ghost"}
              style={{ width: "100%", fontSize: "0.88rem" }}
            >
              İşletme / Tesis Sahibi
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        {message && (
          <div role="status" className="alert-success">
            {message}
            {createdTenantSlug && (
              <div style={{ marginTop: "0.4rem", fontSize: "0.85rem", opacity: 0.9 }}>
                Tesis Kısa Adı: <strong>{createdTenantSlug}</strong>
              </div>
            )}
          </div>
        )}

        {!registeredUserId ? (
          <form onSubmit={handleRegister} className="form-stack">
            {accountType === "OWNER" && (
              <div
                style={{
                  padding: "0.95rem",
                  borderRadius: "var(--radius-md)",
                  border: "1px solid var(--border-subtle)",
                  background: "rgba(16, 185, 129, 0.05)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.85rem",
                }}
              >
                <div style={{ fontWeight: 700, fontSize: "0.92rem", color: "var(--accent-primary)" }}>
                  1. Resmi İşletme & Tesis Doğrulama Bilgileri
                </div>
                <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-muted)" }}>
                  Yetkisiz işletme açılışını önlemek için resmi vergi ve IBAN bilgileri zorunludur. Başvurular Platform Yöneticisi onayı sonrası aktif edilir.
                </p>

                <div className="form-field">
                  <label htmlFor="companyType" className="form-label">
                    İşletme Türü *
                  </label>
                  <select
                    id="companyType"
                    value={companyType}
                    onChange={(e) =>
                      setCompanyType(e.target.value as "INDIVIDUAL" | "CORPORATE" | "CLUB")
                    }
                    style={{ width: "100%" }}
                  >
                    <option value="INDIVIDUAL">Şahıs İşletmesi</option>
                    <option value="CORPORATE">Limited / Anonim Şirket</option>
                    <option value="CLUB">Spor Kulübü / Belediye Tesisi</option>
                  </select>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div className="form-field">
                    <label htmlFor="taxNumber" className="form-label">
                      Vergi No / T.C. Kimlik No *
                    </label>
                    <input
                      id="taxNumber"
                      type="text"
                      inputMode="numeric"
                      required
                      placeholder="10 veya 11 hane"
                      value={taxNumber}
                      onChange={(e) => setTaxNumber(e.target.value)}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="taxOffice" className="form-label">
                      Vergi Dairesi *
                    </label>
                    <input
                      id="taxOffice"
                      type="text"
                      required
                      placeholder="Örn: Kadıköy V.D."
                      value={taxOffice}
                      onChange={(e) => setTaxOffice(e.target.value)}
                      style={{ width: "100%" }}
                    />
                  </div>
                </div>

                <div className="form-field">
                  <label htmlFor="iban" className="form-label">
                    Tesis / Kapora IBAN Numarası *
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

                <div className="form-field">
                  <label htmlFor="businessName" className="form-label">
                    Tesis / İşletme Adı *
                  </label>
                  <input
                    id="businessName"
                    type="text"
                    required
                    placeholder="Örn: Kadıköy Arena Halı Saha"
                    value={businessName}
                    onChange={(e) => handleBusinessNameChange(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="businessSlug" className="form-label">
                    URL Kısa Adı (Otomatik oluşturulur)
                  </label>
                  <input
                    id="businessSlug"
                    type="text"
                    placeholder="kadikoy-arena-hali-saha"
                    value={businessSlug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setBusinessSlug(e.target.value.toLowerCase());
                    }}
                    style={{ width: "100%" }}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div className="form-field">
                    <label htmlFor="city" className="form-label">
                      İl *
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
                      İlçe *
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

                <div className="form-field">
                  <label htmlFor="address" className="form-label">
                    Açık Adres *
                  </label>
                  <input
                    id="address"
                    type="text"
                    required
                    placeholder="Mahalle, Cadde/Sokak, No"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div className="form-field">
                    <label htmlFor="contactPhone" className="form-label">
                      Tesis Telefonu (Opsiyonel)
                    </label>
                    <input
                      id="contactPhone"
                      type="tel"
                      placeholder="Boşsa yetkili telefonu"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="contactEmail" className="form-label">
                      Tesis E-postası (Opsiyonel)
                    </label>
                    <input
                      id="contactEmail"
                      type="email"
                      placeholder="Boşsa yetkili e-postası"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      style={{ width: "100%" }}
                    />
                  </div>
                </div>

                <div className="form-field">
                  <label htmlFor="description" className="form-label">
                    Kısa Açıklama / İmkanlar (Opsiyonel)
                  </label>
                  <input
                    id="description"
                    type="text"
                    placeholder="Otopark, duş, kafeterya, krampon kiralama..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>
              </div>
            )}

            {accountType === "OWNER" && (
              <div style={{ fontWeight: 700, fontSize: "0.92rem", color: "var(--accent-primary)", marginTop: "0.25rem" }}>
                2. Yetkili (OWNER) Hesap Bilgileri
              </div>
            )}

            <div className="form-field">
              <label htmlFor="fullName" className="form-label">
                {accountType === "OWNER" ? "Yetkili Ad Soyad *" : "Ad Soyad"}
              </label>
              <input
                id="fullName"
                type="text"
                required
                placeholder="Adınız Soyadınız"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="regEmail" className="form-label">
                {accountType === "OWNER" ? "Yetkili E-posta *" : "E-posta"}
              </label>
              <input
                id="regEmail"
                type="email"
                required
                placeholder="ornek@halisaha.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="phone" className="form-label">
                {accountType === "OWNER"
                  ? "Yetkili Cep Telefonu * (05XX XXX XX XX)"
                  : "Cep Telefonu (05XX XXX XX XX)"}
              </label>
              <input
                id="phone"
                type="tel"
                required
                placeholder="+905551112233"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="regPassword" className="form-label">
                Parola (En az 8 karakter, büyük/küçük harf ve rakam)
              </label>
              <input
                id="regPassword"
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="channel" className="form-label">
                Doğrulama Yöntemi
              </label>
              <select
                id="channel"
                value={verificationChannel}
                onChange={(e) => setVerificationChannel(e.target.value === "PHONE" ? "PHONE" : "EMAIL")}
                style={{ width: "100%" }}
              >
                <option value="EMAIL">E-posta ile Doğrula</option>
                <option value="PHONE">SMS / Telefon ile Doğrula</option>
              </select>
            </div>

            <label style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start", fontSize: "0.88rem", color: "var(--text-secondary)" }}>
              <input
                type="checkbox"
                checked={kvkkConsent}
                onChange={(e) => setKvkkConsent(e.target.checked)}
                required
                style={{ marginTop: "0.2rem" }}
              />
              <span>KVKK Aydınlatma Metnini okudum ve kişisel verilerimin işlenmesini onaylıyorum.</span>
            </label>

            <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: "100%", marginTop: "0.25rem" }}>
              {loading
                ? "Kaydediliyor..."
                : accountType === "OWNER"
                  ? "İşletme Hesabı Oluştur"
                  : "Kayıt Ol"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="form-stack">
            <div className="form-field">
              <label htmlFor="otp" className="form-label">
                6 Haneli Doğrulama Kodu
              </label>
              <input
                id="otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                style={{ width: "100%", letterSpacing: 6, textAlign: "center", fontSize: "1.1rem" }}
              />
            </div>
            <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: "100%" }}>
              {loading ? "Onaylanıyor..." : "Hesabı Doğrula"}
            </button>
          </form>
        )}

        <p style={{ marginTop: "1.35rem", marginBottom: 0, fontSize: "0.9rem", textAlign: "center", color: "var(--text-muted)" }}>
          Zaten üye misiniz? <Link href="/giris">Giriş Yap</Link>
        </p>
      </div>
    </main>
  );
}
