import crypto from "node:crypto";
import { PrismaClient, UserSystemRole, TenantRole, PitchType, DepositType } from "@prisma/client";

const prisma = new PrismaClient();

function createSeedPasswordHash(plainPassword: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(plainPassword, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 32 * 1024 * 1024,
  });
  return `$scrypt$ln=14,r=8,p=1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function seed() {
  console.log("🌱 Veritabanı Seed işlemi başlatılıyor...");
  const demoSeedPassword = process.env["SEED_DEMO_PASSWORD"] || "HaliSaha2026!";
  const demoPasswordHash = createSeedPasswordHash(demoSeedPassword);

  // 1. Platform Yöneticisi (Super Admin)
  const platformAdmin = await prisma.user.upsert({
    where: { email: "admin@halisaha.local" },
    update: {},
    create: {
      email: "admin@halisaha.local",
      phone: "+905000000001",
      fullName: "Platform Süper Yöneticisi",
      passwordHash: demoPasswordHash,
      systemRole: UserSystemRole.PLATFORM_ADMIN,
      isEmailVerified: true,
    },
  });
  console.log(`✓ Platform Yöneticisi hazır: ${platformAdmin.email}`);

  // 2. Örnek İşletme (Tenant)
  const tenant = await prisma.tenant.upsert({
    where: { slug: "kadikoy-spor" },
    update: {},
    create: {
      name: "Kadıköy Halı Saha & Spor Tesisleri",
      slug: "kadikoy-spor",
      description: "Kadıköy merkezde FIFA standartlarında açık ve kapalı halı saha kompleksleri.",
      contactEmail: "iletisim@kadikoyspor.com",
      contactPhone: "+902165550000",
      city: "İstanbul",
      district: "Kadıköy",
      address: "Caferağa Mah. Moda Cad. No: 12",
      depositType: DepositType.PERCENTAGE,
      depositValue: 30, // %30 kapora
      depositTimeLimitMinutes: 15, // 15 dakika ödeme süresi
      holdTimeLimitMinutes: 5, // 5 dakika seçim kilidi
      offerTimeLimitMinutes: 10, // Bekleme listesi teklif süresi 10 dk
      defaultSlotDurationMinutes: 60,
      defaultStartIntervalMinutes: 60,
      defaultBufferMinutes: 0,
      timezone: "Europe/Istanbul",
    },
  });
  console.log(`✓ İşletme hazır: ${tenant.name} (${tenant.id})`);

  // 3. İşletme Yöneticisi ve Personeli
  const ownerUser = await prisma.user.upsert({
    where: { email: "yonetici@kadikoyspor.com" },
    update: {},
    create: {
      email: "yonetici@kadikoyspor.com",
      phone: "+905551112233",
      fullName: "Kemal Yönetici",
      passwordHash: demoPasswordHash,
      systemRole: UserSystemRole.USER,
      isEmailVerified: true,
    },
  });

  await prisma.membership.upsert({
    where: {
      tenantId_userId: {
        tenantId: tenant.id,
        userId: ownerUser.id,
      },
    },
    update: {},
    create: {
      tenantId: tenant.id,
      userId: ownerUser.id,
      role: TenantRole.OWNER,
    },
  });

  const staffUser = await prisma.user.upsert({
    where: { email: "personel@kadikoyspor.com" },
    update: {},
    create: {
      email: "personel@kadikoyspor.com",
      phone: "+905552223344",
      fullName: "Mehmet Personel",
      passwordHash: demoPasswordHash,
      systemRole: UserSystemRole.USER,
      isEmailVerified: true,
    },
  });

  await prisma.membership.upsert({
    where: {
      tenantId_userId: {
        tenantId: tenant.id,
        userId: staffUser.id,
      },
    },
    update: {},
    create: {
      tenantId: tenant.id,
      userId: staffUser.id,
      role: TenantRole.STAFF,
    },
  });

  // 4. Müşteri (Takım Kaptanı)
  const customerUser = await prisma.user.upsert({
    where: { email: "kaptan@ornek.com" },
    update: {},
    create: {
      email: "kaptan@ornek.com",
      phone: "+905559998877",
      fullName: "Ahmet Kaptan",
      passwordHash: demoPasswordHash,
      systemRole: UserSystemRole.USER,
      isEmailVerified: true,
    },
  });
  console.log(`✓ Kullanıcılar hazır: Yönetici, Personel, Müşteri (${customerUser.fullName})`);

  // 5. Şube (idempotent: aynı isimde şube varsa güncelle, yoksa oluştur)
  const existingBranch = await prisma.branch.findFirst({
    where: { tenantId: tenant.id, name: "Moda Merkez Şubesi" },
  });
  const branch = existingBranch
    ? await prisma.branch.update({
        where: { id: existingBranch.id },
        data: {
          description: "Ücretsiz otopark, sıcak duş ve kafeterya imkanlı ana tesis.",
          city: "İstanbul",
          district: "Kadıköy",
          address: "Caferağa Mah. Moda Cad. No: 12",
          phone: "+902165550000",
          email: "moda@kadikoyspor.com",
          isActive: true,
        },
      })
    : await prisma.branch.create({
        data: {
          tenantId: tenant.id,
          name: "Moda Merkez Şubesi",
          description: "Ücretsiz otopark, sıcak duş ve kafeterya imkanlı ana tesis.",
          city: "İstanbul",
          district: "Kadıköy",
          address: "Caferağa Mah. Moda Cad. No: 12",
          phone: "+902165550000",
          email: "moda@kadikoyspor.com",
        },
      });

  // 6. Sahalar (idempotent)
  const existingPitch1 = await prisma.pitch.findFirst({
    where: { tenantId: tenant.id, branchId: branch.id, name: "Saha 1 (Açık Suni Çim)" },
  });
  const pitch1 = existingPitch1
    ? await prisma.pitch.update({
        where: { id: existingPitch1.id },
        data: {
          description: "7x7 maçlara uygun, yeni nesil monofilament suni çim açık saha.",
          dimensions: "30x50m",
          pitchType: PitchType.OUTDOOR_SYNTHETIC,
          capacity: 14,
          hasLighting: true,
          features: ["LED Aydınlatma", "Duş & Soyunma Odası", "Ücretsiz Otopark", "Kafeterya"],
          photoUrls: ["https://images.unsplash.com/photo-1529900748604-07564a03e7a6?w=800"],
        },
      })
    : await prisma.pitch.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: "Saha 1 (Açık Suni Çim)",
          description: "7x7 maçlara uygun, yeni nesil monofilament suni çim açık saha.",
          dimensions: "30x50m",
          pitchType: PitchType.OUTDOOR_SYNTHETIC,
          capacity: 14,
          hasLighting: true,
          features: ["LED Aydınlatma", "Duş & Soyunma Odası", "Ücretsiz Otopark", "Kafeterya"],
          photoUrls: ["https://images.unsplash.com/photo-1529900748604-07564a03e7a6?w=800"],
        },
      });

  const existingPitch2 = await prisma.pitch.findFirst({
    where: { tenantId: tenant.id, branchId: branch.id, name: "Saha 2 (Kapalı Suni Çim)" },
  });
  const pitch2 = existingPitch2
    ? await prisma.pitch.update({
        where: { id: existingPitch2.id },
        data: {
          description: "Dört mevsim yağıştan etkilenmeyen balon/çelik konstrüksiyon kapalı saha.",
          dimensions: "32x52m",
          pitchType: PitchType.INDOOR_SYNTHETIC,
          capacity: 16,
          hasLighting: true,
          features: ["Kapalı Çatı", "Isıtmalı Soyunma Odası", "Krampon Kiralama", "Skorbord"],
          photoUrls: ["https://images.unsplash.com/photo-1575361204480-aadea25e6e68?w=800"],
        },
      })
    : await prisma.pitch.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: "Saha 2 (Kapalı Suni Çim)",
          description: "Dört mevsim yağıştan etkilenmeyen balon/çelik konstrüksiyon kapalı saha.",
          dimensions: "32x52m",
          pitchType: PitchType.INDOOR_SYNTHETIC,
          capacity: 16,
          hasLighting: true,
          features: ["Kapalı Çatı", "Isıtmalı Soyunma Odası", "Krampon Kiralama", "Skorbord"],
          photoUrls: ["https://images.unsplash.com/photo-1575361204480-aadea25e6e68?w=800"],
        },
      });
  console.log(`✓ Şube ve 2 Saha hazır: ${pitch1.name}, ${pitch2.name}`);

  // 7. Çalışma Saatleri (Haftanın 7 günü: 12:00 - 05:00, idempotent yenileme)
  await prisma.openingHours.deleteMany({
    where: { tenantId: tenant.id, pitchId: null },
  });
  await prisma.openingHours.createMany({
    data: Array.from({ length: 7 }, (_, day) => ({
      tenantId: tenant.id,
      pitchId: null,
      dayOfWeek: day,
      openTime: "12:00",
      closeTime: "05:00",
      slotDurationMinutes: 60,
      startIntervalMinutes: 60,
      bufferDurationMinutes: 0,
      isClosed: false,
    })),
  });
  console.log("✓ 12:00 - 05:00 haftalık çalışma takvimi hazır.");

  // 8. Fiyatlandırma Kuralları (Kuruş cinsinden, idempotent yenileme)
  await prisma.priceRule.deleteMany({
    where: { tenantId: tenant.id, pitchId: null },
  });
  await prisma.priceRule.createMany({
    data: [
      {
        tenantId: tenant.id,
        pitchId: null,
        dayOfWeek: null,
        startHour: 12,
        endHour: 18,
        priceInCents: 150000,
        isNightTariff: false,
      },
      {
        tenantId: tenant.id,
        pitchId: null,
        dayOfWeek: null,
        startHour: 18,
        endHour: 5,
        priceInCents: 200000,
        isNightTariff: true,
      },
    ],
  });
  console.log("✓ Kuruş bazlı fiyat kuralları (1500.00 TL gündüz, 2000.00 TL gece) hazır.");
  console.log("✅ Seed işlemi başarıyla tamamlandı.");
}

if (process.env["NODE_ENV"] !== "test") {
  seed()
    .catch((e) => {
      console.error("Seed hatası:", e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
