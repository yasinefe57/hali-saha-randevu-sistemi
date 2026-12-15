"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { kurusToTlString, tlToKurus } from "@halisaha/shared";

interface ActorMembership {
  tenantId: string;
  role: "OWNER" | "STAFF";
  isActive: boolean;
}

interface TenantProfile {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  city: string | null;
  district: string | null;
  address: string | null;
  logoUrl: string | null;
  depositType: "PERCENTAGE" | "FIXED";
  depositValue: number;
  depositTimeLimitMinutes?: number;
  holdTimeLimitMinutes?: number;
  defaultSlotDurationMinutes: number;
  defaultStartIntervalMinutes: number;
  defaultBufferMinutes: number;
}

interface BranchItem {
  id: string;
  name: string;
  description: string | null;
  city: string;
  district: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
}

type PitchTypeOption = "OUTDOOR_SYNTHETIC" | "INDOOR_SYNTHETIC" | "NATURAL_GRASS";

interface PitchItem {
  id: string;
  branchId: string;
  name: string;
  description: string | null;
  dimensions: string | null;
  pitchType: PitchTypeOption;
  capacity: number;
  hasLighting: boolean;
  features: string[];
  photoUrls: string[];
  isActive: boolean;
}

interface OpeningHoursRule {
  pitchId: string | null;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  slotDurationMinutes: number;
  startIntervalMinutes: number;
  bufferDurationMinutes: number;
  isClosed: boolean;
}

interface PriceRuleRecord {
  id: string;
  pitchId: string | null;
  dayOfWeek: number | null;
  startHour: number;
  endHour: number;
  priceInCents: number;
  isNightTariff: boolean;
}

interface EditablePriceRow {
  dayOfWeek: string; // "" => tüm günler, "0".."6" => belirli gün
  startHour: number;
  endHour: number;
  priceTl: string;
  isNightTariff: boolean;
}

interface AdminSlot {
  pitchId: string;
  businessDate: string;
  startTimeUtc: string;
  endTimeUtc: string;
  localStartTime: string;
  localEndTime: string;
  status: "AVAILABLE" | "OCCUPIED" | "BLACKOUT" | "CLOSED";
  statusLabel: string;
  priceInCents: number | null;
  blackoutId?: string;
  blackoutReason?: string;
  bookedByLabel?: string;
}

interface AdminDay {
  businessDate: string;
  isDayClosed: boolean;
  openTime: string;
  closeTime: string;
  slots: AdminSlot[];
}

interface AdminPitchSchedule {
  pitch: PitchItem;
  branchName: string;
  days: AdminDay[];
}

interface AdminBookingEvent {
  id: string;
  fromStatus: string;
  fromStatusLabel: string;
  toStatus: string;
  toStatusLabel: string;
  reason: string;
  createdAt: string;
}

interface AdminBookingItem {
  booking: {
    id: string;
    pitchId: string;
    pitchName: string;
    branchName: string;
    userFullName?: string;
    businessDate: string;
    localStartTime: string;
    localEndTime: string;
    status: "HOLD" | "DEPOSIT_PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "COMPLETED" | "NO_SHOW";
    statusLabel: string;
    totalPriceInCents: number;
    depositPriceInCents: number;
    notes: string | null;
  };
  events: AdminBookingEvent[];
}

interface TenantPaymentItem {
  bookingId: string;
  pitchName: string;
  branchName: string;
  customerFullName?: string;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  bookingStatus: string;
  bookingStatusLabel: string;
  totalPriceInCents: number;
  depositPriceInCents: number;
  remainingBalanceInCents: number;
  canRefund: boolean;
  deposit: {
    id: string;
    status: string;
    statusLabel: string;
    receiptNumber: string | null;
    paidAt: string | null;
    refundedAt: string | null;
    refundAmountInCents: number;
    refundReason: string | null;
  } | null;
}

const DAY_LABELS: ReadonlyArray<{ day: number; label: string }> = [
  { day: 1, label: "Pazartesi" },
  { day: 2, label: "Salı" },
  { day: 3, label: "Çarşamba" },
  { day: 4, label: "Perşembe" },
  { day: 5, label: "Cuma" },
  { day: 6, label: "Cumartesi" },
  { day: 0, label: "Pazar" },
];

const PITCH_TYPE_LABELS: Record<PitchTypeOption, string> = {
  OUTDOOR_SYNTHETIC: "Açık Suni Çim",
  INDOOR_SYNTHETIC: "Kapalı Suni Çim",
  NATURAL_GRASS: "Doğal Çim",
};

const START_HOURS = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4];
const END_HOURS = [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5];

function currentIstanbulBusinessDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = get("hour");
  const hour = rawHour === 24 ? 0 : rawHour;

  const dt = new Date(Date.UTC(year, month - 1, day + (hour < 5 ? -1 : 0)));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

function buildDefaultWeekHours(defaults?: {
  slotDurationMinutes?: number;
  startIntervalMinutes?: number;
  bufferDurationMinutes?: number;
}): OpeningHoursRule[] {
  return DAY_LABELS.map(({ day }) => ({
    pitchId: null,
    dayOfWeek: day,
    openTime: "12:00",
    closeTime: "05:00",
    slotDurationMinutes: defaults?.slotDurationMinutes ?? 60,
    startIntervalMinutes: defaults?.startIntervalMinutes ?? 60,
    bufferDurationMinutes: defaults?.bufferDurationMinutes ?? 0,
    isClosed: false,
  }));
}

