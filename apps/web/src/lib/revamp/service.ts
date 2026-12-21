import type {
  CreateMvpVoteInput,
  CreatePlayerListingInput,
  FlashDeal,
  MvpVoteRecord,
  PlayerListing,
  PlayerProfileCard,
  RegularTeamSummary,
  SavedLineup,
  SplitPayMatch,
  WeatherAdvisory,
} from "./types";

const STORAGE_PREFIX = "sahasenin_revamp_v1";

const KEYS = {
  listings: `${STORAGE_PREFIX}:listings`,
  lineup: `${STORAGE_PREFIX}:lineup`,
  splitPay: `${STORAGE_PREFIX}:split_pay`,
  profile: `${STORAGE_PREFIX}:profile`,
  mvpVotes: `${STORAGE_PREFIX}:mvp_votes`,
} as const;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readJson<T>(key: string, fallback: T): T {
  if (!isBrowser()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/* ==========================================================================
   SEED DATA (Used on first visit or SSR before hydration)
   ========================================================================== */

function buildDefaultFlashDeals(): FlashDeal[] {
  const now = Date.now();
  return [
    {
      id: "flash-1",
      venueSlug: "arena-stadium-kadikoy",
      venueName: "Kadıköy Arena Halı Saha",
      district: "Kadıköy",
      pitchName: "Saha 2 · FIFA Pro Çim",
      isIndoor: true,
      startTimeIso: new Date(now + 85 * 60 * 1000).toISOString(),
      slotLabel: "22:00 – 23:00",
      originalPriceTry: 2400,
      discountedPriceTry: 1790,
      discountPercent: 25,
      spotsLeft: 1,
    },
    {
      id: "flash-2",
      venueSlug: "besiktas-gece-park",
      venueName: "Beşiktaş Gece Park",
      district: "Beşiktaş",
      pitchName: "Saha 1 · Kapalı Dome",
      isIndoor: true,
      startTimeIso: new Date(now + 135 * 60 * 1000).toISOString(),
      slotLabel: "23:00 – 00:00",
      originalPriceTry: 2600,
      discountedPriceTry: 2050,
      discountPercent: 21,
      spotsLeft: 1,
    },
    {
      id: "flash-3",
      venueSlug: "atasehir-spor-kompleksi",
      venueName: "Ataşehir Spor Kompleksi",
      district: "Ataşehir",
      pitchName: "Saha 3 · Açık LED",
      isIndoor: false,
      startTimeIso: new Date(now + 165 * 60 * 1000).toISOString(),
      slotLabel: "00:00 – 01:00",
      originalPriceTry: 2100,
      discountedPriceTry: 1550,
      discountPercent: 26,
      spotsLeft: 1,
    },
  ];
}

function buildDefaultListings(): PlayerListing[] {
  const today = todayIsoDate();
  return [
    {
      id: "lst-1",
      title: "Acil Kaleci Lazım — Maç 22:00'da!",
      venueName: "Kadıköy Arena Halı Saha",
      district: "Kadıköy",
      matchDate: today,
      matchTime: "22:00",
      position: "GK",
      neededCount: 1,
      filledCount: 0,
      feeType: "FREE",
      feeAmountTry: 0,
      captainName: "Emre K.",
      captainRating: 4.9,
      notes: "Eldiven bizden, temposu yüksek keyifli 7v7 maç.",
      createdAtIso: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    },
    {
      id: "lst-2",
      title: "2 Orta Saha / Kanat Oyuncusu Aranıyor",
      venueName: "Beşiktaş Gece Park",
      district: "Beşiktaş",
      matchDate: today,
      matchTime: "23:00",
      position: "MID",
      neededCount: 2,
      filledCount: 1,
      feeType: "HALF",
      feeAmountTry: 95,
      captainName: "Mert A.",
      captainRating: 4.8,
      notes: "Kapalı saha, düzenli grup. Yarı ücretli katılım.",
      createdAtIso: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
    },
    {
      id: "lst-3",
      title: "Stoper & Sol Bek — 8v8 Gece Maçı",
      venueName: "Ataşehir Spor Kompleksi",
      district: "Ataşehir",
      matchDate: today,
      matchTime: "00:00",
      position: "DEF",
      neededCount: 1,
      filledCount: 0,
      feeType: "FULL",
      feeAmountTry: 150,
      captainName: "Burak Y.",
      captainRating: 4.7,
      notes: "Sertlik yok, pas oyunu seven arkadaşları bekleriz.",
      createdAtIso: new Date(Date.now() - 65 * 60 * 1000).toISOString(),
    },
    {
      id: "lst-4",
      title: "Bitirici Forvet Lazım — Çekişmeli Derbi",
      venueName: "Üsküdar Çamlıca Tesisleri",
      district: "Üsküdar",
      matchDate: today,
      matchTime: "21:00",
      position: "FWD",
      neededCount: 1,
      filledCount: 0,
      feeType: "HALF",
      feeAmountTry: 100,
      captainName: "Caner T.",
      captainRating: 4.9,
      notes: "Video kayıtlı maç, MVP oylaması yapılacak.",
      createdAtIso: new Date(Date.now() - 95 * 60 * 1000).toISOString(),
    },
  ];
}

const DEFAULT_LINEUP: SavedLineup = {
  id: "lineup-default",
  teamName: "Gece Kartalları FC",
  format: "7v7",
  formation: "1-2-3-1",
  updatedAtIso: new Date().toISOString(),
  slots: [
    { slotId: "gk", role: "GK", label: "KL", xPercent: 50, yPercent: 88, playerName: "Volkan" },
    { slotId: "def-1", role: "DEF", label: "STP", xPercent: 30, yPercent: 68, playerName: "Serdar" },
    { slotId: "def-2", role: "DEF", label: "STP", xPercent: 70, yPercent: 68, playerName: "Kaan" },
    { slotId: "mid-1", role: "MID", label: "SLK", xPercent: 20, yPercent: 45, playerName: "Arda" },
    { slotId: "mid-2", role: "MID", label: "MO", xPercent: 50, yPercent: 48, playerName: "Yasin" },
    { slotId: "mid-3", role: "MID", label: "SĞK", xPercent: 80, yPercent: 45, playerName: "Emre" },
    { slotId: "fwd-1", role: "FWD", label: "SNT", xPercent: 50, yPercent: 20, playerName: "Burak" },
  ],
};

const DEFAULT_SPLIT_PAY: SplitPayMatch = {
  id: "split-default",
  venueName: "Kadıköy Arena Halı Saha · Saha 1",
  matchDateLabel: "Bu Akşam",
  matchTimeLabel: "22:00 – 23:00",
  totalAmountTry: 2240,
  iban: "TR42 0006 2000 0000 0012 3456 78",
  ibanHolder: "Yasin Demir (Kaptan)",
  updatedAtIso: new Date().toISOString(),
  participants: [
    { id: "p-1", name: "Yasin (Kaptan)", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-2", name: "Emre K.", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-3", name: "Arda S.", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-4", name: "Volkan T.", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-5", name: "Kaan B.", paid: false },
    { id: "p-6", name: "Serdar M.", paid: false },
    { id: "p-7", name: "Burak Y.", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-8", name: "Mert A.", paid: false },
    { id: "p-9", name: "Caner D.", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-10", name: "Oğuzhan E.", paid: false },
    { id: "p-11", name: "Furkan G.", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-12", name: "Kerem H.", paid: true, paidAtIso: new Date().toISOString() },
    { id: "p-13", name: "Taha N.", paid: false },
    { id: "p-14", name: "Eren P.", paid: true, paidAtIso: new Date().toISOString() },
  ],
};

const DEFAULT_PROFILE: PlayerProfileCard = {
  playerId: "player-me",
  fullName: "Yasin Demir",
  nickname: "Maestro #10",
  preferredPosition: "MID",
  overallRating: 86,
  totalMatches: 48,
  mvpCount: 11,
  reliabilityPercent: 98,
  fairPlayScore: 4.9,
  preferredFoot: "Sağ",
  attributes: {
    pace: 84,
    shooting: 82,
    passing: 90,
    dribbling: 88,
    defending: 74,
    physical: 81,
  },
};

const DEFAULT_MVP_VOTES: MvpVoteRecord[] = [
  {
    id: "mvp-1",
    matchLabel: "Kadıköy Arena · 22:00 Maçı",
    votedAtIso: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    mvpPlayerName: "Arda S.",
    fairPlayPlayerName: "Volkan T.",
    comment: "3 asist 2 gol ile maçı taşıdı.",
  },
  {
    id: "mvp-2",
    matchLabel: "Beşiktaş Gece Park · 23:00 Maçı",
    votedAtIso: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString(),
    mvpPlayerName: "Yasin Demir",
    fairPlayPlayerName: "Emre K.",
    comment: "Orta sahada yüksek pas isabeti.",
  },
];

const DEFAULT_REGULAR_TEAMS: RegularTeamSummary[] = [
  {
    id: "team-1",
    teamName: "Gece Kartalları FC",
    captainName: "Yasin Demir",
    totalMatches: 26,
    totalSpendTry: 57200,
    favoriteSlot: "Perşembe · 22:00",
    loyaltyTier: "Altın Müdavim",
    reliabilityPercent: 99,
  },
  {
    id: "team-2",
    teamName: "Moda United",
    captainName: "Emre Kaya",
    totalMatches: 19,
    totalSpendTry: 41800,
    favoriteSlot: "Salı · 23:00",
    loyaltyTier: "Altın Müdavim",
    reliabilityPercent: 96,
  },
  {
    id: "team-3",
    teamName: "Boğaz Yıldızları",
    captainName: "Mert Aydın",
    totalMatches: 14,
    totalSpendTry: 30800,
    favoriteSlot: "Pazar · 21:00",
    loyaltyTier: "Gümüş Müdavim",
    reliabilityPercent: 94,
  },
  {
    id: "team-4",
    teamName: "Ataşehir 01",
    captainName: "Burak Yılmaz",
    totalMatches: 9,
    totalSpendTry: 19800,
    favoriteSlot: "Cuma · 00:00",
    loyaltyTier: "Düzenli Takım",
    reliabilityPercent: 92,
  },
];

/* ==========================================================================
   PUBLIC ADAPTER SERVICE
   ========================================================================== */

export const revampService = {
  getFlashDeals(): FlashDeal[] {
    return buildDefaultFlashDeals();
  },

  getWeatherAdvisory(dateStr: string, hour: number, isIndoor: boolean): WeatherAdvisory {
    // Deterministic lightweight weather model by date hash & hour
    const seed =
      dateStr.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) + hour;
    const mod = seed % 5;

    if (mod === 0) {
      return {
        condition: "rain",
        temperatureC: 12,
        rainProbability: 75,
        windKmh: 22,
        turfNote: isIndoor
          ? "Kapalı saha olduğu için yağıştan etkilenmez; zemin kuru."
          : "Yağış beklentisi nedeniyle suni çim kayganlaşabilir. Dişli (TF) krampon önerilir.",
        recommendation: isIndoor
          ? "İdeal seçim: Kapalı dome zemin korumalı."
          : "Yağmurluk bulundurun veya kapalı sahaları tercih edin.",
        severity: isIndoor ? "good" : "warning",
      };
    }

    if (mod === 1) {
      return {
        condition: "windy",
        temperatureC: 15,
        rainProbability: 20,
        windKmh: 28,
        turfNote: isIndoor
          ? "Rüzgâr dışarıda etkili; kapalı sahada hava akışı dengeli."
          : "Yüksek toplarda hafif rüzgâr etkisi olabilir, zemin kuru.",
        recommendation: "Maç öncesi kısa ısınma ve rüzgârlık önerilir.",
        severity: isIndoor ? "good" : "caution",
      };
    }

    if (mod === 2 && (hour >= 23 || hour <= 5)) {
      return {
        condition: "cold",
        temperatureC: 9,
        rainProbability: 10,
        windKmh: 12,
        turfNote: "Gece serinliği nedeniyle çim yüzeyinde hafif çiy oluşabilir.",
        recommendation: "Termal içlik ile maksimum performans yakalayabilirsiniz.",
        severity: "caution",
      };
    }

    return {
      condition: mod === 3 ? "partly_cloudy" : "clear",
      temperatureC: 18,
      rainProbability: 5,
      windKmh: 9,
      turfNote: "Zemin kuru ve tutuş ideal. Stadyum LED aydınlatması tam güçte.",
      recommendation: "Maç için mükemmel hava koşulları!",
      severity: "good",
    };
  },

  getPlayerListings(): PlayerListing[] {
    return readJson<PlayerListing[]>(KEYS.listings, buildDefaultListings());
  },

  createPlayerListing(input: CreatePlayerListingInput): PlayerListing {
    const current = this.getPlayerListings();
    const created: PlayerListing = {
      ...input,
      id: `lst_${Date.now()}`,
      filledCount: 0,
      captainRating: 4.9,
      createdAtIso: new Date().toISOString(),
    };
    const next = [created, ...current];
    writeJson(KEYS.listings, next);
    return created;
  },

  applyToPlayerListing(listingId: string): PlayerListing | null {
    const current = this.getPlayerListings();
    let updatedItem: PlayerListing | null = null;
    const next = current.map((item) => {
      if (item.id !== listingId) return item;
      if (item.appliedByMe || item.filledCount >= item.neededCount) {
        updatedItem = item;
        return item;
      }
      updatedItem = {
        ...item,
        filledCount: Math.min(item.neededCount, item.filledCount + 1),
        appliedByMe: true,
      };
      return updatedItem;
    });
    writeJson(KEYS.listings, next);
    return updatedItem;
  },

  getSavedLineup(): SavedLineup {
    return readJson<SavedLineup>(KEYS.lineup, DEFAULT_LINEUP);
  },

  saveLineup(lineup: SavedLineup): SavedLineup {
    const updated: SavedLineup = {
      ...lineup,
      updatedAtIso: new Date().toISOString(),
    };
    writeJson(KEYS.lineup, updated);
    return updated;
  },

  getSplitPayMatch(): SplitPayMatch {
    return readJson<SplitPayMatch>(KEYS.splitPay, DEFAULT_SPLIT_PAY);
  },

  saveSplitPayMatch(match: SplitPayMatch): SplitPayMatch {
    const updated: SplitPayMatch = {
      ...match,
      updatedAtIso: new Date().toISOString(),
    };
    writeJson(KEYS.splitPay, updated);
    return updated;
  },

  formatSplitPayWhatsAppSummary(match: SplitPayMatch): string {
    const count = Math.max(1, match.participants.length);
    const perPerson = Math.ceil(match.totalAmountTry / count);
    const paidCount = match.participants.filter((p) => p.paid).length;
    const lines = [
      `⚽ *SahaSenin Maç Ödeme Özeti*`,
      `🏟️ Saha: ${match.venueName}`,
      `📅 Tarih/Saat: ${match.matchDateLabel} · ${match.matchTimeLabel}`,
      `💰 Toplam: ${match.totalAmountTry.toLocaleString("tr-TR")} TL | Kişi Başı (${count} kişi): *${perPerson.toLocaleString("tr-TR")} TL*`,
      `🏦 IBAN: ${match.iban}`,
      `👤 Alıcı: ${match.ibanHolder}`,
      ``,
      `📋 *Ödeme Durumu (${paidCount}/${count}):*`,
      ...match.participants.map(
        (p, idx) => `${idx + 1}. ${p.name} — ${p.paid ? "✅ Ödendi" : "⏳ Bekliyor"}`
      ),
    ];
    return lines.join("\n");
  },

  getPlayerProfile(): PlayerProfileCard {
    return readJson<PlayerProfileCard>(KEYS.profile, DEFAULT_PROFILE);
  },

  savePlayerProfile(profile: PlayerProfileCard): PlayerProfileCard {
    writeJson(KEYS.profile, profile);
    return profile;
  },

  getMvpVotes(): MvpVoteRecord[] {
    return readJson<MvpVoteRecord[]>(KEYS.mvpVotes, DEFAULT_MVP_VOTES);
  },

  submitMvpVote(input: CreateMvpVoteInput): MvpVoteRecord {
    const current = this.getMvpVotes();
    const created: MvpVoteRecord = {
      id: `mvp_${Date.now()}`,
      matchLabel: input.matchLabel,
      votedAtIso: new Date().toISOString(),
      mvpPlayerName: input.mvpPlayerName,
      fairPlayPlayerName: input.fairPlayPlayerName,
      ...(input.comment !== undefined ? { comment: input.comment } : {}),
    };
    const next = [created, ...current];
    writeJson(KEYS.mvpVotes, next);
    return created;
  },

  getRegularTeams(): RegularTeamSummary[] {
    return DEFAULT_REGULAR_TEAMS;
  },
};
