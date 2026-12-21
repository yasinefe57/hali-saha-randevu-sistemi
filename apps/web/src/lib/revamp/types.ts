/* ==========================================================================
   SahaSenin Revamp — Domain Types for Social & Sports-Tech Modules
   Designed as a clean adapter contract that can later bind to backend APIs.
   ========================================================================== */

export type PlayerPosition = "GK" | "DEF" | "MID" | "FWD";

export type FeeType = "FREE" | "HALF" | "FULL";

export type MatchFormat = "7v7" | "8v8";

export interface FlashDeal {
  id: string;
  venueSlug: string;
  venueName: string;
  district: string;
  pitchName: string;
  isIndoor: boolean;
  startTimeIso: string;
  slotLabel: string;
  originalPriceTry: number;
  discountedPriceTry: number;
  discountPercent: number;
  spotsLeft: number;
}

export interface WeatherAdvisory {
  condition: "clear" | "partly_cloudy" | "rain" | "windy" | "cold";
  temperatureC: number;
  rainProbability: number;
  windKmh: number;
  turfNote: string;
  recommendation: string;
  severity: "good" | "caution" | "warning";
}

export interface PlayerListing {
  id: string;
  title: string;
  venueName: string;
  district: string;
  matchDate: string; // YYYY-MM-DD
  matchTime: string; // HH:mm
  position: PlayerPosition;
  neededCount: number;
  filledCount: number;
  feeType: FeeType;
  feeAmountTry: number;
  captainName: string;
  captainRating: number;
  notes?: string;
  createdAtIso: string;
  appliedByMe?: boolean;
}

export interface CreatePlayerListingInput {
  title: string;
  venueName: string;
  district: string;
  matchDate: string;
  matchTime: string;
  position: PlayerPosition;
  neededCount: number;
  feeType: FeeType;
  feeAmountTry: number;
  captainName: string;
  notes?: string;
}

export interface LineupSlot {
  slotId: string;
  role: PlayerPosition;
  label: string;
  xPercent: number; // 0..100
  yPercent: number; // 0..100
  playerName: string;
}

export interface SavedLineup {
  id: string;
  teamName: string;
  format: MatchFormat;
  formation: string;
  slots: LineupSlot[];
  updatedAtIso: string;
}

export interface SplitPayParticipant {
  id: string;
  name: string;
  paid: boolean;
  paidAtIso?: string;
}

export interface SplitPayMatch {
  id: string;
  bookingId?: string;
  venueName: string;
  matchDateLabel: string;
  matchTimeLabel: string;
  totalAmountTry: number;
  iban: string;
  ibanHolder: string;
  participants: SplitPayParticipant[];
  updatedAtIso: string;
}

export interface PlayerAttributes {
  pace: number; // Hız
  shooting: number; // Şut
  passing: number; // Pas
  dribbling: number; // Çalım
  defending: number; // Defans
  physical: number; // Fizik
}

export interface PlayerProfileCard {
  playerId: string;
  fullName: string;
  nickname: string;
  preferredPosition: PlayerPosition;
  overallRating: number;
  totalMatches: number;
  mvpCount: number;
  reliabilityPercent: number; // e.g. 98
  fairPlayScore: number; // 1..5
  preferredFoot: "Sağ" | "Sol" | "Çift Ayak";
  attributes: PlayerAttributes;
}

export interface MvpVoteRecord {
  id: string;
  matchLabel: string;
  votedAtIso: string;
  mvpPlayerName: string;
  fairPlayPlayerName: string;
  comment?: string;
}

export interface CreateMvpVoteInput {
  matchLabel: string;
  mvpPlayerName: string;
  fairPlayPlayerName: string;
  comment?: string;
}

export interface RegularTeamSummary {
  id: string;
  teamName: string;
  captainName: string;
  totalMatches: number;
  totalSpendTry: number;
  favoriteSlot: string;
  loyaltyTier: "Altın Müdavim" | "Gümüş Müdavim" | "Düzenli Takım";
  reliabilityPercent: number;
}