export default function BusinessCalendarManagementPage() {
  const [memberships, setMemberships] = useState<ActorMembership[]>([]);
  const [tenantId, setTenantId] = useState<string>("");
  const [role, setRole] = useState<"OWNER" | "STAFF" | null>(null);
  const [activeTab, setActiveTab] = useState<
    "calendar" | "payments" | "waitlist" | "profile" | "pitches" | "schedule"
  >("calendar");
  const [tenantWaitlist, setTenantWaitlist] = useState<
    Array<{
      id: string;
      pitchName: string;
      branchName: string;
      userFullName?: string;
      businessDate: string;
      localStartTime: string;
      localEndTime: string;
      queuePosition: number;
      activePosition: number | null;
      status: string;
      statusLabel: string;
      statusReason: string | null;
      latestOffer: {
        id: string;
        status: string;
        statusLabel: string;
        expiresAt: string;
        bookingId: string | null;
      } | null;
    }>
  >([]);

  // Takvim Durumu
  const [viewMode, setViewMode] = useState<"day" | "week">("day");
  const [selectedDate, setSelectedDate] = useState<string>(() => currentIstanbulBusinessDate());
  const [filterPitchId, setFilterPitchId] = useState<string>("");
  const [schedules, setSchedules] = useState<AdminPitchSchedule[]>([]);

  // Veri Durumları
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [allPitches, setAllPitches] = useState<PitchItem[]>([]);
  const [allOpeningHours, setAllOpeningHours] = useState<OpeningHoursRule[]>([]);
  const [allPriceRules, setAllPriceRules] = useState<PriceRuleRecord[]>([]);

  // 1. Manuel Bloklama Formu (OWNER + STAFF)
  const [blockPitchId, setBlockPitchId] = useState<string>("");
  const [blockStartLocal, setBlockStartLocal] = useState<string>("");
  const [blockEndLocal, setBlockEndLocal] = useState<string>("");
  const [blockReason, setBlockReason] = useState<string>("");

  // 1b. Admin Takviminden Manuel Rezervasyon & Durum Yönetimi (OWNER + STAFF)
  const [manualSlotTarget, setManualSlotTarget] = useState<{
    pitchId: string;
    pitchName: string;
    businessDate: string;
    localStartTime: string;
    localEndTime: string;
    startTimeUtc: string;
    endTimeUtc: string;
  } | null>(null);
  const [manualCustomerName, setManualCustomerName] = useState<string>("");
  const [manualCustomerPhone, setManualCustomerPhone] = useState<string>("");
  const [manualInitialStatus, setManualInitialStatus] = useState<"DEPOSIT_PENDING" | "CONFIRMED">(
    "DEPOSIT_PENDING"
  );
  const [manualReason, setManualReason] = useState<string>("");
  const [manualNotes, setManualNotes] = useState<string>("");
  const [dayBookings, setDayBookings] = useState<AdminBookingItem[]>([]);
  const [transitionReasonById, setTransitionReasonById] = useState<Record<string, string>>({});
  const [tenantPayments, setTenantPayments] = useState<TenantPaymentItem[]>([]);
  const [refundReasonById, setRefundReasonById] = useState<Record<string, string>>({});

  // 2. İşletme Profili Formu (OWNER)
  const [profName, setProfName] = useState<string>("");
  const [profDesc, setProfDesc] = useState<string>("");
  const [profEmail, setProfEmail] = useState<string>("");
  const [profPhone, setProfPhone] = useState<string>("");
  const [profCity, setProfCity] = useState<string>("");
  const [profDistrict, setProfDistrict] = useState<string>("");
  const [profAddress, setProfAddress] = useState<string>("");
  const [profLogoUrl, setProfLogoUrl] = useState<string>("");
  const [profDepositType, setProfDepositType] = useState<"PERCENTAGE" | "FIXED">("PERCENTAGE");
  const [profDepositInput, setProfDepositInput] = useState<string>("30");
  const [profDepositTimeLimit, setProfDepositTimeLimit] = useState<number>(15);
  const [profHoldTimeLimit, setProfHoldTimeLimit] = useState<number>(5);
  const [profSlotDuration, setProfSlotDuration] = useState<number>(60);
  const [profStartInterval, setProfStartInterval] = useState<number>(60);
  const [profBufferMinutes, setProfBufferMinutes] = useState<number>(0);

  // 3. Yeni Şube Formu (OWNER)
  const [branchName, setBranchName] = useState<string>("");
  const [branchCity, setBranchCity] = useState<string>("");
  const [branchDistrict, setBranchDistrict] = useState<string>("");
  const [branchAddress, setBranchAddress] = useState<string>("");
  const [branchPhone, setBranchPhone] = useState<string>("");
  const [branchEmail, setBranchEmail] = useState<string>("");
  const [branchDesc, setBranchDesc] = useState<string>("");

  // 4. Yeni Saha Formu (OWNER)
  const [newPitchBranchId, setNewPitchBranchId] = useState<string>("");
  const [newPitchName, setNewPitchName] = useState<string>("");
  const [newPitchType, setNewPitchType] = useState<PitchTypeOption>("OUTDOOR_SYNTHETIC");
  const [newPitchCapacity, setNewPitchCapacity] = useState<number>(14);
  const [newPitchDimensions, setNewPitchDimensions] = useState<string>("30x50m");
  const [newPitchHasLighting, setNewPitchHasLighting] = useState<boolean>(true);
  const [newPitchDescription, setNewPitchDescription] = useState<string>("");
  const [newPitchFeatures, setNewPitchFeatures] = useState<string>(
    "LED Aydınlatma, Duş, Otopark"
  );
  const [newPitchPhotoUrls, setNewPitchPhotoUrls] = useState<string>("");

  // 5. Haftalık Çalışma Saatleri Formu (OWNER)
  const [hoursScopePitchId, setHoursScopePitchId] = useState<string>("");
  const [weekRules, setWeekRules] = useState<OpeningHoursRule[]>(() => buildDefaultWeekHours());

  // 6. Gün / Saat / Saha Fiyat Kuralları Formu (OWNER)
  const [priceScopePitchId, setPriceScopePitchId] = useState<string>("");
  const [priceRows, setPriceRows] = useState<EditablePriceRow[]>([
    { dayOfWeek: "", startHour: 12, endHour: 18, priceTl: "1500", isNightTariff: false },
    { dayOfWeek: "", startHour: 18, endHour: 5, priceTl: "2000", isNightTariff: true },
  ]);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadMe() {
      try {
        const res = await fetch("/api/auth/me");
        if (!res.ok) {
          setErrorMsg("Yönetim panelini görüntülemek için işletme hesabınızla giriş yapınız.");
          setLoading(false);
          return;
        }
        const json = (await res.json()) as { data?: { memberships?: ActorMembership[] } };
        const list = (json.data?.memberships ?? []).filter((m) => m.isActive);
        setMemberships(list);
        if (list[0]) {
          setTenantId(list[0].tenantId);
          setRole(list[0].role);
        } else {
          setErrorMsg("Hesabınıza tanımlı aktif bir işletme yetkisi bulunmuyor.");
          setLoading(false);
        }
      } catch {
        setErrorMsg("Oturum bilgisi doğrulanamadı.");
        setLoading(false);
      }
    }
    void loadMe();
  }, []);

  const syncProfileForm = useCallback((p: TenantProfile) => {
    setProfName(p.name);
    setProfDesc(p.description ?? "");
    setProfEmail(p.contactEmail ?? "");
    setProfPhone(p.contactPhone ?? "");
    setProfCity(p.city ?? "");
    setProfDistrict(p.district ?? "");
    setProfAddress(p.address ?? "");
    setProfLogoUrl(p.logoUrl ?? "");
    setProfDepositType(p.depositType);
    setProfDepositInput(
      p.depositType === "FIXED" ? String(p.depositValue / 100) : String(p.depositValue)
    );
    setProfDepositTimeLimit(p.depositTimeLimitMinutes ?? 15);
    setProfHoldTimeLimit(p.holdTimeLimitMinutes ?? 5);
    setProfSlotDuration(p.defaultSlotDurationMinutes);
    setProfStartInterval(p.defaultStartIntervalMinutes);
    setProfBufferMinutes(p.defaultBufferMinutes);
  }, []);

  const refreshData = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const pitchQuery = filterPitchId ? `&pitchId=${encodeURIComponent(filterPitchId)}` : "";
      const [calRes, branchRes, pitchRes, hoursRes, pricesRes, bookingsRes, paymentsRes, waitlistRes] =
        await Promise.all([
          fetch(
            `/api/tenants/${tenantId}/calendar?view=${viewMode}&date=${encodeURIComponent(selectedDate)}${pitchQuery}`
          ),
          fetch(`/api/tenants/${tenantId}/branches`),
          fetch(`/api/tenants/${tenantId}/pitches`),
          fetch(`/api/tenants/${tenantId}/opening-hours`),
          fetch(`/api/tenants/${tenantId}/price-rules`),
          fetch(
            `/api/tenants/${tenantId}/bookings?date=${encodeURIComponent(selectedDate)}${pitchQuery}`
          ),
          fetch(`/api/tenants/${tenantId}/payments`),
          fetch(
            `/api/tenants/${tenantId}/waitlist?date=${encodeURIComponent(selectedDate)}${pitchQuery}`
          ),
        ]);

      const calJson = (await calRes.json()) as {
        data?: { tenant?: TenantProfile; pitches?: AdminPitchSchedule[] };
        error?: { message?: string };
      };
      if (!calRes.ok) {
        setErrorMsg(calJson.error?.message ?? "Takvim verisi alınamadı.");
        return;
      }

      setSchedules(calJson.data?.pitches ?? []);
      if (calJson.data?.tenant) {
        syncProfileForm(calJson.data.tenant);
      }

      if (branchRes.ok) {
        const brJson = (await branchRes.json()) as { data?: { branches?: BranchItem[] } };
        const brList = brJson.data?.branches ?? [];
        setBranches(brList);
        if (brList[0] && !newPitchBranchId) {
          setNewPitchBranchId(brList[0].id);
        }
      }

      if (pitchRes.ok) {
        const ptJson = (await pitchRes.json()) as { data?: { pitches?: PitchItem[] } };
        setAllPitches(ptJson.data?.pitches ?? []);
      }

      if (hoursRes.ok) {
        const hrJson = (await hoursRes.json()) as { data?: { openingHours?: OpeningHoursRule[] } };
        setAllOpeningHours(hrJson.data?.openingHours ?? []);
      }

      if (pricesRes.ok) {
        const prJson = (await pricesRes.json()) as { data?: { priceRules?: PriceRuleRecord[] } };
        setAllPriceRules(prJson.data?.priceRules ?? []);
      }

      if (bookingsRes.ok) {
        const bkJson = (await bookingsRes.json()) as { data?: { items?: AdminBookingItem[] } };
        setDayBookings(bkJson.data?.items ?? []);
      }

      if (paymentsRes.ok) {
        const pmJson = (await paymentsRes.json()) as {
          data?: { payments?: TenantPaymentItem[] };
        };
        setTenantPayments(pmJson.data?.payments ?? []);
      }

      if (waitlistRes.ok) {
        const wlJson = (await waitlistRes.json()) as {
          data?: { entries?: typeof tenantWaitlist };
        };
        setTenantWaitlist(wlJson.data?.entries ?? []);
      }
    } catch {
      setErrorMsg("İşletme verileri yüklenirken bağlantı hatası oluştu.");
    } finally {
      setLoading(false);
    }
  }, [tenantId, viewMode, selectedDate, filterPitchId, newPitchBranchId, syncProfileForm]);

  useEffect(() => {
    if (tenantId) {
      void refreshData();
    }
  }, [tenantId, refreshData]);

  // Haftalık saat kapsamı değiştiğinde ilgili kuralları forma yükle
  useEffect(() => {
    const scopeTarget = hoursScopePitchId || null;
    const scoped = allOpeningHours.filter((r) => r.pitchId === scopeTarget);
    const base = buildDefaultWeekHours({
      slotDurationMinutes: profSlotDuration,
      startIntervalMinutes: profStartInterval,
      bufferDurationMinutes: profBufferMinutes,
    });
    const merged = base.map((def) => {
      const found = scoped.find((s) => s.dayOfWeek === def.dayOfWeek);
      return found ? { ...found } : { ...def, pitchId: scopeTarget };
    });
    setWeekRules(merged);
  }, [hoursScopePitchId, allOpeningHours, profSlotDuration, profStartInterval, profBufferMinutes]);

  // Fiyat kapsamı değiştiğinde ilgili kuralları forma yükle
  useEffect(() => {
    const scopeTarget = priceScopePitchId || null;
    const scoped = allPriceRules.filter((r) => r.pitchId === scopeTarget);
    if (scoped.length > 0) {
      setPriceRows(
        scoped.map((r) => ({
          dayOfWeek: r.dayOfWeek === null ? "" : String(r.dayOfWeek),
          startHour: r.startHour,
          endHour: r.endHour,
          priceTl: String(r.priceInCents / 100),
          isNightTariff: r.isNightTariff,
        }))
      );
    } else {
      setPriceRows([
        { dayOfWeek: "", startHour: 12, endHour: 18, priceTl: "1500", isNightTariff: false },
        { dayOfWeek: "", startHour: 18, endHour: 5, priceTl: "2000", isNightTariff: true },
      ]);
    }
  }, [priceScopePitchId, allPriceRules]);

  async function handleCreateBlackout(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    const startIso = new Date(blockStartLocal).toISOString();
    const endIso = new Date(blockEndLocal).toISOString();

    const res = await fetch(`/api/tenants/${tenantId}/blackouts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pitchId: blockPitchId || null,
        startDateTime: startIso,
        endDateTime: endIso,
        reason: blockReason,
      }),
    });

    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Saha bloklanamadı.");
      return;
    }

    setFeedback("Saha belirtilen tarih aralığında başarıyla bloklandı.");
    setBlockReason("");
    await refreshData();
  }

  async function handleDeleteBlackout(blackoutId: string) {
    setFeedback(null);
    setErrorMsg(null);
    const res = await fetch(`/api/tenants/${tenantId}/blackouts/${blackoutId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const json = (await res.json()) as { error?: { message?: string } };
      setErrorMsg(json.error?.message ?? "Blokaj kaldırılamadı.");
      return;
    }
    setFeedback("Blokaj kaldırıldı ve slotlar yeniden açıldı.");
    await refreshData();
  }

  async function handleCreateManualBooking(e: FormEvent) {
    e.preventDefault();
    if (!manualSlotTarget) return;
    setFeedback(null);
    setErrorMsg(null);

    const res = await fetch(`/api/tenants/${tenantId}/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pitchId: manualSlotTarget.pitchId,
        startTime: manualSlotTarget.startTimeUtc,
        endTime: manualSlotTarget.endTimeUtc,
        initialStatus: manualInitialStatus,
        customerName: manualCustomerName,
        ...(manualCustomerPhone.trim() ? { customerPhone: manualCustomerPhone.trim() } : {}),
        ...(manualNotes.trim() ? { notes: manualNotes.trim() } : {}),
        reason: manualReason,
      }),
    });

    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Manuel rezervasyon oluşturulamadı.");
      return;
    }

    setFeedback("Manuel rezervasyon denetim kaydıyla birlikte oluşturuldu.");
    setManualSlotTarget(null);
    setManualCustomerName("");
    setManualCustomerPhone("");
    setManualReason("");
    setManualNotes("");
    await refreshData();
  }

  async function handleAdminStatusTransition(
    bookingId: string,
    targetStatus: "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW"
  ) {
    setFeedback(null);
    setErrorMsg(null);
    const reason = (transitionReasonById[bookingId] ?? "").trim();
    if (reason.length < 5) {
      setErrorMsg("Durum değişikliği için en az 5 karakterlik gerekçe girmelisiniz.");
      return;
    }

    const res = await fetch(`/api/tenants/${tenantId}/bookings/${bookingId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: targetStatus, reason }),
    });

    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Rezervasyon durumu güncellenemedi.");
      return;
    }

    setFeedback(`Rezervasyon durumu (${targetStatus}) güncellendi ve denetim geçmişine işlendi.`);
    setTransitionReasonById((prev) => ({ ...prev, [bookingId]: "" }));
    await refreshData();
  }

  async function handleAdminRefund(bookingId: string) {
    setFeedback(null);
    setErrorMsg(null);
    const reason = (refundReasonById[bookingId] ?? "").trim();
    if (reason.length < 5) {
      setErrorMsg("Kapora iadesi için en az 5 karakterlik gerekçe girmelisiniz.");
      return;
    }

    const res = await fetch(`/api/payments/bookings/${encodeURIComponent(bookingId)}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Kapora iadesi yapılamadı.");
      return;
    }
    setFeedback("Kapora iadesi tamamlandı ve denetim kaydına işlendi.");
    setRefundReasonById((prev) => ({ ...prev, [bookingId]: "" }));
    await refreshData();
  }

  async function handleRunTenantReconcile() {
    setFeedback(null);
    setErrorMsg(null);
    const res = await fetch("/api/payments/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId, sinceHours: 48 }),
    });
    const json = (await res.json()) as {
      data?: { checkedCount: number; confirmedCount: number; failedCount: number; discrepancies: unknown[] };
      error?: { message?: string };
    };
    if (!res.ok || !json.data) {
      setErrorMsg(json.error?.message ?? "Ödeme uzlaştırması çalıştırılamadı.");
      return;
    }
    setFeedback(
      `Uzlaştırma tamamlandı: ${json.data.checkedCount} bekleyen deneme incelendi, ${json.data.confirmedCount} onaylandı, ${json.data.failedCount} başarısız işaretlendi, ${json.data.discrepancies.length} uyuşmazlık.`
    );
    await refreshData();
  }

  async function handleSaveTenantProfile(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    try {
      const depositValue =
        profDepositType === "FIXED"
          ? tlToKurus(Number(profDepositInput))
          : Math.round(Number(profDepositInput));

      const res = await fetch(`/api/tenants/${tenantId}/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profName,
          description: profDesc.trim() || null,
          contactEmail: profEmail.trim() || null,
          contactPhone: profPhone.trim() || null,
          city: profCity.trim() || null,
          district: profDistrict.trim() || null,
          address: profAddress.trim() || null,
          logoUrl: profLogoUrl.trim() || null,
          depositType: profDepositType,
          depositValue,
          depositTimeLimitMinutes: Number(profDepositTimeLimit),
          holdTimeLimitMinutes: Number(profHoldTimeLimit),
          defaultSlotDurationMinutes: Number(profSlotDuration),
          defaultStartIntervalMinutes: Number(profStartInterval),
          defaultBufferMinutes: Number(profBufferMinutes),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "İşletme profili güncellenemedi.");
        return;
      }
      setFeedback("İşletme profili, iletişim/adres ve varsayılan seans ayarları kaydedildi.");
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Geçersiz kapora değeri.");
    }
  }

  async function handleCreateBranch(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    const res = await fetch(`/api/tenants/${tenantId}/branches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: branchName,
        city: branchCity,
        district: branchDistrict,
        address: branchAddress.trim() || null,
        phone: branchPhone.trim() || null,
        email: branchEmail.trim() || null,
        description: branchDesc.trim() || null,
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Şube eklenemedi.");
      return;
    }
    setBranchName("");
    setBranchAddress("");
    setBranchDesc("");
    setFeedback("Yeni şube başarıyla eklendi.");
    await refreshData();
  }

  async function handleToggleBranchActive(branch: BranchItem) {
    setFeedback(null);
    setErrorMsg(null);
    const res = await fetch(`/api/tenants/${tenantId}/branches/${branch.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !branch.isActive }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Şube durumu güncellenemedi.");
      return;
    }
    setFeedback(`"${branch.name}" şubesi ${!branch.isActive ? "aktifleştirildi" : "pasife alındı"}.`);
    await refreshData();
  }

  async function handleAddPitch(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    const features = newPitchFeatures
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const photoUrls = newPitchPhotoUrls
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await fetch(`/api/tenants/${tenantId}/pitches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        branchId: newPitchBranchId,
        name: newPitchName,
        pitchType: newPitchType,
        capacity: Number(newPitchCapacity),
        dimensions: newPitchDimensions.trim() || null,
        hasLighting: newPitchHasLighting,
        description: newPitchDescription.trim() || null,
        features,
        photoUrls,
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Saha eklenemedi.");
      return;
    }
    setNewPitchName("");
    setNewPitchDescription("");
    setNewPitchPhotoUrls("");
    setFeedback("Yeni saha tüm özellik ve medya bilgileriyle eklendi.");
    await refreshData();
  }

  async function handleTogglePitchActive(pitch: PitchItem) {
    setFeedback(null);
    setErrorMsg(null);
    const res = await fetch(`/api/tenants/${tenantId}/pitches/${pitch.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !pitch.isActive }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Saha durumu güncellenemedi.");
      return;
    }
    setFeedback(`"${pitch.name}" sahası ${!pitch.isActive ? "aktifleştirildi" : "pasife alındı"}.`);
    await refreshData();
  }

  async function handleSaveOpeningHours(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    const res = await fetch(`/api/tenants/${tenantId}/opening-hours`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pitchId: hoursScopePitchId || null,
        rules: weekRules.map((r) => ({
          dayOfWeek: r.dayOfWeek,
          openTime: r.openTime,
          closeTime: r.closeTime,
          slotDurationMinutes: Number(r.slotDurationMinutes),
          startIntervalMinutes: Number(r.startIntervalMinutes),
          bufferDurationMinutes: Number(r.bufferDurationMinutes),
          isClosed: r.isClosed,
        })),
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setErrorMsg(json.error?.message ?? "Çalışma saatleri güncellenemedi.");
      return;
    }
    setFeedback("Haftalık çalışma saatleri ve maç/adım/tampon ayarları kaydedildi.");
    await refreshData();
  }

  async function handleSavePriceRules(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);

    try {
      const rulesPayload = priceRows.map((row) => ({
        dayOfWeek: row.dayOfWeek === "" ? null : Number(row.dayOfWeek),
        startHour: Number(row.startHour),
        endHour: Number(row.endHour),
        priceInCents: tlToKurus(Number(row.priceTl)),
        isNightTariff: row.isNightTariff,
      }));

      const res = await fetch(`/api/tenants/${tenantId}/price-rules`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchId: priceScopePitchId || null,
          rules: rulesPayload,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Fiyat kuralları güncellenemedi.");
        return;
      }
      setFeedback("Gün/saat/saha bazlı fiyat kuralları kuruş hassasiyetinde kaydedildi.");
      await refreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Geçersiz TL tutarı.");
    }
  }

  async function handleProcessWaitlist() {
    if (!tenantId) return;
    setFeedback(null);
    setErrorMsg(null);
    const res = await fetch("/api/waitlist/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId }),
    });
    const json = (await res.json()) as {
      data?: {
        expiredBookingsCount: number;
        expiredOffersCount: number;
        issuedOffersCount: number;
      };
      error?: { message?: string };
    };
    if (!res.ok || !json.data) {
      setErrorMsg(json.error?.message ?? "Bekleme listesi işlenemedi.");
      return;
    }
    setFeedback(
      `Kuyruk işlendi: ${json.data.expiredBookingsCount} süresi dolan rezervasyon, ${json.data.expiredOffersCount} süresi dolan teklif temizlendi; ${json.data.issuedOffersCount} yeni teklif gönderildi.`
    );
    await refreshData();
  }

  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));

  return (
    <main style={{ maxWidth: 1140, margin: "2rem auto", padding: "0 1.25rem", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h1 style={{ margin: 0 }}>İşletme, Saha ve Takvim Yönetimi</h1>
          <p style={{ margin: "0.3rem 0 0", color: "#4b5563" }}>
            İşletme/şube profilleri, çoklu saha yönetimi, 12:00–05:00 çalışma takvimi, fiyatlandırma ve manuel bloklama.
          </p>
        </div>
        <div style={{ display: "flex", gap: "1rem" }}>
          <Link href="/sahalar">Müşteri Görünümü</Link>
          <Link href="/">← Ana Sayfa</Link>
        </div>
      </div>

      {memberships.length > 1 && (
        <div style={{ marginTop: "1rem" }}>
          <label>
            Aktif İşletme:{" "}
            <select
              value={tenantId}
              onChange={(e) => {
                const chosen = memberships.find((m) => m.tenantId === e.target.value);
                setTenantId(e.target.value);
                setRole(chosen?.role ?? null);
              }}
            >
              {memberships.map((m) => (
                <option key={m.tenantId} value={m.tenantId}>
                  {m.tenantId} ({m.role})
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {errorMsg && (
        <div role="alert" style={{ marginTop: "1rem", padding: "0.75rem", background: "#fee2e2", color: "#991b1b", borderRadius: 8 }}>
          {errorMsg}
        </div>
      )}

      {feedback && (
        <div role="status" style={{ marginTop: "1rem", padding: "0.75rem", background: "#dcfce7", color: "#166534", borderRadius: 8 }}>
          {feedback}
        </div>
      )}

      {tenantId && (
        <>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", margin: "1.5rem 0" }}>
            <button
              type="button"
              onClick={() => setActiveTab("calendar")}
              style={{
                padding: "0.55rem 1rem",
                cursor: "pointer",
                fontWeight: activeTab === "calendar" ? 700 : 400,
              }}
            >
              📅 Takvim & Manuel Bloklama
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("payments")}
              style={{
                padding: "0.55rem 1rem",
                cursor: "pointer",
                fontWeight: activeTab === "payments" ? 700 : 400,
              }}
            >
              💳 Kapora & Ödemeler ({tenantPayments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("waitlist")}
              style={{
                padding: "0.55rem 1rem",
                cursor: "pointer",
                fontWeight: activeTab === "waitlist" ? 700 : 400,
              }}
            >
              ⏳ Bekleme Listesi ({tenantWaitlist.length})
            </button>
            {role === "OWNER" && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("profile")}
                  style={{
                    padding: "0.55rem 1rem",
                    cursor: "pointer",
                    fontWeight: activeTab === "profile" ? 700 : 400,
                  }}
                >
                  🏢 İşletme & Şubeler
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("pitches")}
                  style={{
                    padding: "0.55rem 1rem",
                    cursor: "pointer",
                    fontWeight: activeTab === "pitches" ? 700 : 400,
                  }}
                >
                  ⚽ Sahalar ({allPitches.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("schedule")}
                  style={{
                    padding: "0.55rem 1rem",
                    cursor: "pointer",
                    fontWeight: activeTab === "schedule" ? 700 : 400,
                  }}
                >
                  ⏰ Çalışma Saatleri & Fiyatlar
                </button>
              </>
            )}
          </div>

          {/* SEKME 1: ADMİN TAKVİMİ & MANUEL BLOKLAMA */}
          {activeTab === "calendar" && (
            <>
              <form
                onSubmit={handleCreateBlackout}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: 8,
                  padding: "1rem",
                  marginBottom: "1.5rem",
                  background: "#f9fafb",
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  gap: "0.75rem",
                  alignItems: "end",
                }}
              >
                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                  <span>Blokaj Kapsamı</span>
                  <select
                    value={blockPitchId}
                    onChange={(e) => setBlockPitchId(e.target.value)}
                    style={{ padding: "0.45rem" }}
                  >
                    <option value="">Tüm Sahalar (Genel Tesis Blokajı)</option>
                    {allPitches.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                  <span>Başlangıç</span>
                  <input
                    type="datetime-local"
                    required
                    value={blockStartLocal}
                    onChange={(e) => setBlockStartLocal(e.target.value)}
                    style={{ padding: "0.4rem" }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                  <span>Bitiş</span>
                  <input
                    type="datetime-local"
                    required
                    value={blockEndLocal}
                    onChange={(e) => setBlockEndLocal(e.target.value)}
                    style={{ padding: "0.4rem" }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                  <span>Bloklama Gerekçesi (Zorunlu)</span>
                  <input
                    type="text"
                    required
                    minLength={3}
                    placeholder="Örn: Çim bakımı / Özel turnuva"
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    style={{ padding: "0.45rem" }}
                  />
                </label>

                <button
                  type="submit"
                  style={{
                    padding: "0.55rem 1rem",
                    background: "#92400e",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 6,
                    cursor: "pointer",
                  }}
                >
                  Sahayı Blokla
                </button>
              </form>

              <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap" }}>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  style={{ padding: "0.45rem" }}
                />
                <select
                  value={filterPitchId}
                  onChange={(e) => setFilterPitchId(e.target.value)}
                  style={{ padding: "0.45rem" }}
                >
                  <option value="">Tüm Sahalar</option>
                  {allPitches.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setViewMode("day")}
                  style={{ padding: "0.45rem 0.85rem", fontWeight: viewMode === "day" ? 700 : 400 }}
                >
                  Günlük
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("week")}
                  style={{ padding: "0.45rem 0.85rem", fontWeight: viewMode === "week" ? 700 : 400 }}
                >
                  Haftalık (7 Gün)
                </button>
              </div>

              {loading ? (
                <p>Takvim yükleniyor...</p>
              ) : schedules.length === 0 ? (
                <p>Henüz tanımlı saha bulunmuyor.</p>
              ) : (
                schedules.map(({ pitch, branchName, days }) => (
                  <section
                    key={pitch.id}
                    style={{ border: "1px solid #d1d5db", borderRadius: 8, padding: "1rem", marginBottom: "1.5rem" }}
                  >
                    <h3 style={{ marginTop: 0 }}>
                      {pitch.name} <span style={{ fontWeight: 400, color: "#6b7280" }}>({branchName})</span>
                      {!pitch.isActive && (
                        <span style={{ marginLeft: "0.5rem", fontSize: "0.8rem", color: "#991b1b" }}>[Pasif Saha]</span>
                      )}
                    </h3>
                    {days.map((day) => (
                      <div key={day.businessDate} style={{ marginBottom: "1rem" }}>
                        <div style={{ fontWeight: 700, marginBottom: "0.4rem" }}>
                          📅 {day.businessDate} ({day.isDayClosed ? "Kapalı Gün" : `${day.openTime} – ${day.closeTime}`})
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(185px, 1fr))", gap: "0.5rem" }}>
                          {day.slots.map((slot) => (
                            <div
                              key={slot.startTimeUtc}
                              style={{
                                border: "1px solid #e5e7eb",
                                borderRadius: 6,
                                padding: "0.55rem",
                                background:
                                  slot.status === "AVAILABLE"
                                    ? "#f0fdf4"
                                    : slot.status === "OCCUPIED"
                                      ? "#fef2f2"
                                      : slot.status === "BLACKOUT"
                                        ? "#fffbeb"
                                        : "#f3f4f6",
                              }}
                            >
                              <div style={{ fontWeight: 700 }}>
                                {slot.localStartTime} – {slot.localEndTime}
                              </div>
                              <div style={{ fontSize: "0.8rem" }}>{slot.statusLabel}</div>
                              {slot.bookedByLabel && (
                                <div style={{ fontSize: "0.78rem", color: "#991b1b" }}>👤 {slot.bookedByLabel}</div>
                              )}
                              {slot.priceInCents !== null && (
                                <div style={{ fontSize: "0.78rem", color: "#374151" }}>
                                  {kurusToTlString(slot.priceInCents)}
                                </div>
                              )}
                              {slot.status === "AVAILABLE" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setManualSlotTarget({
                                      pitchId: pitch.id,
                                      pitchName: pitch.name,
                                      businessDate: day.businessDate,
                                      localStartTime: slot.localStartTime,
                                      localEndTime: slot.localEndTime,
                                      startTimeUtc: slot.startTimeUtc,
                                      endTimeUtc: slot.endTimeUtc,
                                    })
                                  }
                                  style={{
                                    marginTop: "0.35rem",
                                    fontSize: "0.75rem",
                                    padding: "0.25rem 0.5rem",
                                    background: "#166534",
                                    color: "#ffffff",
                                    border: "none",
                                    borderRadius: 4,
                                    cursor: "pointer",
                                  }}
                                >
                                  + Manuel Rezervasyon
                                </button>
                              )}
                              {slot.status === "BLACKOUT" && slot.blackoutId && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteBlackout(slot.blackoutId!)}
                                  style={{ marginTop: "0.35rem", fontSize: "0.75rem", cursor: "pointer" }}
                                >
                                  Blokajı Kaldır
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </section>
                ))
              )}

              {manualSlotTarget && (
                <form
                  onSubmit={handleCreateManualBooking}
                  style={{
                    border: "2px solid #166534",
                    borderRadius: 8,
                    padding: "1.1rem",
                    marginBottom: "1.5rem",
                    background: "#f0fdf4",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
                    <strong>
                      ➕ Manuel Rezervasyon Oluştur: {manualSlotTarget.pitchName} ({manualSlotTarget.businessDate}{" "}
                      {manualSlotTarget.localStartTime} – {manualSlotTarget.localEndTime})
                    </strong>
                    <button type="button" onClick={() => setManualSlotTarget(null)}>
                      Kapat
                    </button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0.75rem" }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <span>Müşteri / Takım Adı (Zorunlu)</span>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={manualCustomerName}
                        onChange={(e) => setManualCustomerName(e.target.value)}
                        placeholder="Örn: Moda Yıldızları"
                        style={{ padding: "0.45rem" }}
                      />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <span>Telefon (İsteğe Bağlı)</span>
                      <input
                        type="text"
                        value={manualCustomerPhone}
                        onChange={(e) => setManualCustomerPhone(e.target.value)}
                        placeholder="+905551112233"
                        style={{ padding: "0.45rem" }}
                      />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <span>Başlangıç Durumu</span>
                      <select
                        value={manualInitialStatus}
                        onChange={(e) =>
                          setManualInitialStatus(e.target.value as "DEPOSIT_PENDING" | "CONFIRMED")
                        }
                        style={{ padding: "0.45rem" }}
                      >
                        <option value="DEPOSIT_PENDING">Revize (Kapora Bekleniyor)</option>
                        <option value="CONFIRMED">Kesinleşti (Elden Kapora Alındı)</option>
                      </select>
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <span>Manuel Kayıt Gerekçesi (Zorunlu)</span>
                      <input
                        type="text"
                        required
                        minLength={5}
                        value={manualReason}
                        onChange={(e) => setManualReason(e.target.value)}
                        placeholder="Örn: Telefonla aradı, gişede nakit kapora"
                        style={{ padding: "0.45rem" }}
                      />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <span>Ek Not</span>
                      <input
                        type="text"
                        value={manualNotes}
                        onChange={(e) => setManualNotes(e.target.value)}
                        style={{ padding: "0.45rem" }}
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    style={{
                      marginTop: "0.85rem",
                      padding: "0.5rem 1.1rem",
                      background: "#166534",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: 6,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Manuel Rezervasyonu Kaydet
                  </button>
                </form>
              )}

              {/* Seçili Günün Rezervasyon Operasyonları & Denetim Geçmişi */}
              <section style={{ border: "1px solid #d1d5db", borderRadius: 8, padding: "1rem", marginTop: "1rem" }}>
                <h3 style={{ marginTop: 0 }}>
                  📋 Seçili Gün Rezervasyonları ve Durum Yönetimi ({selectedDate})
                </h3>
                {dayBookings.length === 0 ? (
                  <p style={{ color: "#6b7280", margin: 0 }}>Bu tarihte henüz rezervasyon kaydı bulunmuyor.</p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                    {dayBookings.map(({ booking: b, events }) => {
                      const isTerminal =
                        b.status === "CANCELLED" ||
                        b.status === "EXPIRED" ||
                        b.status === "COMPLETED" ||
                        b.status === "NO_SHOW";

                      return (
                        <div
                          key={b.id}
                          style={{
                            border: "1px solid #e5e7eb",
                            borderRadius: 8,
                            padding: "0.85rem",
                            background: "#f9fafb",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                            <div>
                              <strong>
                                {b.pitchName} • {b.localStartTime} – {b.localEndTime}
                              </strong>{" "}
                              <span style={{ color: "#4b5563", fontSize: "0.9rem" }}>
                                ({b.userFullName ?? "Müşteri"})
                              </span>
                              <div style={{ fontSize: "0.85rem", color: "#374151", marginTop: "0.2rem" }}>
                                Durum: <strong>{b.statusLabel}</strong> • Toplam: {kurusToTlString(b.totalPriceInCents)} • Kapora:{" "}
                                {kurusToTlString(b.depositPriceInCents)}
                              </div>
                              {b.notes && (
                                <div style={{ fontSize: "0.82rem", color: "#4b5563", marginTop: "0.15rem" }}>
                                  📝 {b.notes}
                                </div>
                              )}
                            </div>
                          </div>

                          {!isTerminal && (
                            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center", marginTop: "0.65rem" }}>
                              <input
                                type="text"
                                placeholder="İşlem gerekçesi (en az 5 karakter, zorunlu)"
                                value={transitionReasonById[b.id] ?? ""}
                                onChange={(e) =>
                                  setTransitionReasonById((prev) => ({
                                    ...prev,
                                    [b.id]: e.target.value,
                                  }))
                                }
                                style={{ flex: "1 1 240px", padding: "0.4rem" }}
                              />
                              {b.status === "DEPOSIT_PENDING" && (
                                <button
                                  type="button"
                                  onClick={() => void handleAdminStatusTransition(b.id, "CONFIRMED")}
                                  style={{ padding: "0.4rem 0.75rem", cursor: "pointer" }}
                                >
                                  Kesinleştir
                                </button>
                              )}
                              {b.status === "CONFIRMED" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleAdminStatusTransition(b.id, "COMPLETED")}
                                    style={{ padding: "0.4rem 0.75rem", cursor: "pointer" }}
                                  >
                                    Tamamlandı (Geldi)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleAdminStatusTransition(b.id, "NO_SHOW")}
                                    style={{ padding: "0.4rem 0.75rem", cursor: "pointer" }}
                                  >
                                    Gelinmedi (No-Show)
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleAdminStatusTransition(b.id, "CANCELLED")}
                                style={{ padding: "0.4rem 0.75rem", color: "#991b1b", cursor: "pointer" }}
                              >
                                İptal Et
                              </button>
                            </div>
                          )}

                          {events.length > 0 && (
                            <details style={{ marginTop: "0.55rem", fontSize: "0.8rem", color: "#4b5563" }}>
                              <summary style={{ cursor: "pointer" }}>
                                Denetim Geçmişi ({events.length} kayıt)
                              </summary>
                              <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem" }}>
                                {events.map((ev) => (
                                  <li key={ev.id}>
                                    {new Date(ev.createdAt).toLocaleString("tr-TR", {
                                      timeZone: "Europe/Istanbul",
                                    })}
                                    :{" "}
                                    {ev.fromStatus === ev.toStatus
                                      ? ev.toStatusLabel
                                      : `${ev.fromStatusLabel} → ${ev.toStatusLabel}`}{" "}
                                    — {ev.reason}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {/* SEKME 2: İŞLETME PROFİLİ VE ŞUBELER */}
          {activeTab === "profile" && role === "OWNER" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "1.5rem" }}>
              <form onSubmit={handleSaveTenantProfile} style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "1.1rem" }}>
                <h3 style={{ marginTop: 0 }}>İşletme Profili, İletişim ve Seans Varsayılanları</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                  <label>
                    İşletme Adı:
                    <input type="text" required minLength={2} value={profName} onChange={(e) => setProfName(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                  </label>
                  <label>
                    Açıklama:
                    <textarea rows={2} value={profDesc} onChange={(e) => setProfDesc(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                    <label>
                      İletişim E-posta:
                      <input type="email" value={profEmail} onChange={(e) => setProfEmail(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <label>
                      İletişim Telefonu:
                      <input type="text" placeholder="+902165550000" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                    <label>
                      İl:
                      <input type="text" value={profCity} onChange={(e) => setProfCity(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <label>
                      İlçe:
                      <input type="text" value={profDistrict} onChange={(e) => setProfDistrict(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                  </div>
                  <label>
                    Açık Adres:
                    <input type="text" value={profAddress} onChange={(e) => setProfAddress(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                  </label>
                  <label>
                    Logo URL (HTTPS veya /...):
                    <input type="text" placeholder="https://..." value={profLogoUrl} onChange={(e) => setProfLogoUrl(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                    <label>
                      Kapora Modeli:
                      <select value={profDepositType} onChange={(e) => setProfDepositType(e.target.value as "PERCENTAGE" | "FIXED")} style={{ width: "100%", padding: "0.45rem" }}>
                        <option value="PERCENTAGE">Yüzde (%)</option>
                        <option value="FIXED">Sabit Tutar (TL)</option>
                      </select>
                    </label>
                    <label>
                      {profDepositType === "PERCENTAGE" ? "Kapora Oranı (%)" : "Sabit Kapora (TL)"}:
                      <input type="number" min={1} required value={profDepositInput} onChange={(e) => setProfDepositInput(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                    <label>
                      Kapora Son Ödeme Süresi (dk):
                      <input type="number" min={5} max={60} value={profDepositTimeLimit} onChange={(e) => setProfDepositTimeLimit(Number(e.target.value))} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <label>
                      Geçici Slot Kilidi / Hold Süresi (dk):
                      <input type="number" min={2} max={15} value={profHoldTimeLimit} onChange={(e) => setProfHoldTimeLimit(Number(e.target.value))} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem" }}>
                    <label>
                      Maç Süresi (dk):
                      <input type="number" min={30} max={240} value={profSlotDuration} onChange={(e) => setProfSlotDuration(Number(e.target.value))} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <label>
                      Başlangıç Adımı (dk):
                      <input type="number" min={15} max={240} value={profStartInterval} onChange={(e) => setProfStartInterval(Number(e.target.value))} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <label>
                      Tampon Süre (dk):
                      <input type="number" min={0} max={60} value={profBufferMinutes} onChange={(e) => setProfBufferMinutes(Number(e.target.value))} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                  </div>
                  <button type="submit" style={{ padding: "0.6rem", cursor: "pointer", fontWeight: 600 }}>
                    İşletme Profilini Kaydet
                  </button>
                </div>
              </form>

              <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                <section style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "1.1rem" }}>
                  <h3 style={{ marginTop: 0 }}>Mevcut Şubeler ({branches.length})</h3>
                  {branches.length === 0 ? (
                    <p style={{ color: "#6b7280" }}>Henüz şube eklenmedi.</p>
                  ) : (
                    <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                      {branches.map((b) => (
                        <li key={b.id} style={{ border: "1px solid #e5e7eb", borderRadius: 6, padding: "0.65rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                          <div>
                            <strong>{b.name}</strong> ({b.district}/{b.city})
                            <div style={{ fontSize: "0.82rem", color: "#4b5563" }}>
                              {b.address ?? ""} {b.phone ? `• ${b.phone}` : ""}
                            </div>
                          </div>
                          <button type="button" onClick={() => void handleToggleBranchActive(b)} style={{ padding: "0.35rem 0.65rem", cursor: "pointer" }}>
                            {b.isActive ? "Pasife Al" : "Aktifleştir"}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <form onSubmit={handleCreateBranch} style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "1.1rem" }}>
                  <h3 style={{ marginTop: 0 }}>Yeni Şube Ekle</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                    <label>
                      Şube Adı:
                      <input type="text" required minLength={2} placeholder="Örn: Ataşehir Şubesi" value={branchName} onChange={(e) => setBranchName(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                      <label>
                        İl:
                        <input type="text" required minLength={2} value={branchCity} onChange={(e) => setBranchCity(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                      </label>
                      <label>
                        İlçe:
                        <input type="text" required minLength={2} value={branchDistrict} onChange={(e) => setBranchDistrict(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                      </label>
                    </div>
                    <label>
                      Açık Adres:
                      <input type="text" value={branchAddress} onChange={(e) => setBranchAddress(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                      <label>
                        Telefon:
                        <input type="text" placeholder="+902165550000" value={branchPhone} onChange={(e) => setBranchPhone(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                      </label>
                      <label>
                        E-posta:
                        <input type="email" value={branchEmail} onChange={(e) => setBranchEmail(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                      </label>
                    </div>
                    <label>
                      Şube Açıklaması:
                      <input type="text" value={branchDesc} onChange={(e) => setBranchDesc(e.target.value)} style={{ width: "100%", padding: "0.45rem" }} />
                    </label>
                    <button type="submit" style={{ padding: "0.55rem", cursor: "pointer", fontWeight: 600 }}>
                      Şube Oluştur
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* SEKME 3: SAHALAR */}
          {activeTab === "pitches" && role === "OWNER" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "1.5rem" }}>
              <section style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "1.1rem" }}>
                <h3 style={{ marginTop: 0 }}>Tanımlı Sahalar ({allPitches.length})</h3>
                {allPitches.length === 0 ? (
                  <p style={{ color: "#6b7280" }}>Henüz saha eklenmemiş. Önce bir şube oluşturup saha tanımlayabilirsiniz.</p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                    {allPitches.map((p) => (
                      <div key={p.id} style={{ border: "1px solid #d1d5db", borderRadius: 6, padding: "0.75rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <strong>
                            {p.name} {!p.isActive ? "(Pasif)" : ""}
                          </strong>
                          <button type="button" onClick={() => void handleTogglePitchActive(p)} style={{ padding: "0.3rem 0.65rem", cursor: "pointer" }}>
                            {p.isActive ? "Pasife Al" : "Aktifleştir"}
                          </button>
                        </div>
                        <div style={{ fontSize: "0.85rem", color: "#374151", marginTop: "0.25rem" }}>
                          Şube: {branchNameById.get(p.branchId) ?? p.branchId} • {PITCH_TYPE_LABELS[p.pitchType]} • {p.capacity} Kişi
                          {p.dimensions ? ` • ${p.dimensions}` : ""}
                          {p.hasLighting ? " • 💡 Aydınlatmalı" : ""}
                        </div>
                        {p.description && <div style={{ fontSize: "0.82rem", color: "#4b5563", marginTop: "0.2rem" }}>{p.description}</div>}
                        {p.features.length > 0 && (
                          <div style={{ fontSize: "0.78rem", color: "#1e40af", marginTop: "0.25rem" }}>
                            Özellikler: {p.features.join(", ")}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <form onSubmit={handleAddPitch} style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "1.1rem" }}>
                <h3 style={{ marginTop: 0 }}>Yeni Saha Tanımla</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                  <label>
                    Bağlı Şube:
                    <select
                      value={newPitchBranchId}
                      onChange={(e) => setNewPitchBranchId(e.target.value)}
                      required
                      style={{ width: "100%", padding: "0.45rem" }}
                    >
                      <option value="" disabled>
                        Şube seçiniz
                      </option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.district}/{b.city})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Saha Adı:
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newPitchName}
                      onChange={(e) => setNewPitchName(e.target.value)}
                      placeholder="Örn: Saha 3 (Kapalı Suni Çim)"
                      style={{ width: "100%", padding: "0.45rem" }}
                    />
                  </label>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                    <label>
                      Saha Türü:
                      <select
                        value={newPitchType}
                        onChange={(e) => setNewPitchType(e.target.value as PitchTypeOption)}
                        style={{ width: "100%", padding: "0.45rem" }}
                      >
                        <option value="OUTDOOR_SYNTHETIC">Açık Suni Çim</option>
                        <option value="INDOOR_SYNTHETIC">Kapalı Suni Çim</option>
                        <option value="NATURAL_GRASS">Doğal Çim</option>
                      </select>
                    </label>
                    <label>
                      Kapasite (2–44 Oyuncu):
                      <input
                        type="number"
                        min={2}
                        max={44}
                        required
                        value={newPitchCapacity}
                        onChange={(e) => setNewPitchCapacity(Number(e.target.value))}
                        style={{ width: "100%", padding: "0.45rem" }}
                      />
                    </label>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem", alignItems: "end" }}>
                    <label>
                      Saha Ölçüsü:
                      <input
                        type="text"
                        placeholder="Örn: 30x50m"
                        value={newPitchDimensions}
                        onChange={(e) => setNewPitchDimensions(e.target.value)}
                        style={{ width: "100%", padding: "0.45rem" }}
                      />
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", paddingBottom: "0.45rem" }}>
                      <input
                        type="checkbox"
                        checked={newPitchHasLighting}
                        onChange={(e) => setNewPitchHasLighting(e.target.checked)}
                      />
                      Gece Aydınlatması Var
                    </label>
                  </div>

                  <label>
                    Saha Açıklaması:
                    <textarea
                      rows={2}
                      value={newPitchDescription}
                      onChange={(e) => setNewPitchDescription(e.target.value)}
                      placeholder="Zemin kalitesi, çatı durumu vb. açıklamalar"
                      style={{ width: "100%", padding: "0.45rem" }}
                    />
                  </label>

                  <label>
                    Özellikler (Virgülle ayırın):
                    <input
                      type="text"
                      value={newPitchFeatures}
                      onChange={(e) => setNewPitchFeatures(e.target.value)}
                      style={{ width: "100%", padding: "0.45rem" }}
                    />
                  </label>

                  <label>
                    Fotoğraf URL&apos;leri (Her satıra bir güvenli HTTPS URL):
                    <textarea
                      rows={2}
                      placeholder="https://images.unsplash.com/..."
                      value={newPitchPhotoUrls}
                      onChange={(e) => setNewPitchPhotoUrls(e.target.value)}
                      style={{ width: "100%", padding: "0.45rem" }}
                    />
                  </label>

                  <button type="submit" disabled={branches.length === 0} style={{ padding: "0.6rem", cursor: "pointer", fontWeight: 600 }}>
                    Saha Ekle
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* SEKME 4: HAFTALIK ÇALIŞMA SAATLERİ & FİYATLANDIRMA */}
          {activeTab === "schedule" && role === "OWNER" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
              <form onSubmit={handleSaveOpeningHours} style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "1.1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem", marginBottom: "0.85rem" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Haftalık Çalışma Saatleri & Seans Yapısı (12:00 – Ertesi Gün 05:00)</h3>
                    <p style={{ margin: "0.25rem 0 0", fontSize: "0.85rem", color: "#4b5563" }}>
                      05:00–12:00 arası platform kuralı gereği kapalıdır ve sunucu tarafında doğrulanır.
                    </p>
                  </div>
                  <label>
                    Kapsam:{" "}
                    <select value={hoursScopePitchId} onChange={(e) => setHoursScopePitchId(e.target.value)} style={{ padding: "0.4rem" }}>
                      <option value="">Tüm İşletme Varsayılanı</option>
                      {allPitches.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Saha Özel)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.9rem" }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid #d1d5db" }}>
                        <th style={{ padding: "0.45rem" }}>Gün</th>
                        <th style={{ padding: "0.45rem" }}>Kapalı</th>
                        <th style={{ padding: "0.45rem" }}>Açılış</th>
                        <th style={{ padding: "0.45rem" }}>Kapanış</th>
                        <th style={{ padding: "0.45rem" }}>Maç (dk)</th>
                        <th style={{ padding: "0.45rem" }}>Adım (dk)</th>
                        <th style={{ padding: "0.45rem" }}>Tampon (dk)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {weekRules.map((rule, idx) => {
                        const dayLabel = DAY_LABELS.find((d) => d.day === rule.dayOfWeek)?.label ?? String(rule.dayOfWeek);
                        return (
                          <tr key={rule.dayOfWeek} style={{ borderBottom: "1px solid #f3f4f6" }}>
                            <td style={{ padding: "0.45rem", fontWeight: 600 }}>{dayLabel}</td>
                            <td style={{ padding: "0.45rem" }}>
                              <input
                                type="checkbox"
                                checked={rule.isClosed}
                                onChange={(e) => {
                                  const next = [...weekRules];
                                  next[idx] = { ...rule, isClosed: e.target.checked };
                                  setWeekRules(next);
                                }}
                              />
                            </td>
                            <td style={{ padding: "0.45rem" }}>
                              <input
                                type="time"
                                disabled={rule.isClosed}
                                value={rule.openTime}
                                onChange={(e) => {
                                  const next = [...weekRules];
                                  next[idx] = { ...rule, openTime: e.target.value };
                                  setWeekRules(next);
                                }}
                              />
                            </td>
                            <td style={{ padding: "0.45rem" }}>
                              <input
                                type="time"
                                disabled={rule.isClosed}
                                value={rule.closeTime}
                                onChange={(e) => {
                                  const next = [...weekRules];
                                  next[idx] = { ...rule, closeTime: e.target.value };
                                  setWeekRules(next);
                                }}
                              />
                            </td>
                            <td style={{ padding: "0.45rem" }}>
                              <input
                                type="number"
                                min={30}
                                max={240}
                                value={rule.slotDurationMinutes}
                                onChange={(e) => {
                                  const next = [...weekRules];
                                  next[idx] = { ...rule, slotDurationMinutes: Number(e.target.value) };
                                  setWeekRules(next);
                                }}
                                style={{ width: 70 }}
                              />
                            </td>
                            <td style={{ padding: "0.45rem" }}>
                              <input
                                type="number"
                                min={15}
                                max={240}
                                value={rule.startIntervalMinutes}
                                onChange={(e) => {
                                  const next = [...weekRules];
                                  next[idx] = { ...rule, startIntervalMinutes: Number(e.target.value) };
                                  setWeekRules(next);
                                }}
                                style={{ width: 70 }}
                              />
                            </td>
                            <td style={{ padding: "0.45rem" }}>
                              <input
                                type="number"
                                min={0}
                                max={60}
                                value={rule.bufferDurationMinutes}
                                onChange={(e) => {
                                  const next = [...weekRules];
                                  next[idx] = { ...rule, bufferDurationMinutes: Number(e.target.value) };
                                  setWeekRules(next);
                                }}
                                style={{ width: 70 }}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <button type="submit" style={{ marginTop: "0.85rem", padding: "0.55rem 1.1rem", cursor: "pointer", fontWeight: 600 }}>
                  Haftalık Çalışma Saatlerini Kaydet
                </button>
              </form>

              <form onSubmit={handleSavePriceRules} style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "1.1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem", marginBottom: "0.85rem" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Gün / Saat / Saha Bazlı Fiyatlandırma</h3>
                    <p style={{ margin: "0.25rem 0 0", fontSize: "0.85rem", color: "#4b5563" }}>
                      Saha + gün özel kurallar genel kurallara göre önceliklidir. Rezervasyon anında fiyat sunucuda kuruş olarak yeniden hesaplanır.
                    </p>
                  </div>
                  <label>
                    Fiyat Kapsamı:{" "}
                    <select value={priceScopePitchId} onChange={(e) => setPriceScopePitchId(e.target.value)} style={{ padding: "0.4rem" }}>
                      <option value="">Tüm Sahalar (Genel Tarife)</option>
                      {allPitches.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Saha Özel Tarife)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                  {priceRows.map((row, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
                        gap: "0.6rem",
                        alignItems: "end",
                        padding: "0.6rem",
                        background: "#f9fafb",
                        borderRadius: 6,
                      }}
                    >
                      <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                        <span>Gün</span>
                        <select
                          value={row.dayOfWeek}
                          onChange={(e) => {
                            const next = [...priceRows];
                            next[idx] = { ...row, dayOfWeek: e.target.value };
                            setPriceRows(next);
                          }}
                          style={{ padding: "0.4rem" }}
                        >
                          <option value="">Tüm Günler</option>
                          {DAY_LABELS.map((d) => (
                            <option key={d.day} value={String(d.day)}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                        <span>Başlangıç Saati</span>
                        <select
                          value={row.startHour}
                          onChange={(e) => {
                            const next = [...priceRows];
                            next[idx] = { ...row, startHour: Number(e.target.value) };
                            setPriceRows(next);
                          }}
                          style={{ padding: "0.4rem" }}
                        >
                          {START_HOURS.map((h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, "0")}:00
                            </option>
                          ))}
                        </select>
                      </label>

                      <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                        <span>Bitiş Saati</span>
                        <select
                          value={row.endHour}
                          onChange={(e) => {
                            const next = [...priceRows];
                            next[idx] = { ...row, endHour: Number(e.target.value) };
                            setPriceRows(next);
                          }}
                          style={{ padding: "0.4rem" }}
                        >
                          {END_HOURS.map((h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, "0")}:00
                            </option>
                          ))}
                        </select>
                      </label>

                      <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                        <span>Saatlik Ücret (TL)</span>
                        <input
                          type="number"
                          min={1}
                          step="0.01"
                          required
                          value={row.priceTl}
                          onChange={(e) => {
                            const next = [...priceRows];
                            next[idx] = { ...row, priceTl: e.target.value };
                            setPriceRows(next);
                          }}
                          style={{ padding: "0.4rem" }}
                        />
                      </label>

                      <label style={{ display: "flex", alignItems: "center", gap: "0.35rem", paddingBottom: "0.4rem" }}>
                        <input
                          type="checkbox"
                          checked={row.isNightTariff}
                          onChange={(e) => {
                            const next = [...priceRows];
                            next[idx] = { ...row, isNightTariff: e.target.checked };
                            setPriceRows(next);
                          }}
                        />
                        Gece Tarifesi
                      </label>

                      {priceRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPriceRows(priceRows.filter((_, i) => i !== idx))}
                          style={{ padding: "0.4rem", cursor: "pointer" }}
                        >
                          Satırı Sil
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.85rem" }}>
                  <button
                    type="button"
                    onClick={() =>
                      setPriceRows([
                        ...priceRows,
                        { dayOfWeek: "6", startHour: 18, endHour: 5, priceTl: "2300", isNightTariff: true },
                      ])
                    }
                    style={{ padding: "0.55rem 0.95rem", cursor: "pointer" }}
                  >
                    + Yeni Fiyat Kuralı Ekle
                  </button>
                  <button type="submit" style={{ padding: "0.55rem 1.1rem", cursor: "pointer", fontWeight: 600 }}>
                    Fiyat Kurallarını Kaydet
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* SEKME 5: KAPORA, MAKBUZ, İADE VE UZLAŞTIRMA */}
          {activeTab === "payments" && (
            <section style={{ border: "1px solid #d1d5db", borderRadius: 8, padding: "1.1rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
                <h3 style={{ margin: 0 }}>İşletme Kapora ve Ödeme Kayıtları</h3>
                {role === "OWNER" && (
                  <button
                    type="button"
                    onClick={() => void handleRunTenantReconcile()}
                    style={{ padding: "0.45rem 0.9rem", cursor: "pointer", fontWeight: 600 }}
                  >
                    🔄 Ödeme Uzlaştırması Çalıştır
                  </button>
                )}
              </div>

              {tenantPayments.length === 0 ? (
                <p style={{ color: "#6b7280", margin: 0 }}>Henüz kapora veya ödeme kaydı bulunmuyor.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  {tenantPayments.map((item) => (
                    <div
                      key={item.bookingId}
                      style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "0.85rem", background: "#f9fafb" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                        <div>
                          <strong>
                            {item.pitchName} ({item.branchName}) • {item.businessDate} {item.localStartTime}–{item.localEndTime}
                          </strong>
                          {item.customerFullName && (
                            <span style={{ color: "#4b5563", marginLeft: "0.4rem" }}>
                              ({item.customerFullName})
                            </span>
                          )}
                          <div style={{ fontSize: "0.86rem", color: "#374151", marginTop: "0.2rem" }}>
                            Toplam: {kurusToTlString(item.totalPriceInCents)} • Kapora:{" "}
                            <strong>{kurusToTlString(item.depositPriceInCents)}</strong> • Kalan:{" "}
                            {kurusToTlString(item.remainingBalanceInCents)}
                          </div>
                          {item.deposit?.receiptNumber && (
                            <div style={{ fontSize: "0.82rem", color: "#166534", marginTop: "0.15rem" }}>
                              🧾 Makbuz: <code>{item.deposit.receiptNumber}</code>
                            </div>
                          )}
                          {item.deposit?.refundedAt && (
                            <div style={{ fontSize: "0.82rem", color: "#92400e", marginTop: "0.15rem" }}>
                              ↩ İade Edildi: {kurusToTlString(item.deposit.refundAmountInCents)} ({item.deposit.refundReason})
                            </div>
                          )}
                        </div>
                        <div style={{ textAlign: "right", fontSize: "0.85rem" }}>
                          <div>
                            <strong>{item.deposit?.statusLabel ?? "-"}</strong>
                          </div>
                          <div style={{ color: "#6b7280" }}>{item.bookingStatusLabel}</div>
                        </div>
                      </div>

                      {item.canRefund && (
                        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.65rem" }}>
                          <input
                            type="text"
                            placeholder="İade gerekçesi (en az 5 karakter, zorunlu)"
                            value={refundReasonById[item.bookingId] ?? ""}
                            onChange={(e) =>
                              setRefundReasonById((prev) => ({
                                ...prev,
                                [item.bookingId]: e.target.value,
                              }))
                            }
                            style={{ flex: "1 1 240px", padding: "0.4rem" }}
                          />
                          <button
                            type="button"
                            onClick={() => void handleAdminRefund(item.bookingId)}
                            style={{ padding: "0.4rem 0.85rem", color: "#92400e", cursor: "pointer" }}
                          >
                            Kapora İade Et
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === "waitlist" && (
            <section
              style={{
                border: "1px solid #d1d5db",
                borderRadius: 10,
                padding: "1.25rem",
                background: "#ffffff",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.75rem",
                  marginBottom: "1rem",
                }}
              >
                <div>
                  <h2 style={{ margin: 0 }}>Bekleme Listesi &amp; Yedek Teklifler ({selectedDate})</h2>
                  <p style={{ margin: "0.25rem 0 0", color: "#4b5563", fontSize: "0.9rem" }}>
                    Revize (kapora bekleyen) slotlara gelen yedek takım talepleri, sıra numaraları ve süreli teklif durumları.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleProcessWaitlist()}
                  style={{
                    padding: "0.5rem 0.95rem",
                    background: "#111827",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 6,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Süresi Dolanları &amp; Kuyruğu İşle
                </button>
              </div>

              {tenantWaitlist.length === 0 ? (
                <p style={{ color: "#6b7280" }}>
                  Seçili tarih ({selectedDate}) ve saha filtresi için bekleme listesi kaydı bulunmuyor.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "0.75rem" }}>
                  {tenantWaitlist.map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        border: "1px solid #e5e7eb",
                        borderRadius: 8,
                        padding: "0.9rem",
                        background: entry.status === "OFFERED" ? "#fffbeb" : "#f9fafb",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                        <div>
                          <strong>
                            #{entry.queuePosition} {entry.userFullName ?? "Müşteri"}
                          </strong>{" "}
                          • {entry.pitchName} ({entry.branchName}) • {entry.businessDate}{" "}
                          {entry.localStartTime}–{entry.localEndTime}
                          <div style={{ fontSize: "0.84rem", color: "#4b5563", marginTop: "0.2rem" }}>
                            {entry.activePosition !== null
                              ? `Aktif Sıra: #${entry.activePosition}`
                              : "Kuyrukta aktif değil"}
                            {entry.statusReason ? ` • ${entry.statusReason}` : ""}
                          </div>
                          {entry.latestOffer && (
                            <div style={{ fontSize: "0.83rem", color: "#92400e", marginTop: "0.25rem" }}>
                              Teklif: <strong>{entry.latestOffer.statusLabel}</strong> • Son Tarih:{" "}
                              {new Date(entry.latestOffer.expiresAt).toLocaleString("tr-TR", {
                                timeZone: "Europe/Istanbul",
                              })}
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            alignSelf: "flex-start",
                            padding: "0.2rem 0.55rem",
                            borderRadius: 6,
                            fontSize: "0.8rem",
                            fontWeight: 700,
                            background: "#e5e7eb",
                            color: "#111827",
                          }}
                        >
                          {entry.statusLabel}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
