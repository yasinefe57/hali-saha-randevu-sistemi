"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { kurusToTlString, tlToKurus } from "@halisaha/shared";
import { Badge, Button, Card, CardSkeleton, EmptyState } from "@/components/ui";
import {
  CalendarIcon,
  ClockIcon,
  DashboardIcon,
  MapPinIcon,
  PitchIcon,
  ShieldCheckIcon,
  WalletIcon,
} from "@/components/ui/Icons";
import { useToast } from "@/components/providers";
import {
  AdminBentoDashboard,
  OccupancyHeatmap,
  PendingApprovalsCenter,
  RegularTeamsPanel,
  type AdminReportMetrics,
} from "@/components/admin";

interface ActorMembership {
  tenantId: string;
  role: "OWNER" | "STAFF";
  isActive: boolean;
  tenantIsActive?: boolean;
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

interface TenantReportPayload {
  revenue: {
    totalBookingAmountKurus: number;
    collectedDepositKurus: number;
    refundedKurus: number;
    netCollectedKurus: number;
  };
  occupancy: {
    totalBookings: number;
    confirmedCount: number;
    pendingCount: number;
    cancelledCount: number;
    completedCount: number;
    noShowCount: number;
    cancellationRatePercent: number;
  };
  byPitch: Array<{
    pitchId: string;
    pitchName: string;
    bookingCount: number;
    revenueKurus: number;
  }>;
  rows: Array<{
    bookingId: string;
    date: string;
    startTime: string;
    endTime: string;
    pitchName: string;
    customerName: string;
    status: string;
    totalAmountKurus: number;
    depositAmountKurus: number;
  }>;
}

type AdminTab =
  | "overview"
  | "calendar"
  | "payments"
  | "waitlist"
  | "profile"
  | "pitches"
  | "schedule";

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

function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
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
  const toast = useToast();

  const [memberships, setMemberships] = useState<ActorMembership[]>([]);
  const [tenantId, setTenantId] = useState<string>("");
  const [role, setRole] = useState<"OWNER" | "STAFF" | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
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
  const [weeklyReport, setWeeklyReport] = useState<TenantReportPayload | null>(null);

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

  const notifySuccess = useCallback(
    (msg: string) => {
      setFeedback(msg);
      setErrorMsg(null);
      toast.success(msg);
    },
    [toast]
  );

  const notifyError = useCallback(
    (msg: string) => {
      setErrorMsg(msg);
      setFeedback(null);
      toast.error(msg);
    },
    [toast]
  );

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
          if (list[0].tenantIsActive === false) {
            setErrorMsg(
              "İşletme başvurunuz alındı ve şu an Platform Yöneticisi onayı bekliyor. Onaylandığında yönetim paneliniz otomatik olarak açılacaktır."
            );
            setLoading(false);
            return;
          }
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
      const weekFrom = shiftDateStr(selectedDate, -6);

      const [
        calRes,
        branchRes,
        pitchRes,
        hoursRes,
        pricesRes,
        bookingsRes,
        paymentsRes,
        waitlistRes,
        reportRes,
      ] = await Promise.all([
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
        fetch(
          `/api/tenants/${tenantId}/reports?from=${encodeURIComponent(weekFrom)}&to=${encodeURIComponent(selectedDate)}`
        ).catch(() => null),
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

      if (reportRes && reportRes.ok) {
        const repJson = (await reportRes.json()) as { data?: { report?: TenantReportPayload } };
        setWeeklyReport(repJson.data?.report ?? null);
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

  // Bento Dashboard canlı metrik hesaplamaları
  const dashboardStats = useMemo(() => {
    let occupiedSlots = 0;
    let bookableSlots = 0;

    for (const ps of schedules) {
      const targetDay = ps.days.find((d) => d.businessDate === selectedDate) ?? ps.days[0];
      if (!targetDay) continue;
      for (const s of targetDay.slots) {
        if (s.status === "AVAILABLE" || s.status === "OCCUPIED") {
          bookableSlots += 1;
          if (s.status === "OCCUPIED") occupiedSlots += 1;
        }
      }
    }

    const occupancyPercent =
      bookableSlots > 0 ? Math.round((occupiedSlots / bookableSlots) * 100) : 0;

    const pendingApprovalsCount = dayBookings.filter(
      (b) => b.booking.status === "DEPOSIT_PENDING" || b.booking.status === "HOLD"
    ).length;

    const activeWaitlistCount = tenantWaitlist.filter(
      (w) => w.status === "WAITING" || w.status === "OFFERED"
    ).length;

    const dailyRevenueKurus = dayBookings
      .filter((b) => b.booking.status === "CONFIRMED" || b.booking.status === "COMPLETED")
      .reduce((acc, b) => acc + b.booking.totalPriceInCents, 0);

    const fallbackDepositKurus = tenantPayments
      .filter((p) => p.deposit && p.deposit.paidAt && !p.deposit.refundedAt)
      .reduce((acc, p) => acc + p.depositPriceInCents, 0);

    const metrics: AdminReportMetrics = {
      dailyRevenueKurus,
      weeklyRevenueKurus:
        weeklyReport?.revenue.totalBookingAmountKurus ?? Math.max(dailyRevenueKurus, 0),
      collectedDepositKurus: weeklyReport?.revenue.collectedDepositKurus ?? fallbackDepositKurus,
      refundedKurus: weeklyReport?.revenue.refundedKurus ?? 0,
      netCollectedKurus: weeklyReport?.revenue.netCollectedKurus ?? fallbackDepositKurus,
      totalBookingsWeek: weeklyReport?.occupancy.totalBookings ?? dayBookings.length,
      confirmedWeek:
        (weeklyReport?.occupancy.confirmedCount ?? 0) +
        (weeklyReport?.occupancy.completedCount ?? 0),
      cancellationRatePercent: weeklyReport?.occupancy.cancellationRatePercent ?? 0,
      byPitch: weeklyReport?.byPitch ?? [],
    };

    return {
      occupiedSlots,
      bookableSlots,
      occupancyPercent,
      pendingApprovalsCount,
      activeWaitlistCount,
      metrics,
    };
  }, [schedules, selectedDate, dayBookings, tenantWaitlist, tenantPayments, weeklyReport]);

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
      notifyError(json.error?.message ?? "Saha bloklanamadı.");
      return;
    }

    notifySuccess("Saha belirtilen tarih aralığında başarıyla bloklandı.");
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
      notifyError(json.error?.message ?? "Blokaj kaldırılamadı.");
      return;
    }
    notifySuccess("Blokaj kaldırıldı ve slotlar yeniden açıldı.");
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
      notifyError(json.error?.message ?? "Manuel rezervasyon oluşturulamadı.");
      return;
    }

    notifySuccess("Manuel rezervasyon denetim kaydıyla birlikte oluşturuldu.");
    setManualSlotTarget(null);
    setManualCustomerName("");
    setManualCustomerPhone("");
    setManualReason("");
    setManualNotes("");
    await refreshData();
  }

  async function handleAdminStatusTransition(
    bookingId: string,
    targetStatus: "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW",
    explicitReason?: string
  ) {
    setFeedback(null);
    setErrorMsg(null);
    const reason = (explicitReason ?? transitionReasonById[bookingId] ?? "").trim();
    if (reason.length < 5) {
      notifyError("Durum değişikliği için en az 5 karakterlik gerekçe girmelisiniz.");
      return;
    }

    const res = await fetch(`/api/tenants/${tenantId}/bookings/${bookingId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: targetStatus, reason }),
    });

    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      notifyError(json.error?.message ?? "Rezervasyon durumu güncellenemedi.");
      return;
    }

    notifySuccess(`Rezervasyon durumu (${targetStatus}) güncellendi ve denetim geçmişine işlendi.`);
    setTransitionReasonById((prev) => ({ ...prev, [bookingId]: "" }));
    await refreshData();
  }

  async function handleAdminRefund(bookingId: string) {
    setFeedback(null);
    setErrorMsg(null);
    const reason = (refundReasonById[bookingId] ?? "").trim();
    if (reason.length < 5) {
      notifyError("Kapora iadesi için en az 5 karakterlik gerekçe girmelisiniz.");
      return;
    }

    const res = await fetch(`/api/payments/bookings/${encodeURIComponent(bookingId)}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      notifyError(json.error?.message ?? "Kapora iadesi yapılamadı.");
      return;
    }
    notifySuccess("Kapora iadesi tamamlandı ve denetim kaydına işlendi.");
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
      notifyError(json.error?.message ?? "Ödeme uzlaştırması çalıştırılamadı.");
      return;
    }
    notifySuccess(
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
        notifyError(json.error?.message ?? "İşletme profili güncellenemedi.");
        return;
      }
      notifySuccess("İşletme profili, iletişim/adres ve varsayılan seans ayarları kaydedildi.");
      await refreshData();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Geçersiz kapora değeri.");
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
      notifyError(json.error?.message ?? "Şube eklenemedi.");
      return;
    }
    setBranchName("");
    setBranchAddress("");
    setBranchDesc("");
    notifySuccess("Yeni şube başarıyla eklendi.");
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
      notifyError(json.error?.message ?? "Şube durumu güncellenemedi.");
      return;
    }
    notifySuccess(
      `"${branch.name}" şubesi ${!branch.isActive ? "aktifleştirildi" : "pasife alındı"}.`
    );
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
      notifyError(json.error?.message ?? "Saha eklenemedi.");
      return;
    }
    setNewPitchName("");
    setNewPitchDescription("");
    setNewPitchPhotoUrls("");
    notifySuccess("Yeni saha tüm özellik ve medya bilgileriyle eklendi.");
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
      notifyError(json.error?.message ?? "Saha durumu güncellenemedi.");
      return;
    }
    notifySuccess(
      `"${pitch.name}" sahası ${!pitch.isActive ? "aktifleştirildi" : "pasife alındı"}.`
    );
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
      notifyError(json.error?.message ?? "Çalışma saatleri güncellenemedi.");
      return;
    }
    notifySuccess("Haftalık çalışma saatleri ve maç/adım/tampon ayarları kaydedildi.");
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
        notifyError(json.error?.message ?? "Fiyat kuralları güncellenemedi.");
        return;
      }
      notifySuccess("Gün/saat/saha bazlı fiyat kuralları kuruş hassasiyetinde kaydedildi.");
      await refreshData();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Geçersiz TL tutarı.");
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
      notifyError(json.error?.message ?? "Bekleme listesi işlenemedi.");
      return;
    }
    notifySuccess(
      `Kuyruk işlendi: ${json.data.expiredBookingsCount} süresi dolan rezervasyon, ${json.data.expiredOffersCount} süresi dolan teklif temizlendi; ${json.data.issuedOffersCount} yeni teklif gönderildi.`
    );
    await refreshData();
  }

  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));
  const activePitchesCount = allPitches.filter((p) => p.isActive).length;

  return (
    <main className="admin-page">
      {/* Stadium Night Admin Hero Header */}
      <header className="admin-hero">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <Badge variant="emerald" dot>
              Tesis Komuta Merkezi
            </Badge>
            {role && <Badge variant={role === "OWNER" ? "amber" : "sky"}>{role === "OWNER" ? "İşletme Sahibi" : "Personel"}</Badge>}
          </div>
          <h1 className="admin-hero-title">
            {profName ? `${profName} — İşletme Paneli` : "İşletme, Saha ve Takvim Yönetimi"}
          </h1>
          <p className="admin-hero-subtitle">
            Anlık doluluk ısı haritası, hızlı onay merkezi, 12:00–05:00 takvim bloklamaları, kapora uzlaştırması ve müdavim takımlar.
          </p>
        </div>

        <div className="admin-hero-actions">
          {memberships.length > 1 && (
            <label className="admin-tenant-select">
              <span>İşletme:</span>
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
          )}
          <input
            type="date"
            aria-label="İşlem tarihi"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
          <Link href="/sahalar" className="ui-btn ui-btn-secondary ui-btn-sm">
            Müşteri Görünümü
          </Link>
          <Button size="sm" variant="primary" onClick={() => void refreshData()} loading={loading}>
            Yenile
          </Button>
        </div>
      </header>

      {errorMsg && (
        <div role="alert" className="admin-alert admin-alert-error">
          {errorMsg}
        </div>
      )}

      {feedback && (
        <div role="status" className="admin-alert admin-alert-success">
          {feedback}
        </div>
      )}

      {!tenantId && !loading && (
        <Card variant="bento">
          <EmptyState
            icon={<ShieldCheckIcon size={28} />}
            title="İşletme Paneli İçin Oturum Gerekli"
            description="Bu paneli görüntülemek için işletme sahibi (OWNER) veya yetkili personel (STAFF) hesabıyla giriş yapabilir ya da yeni bir işletme hesabı oluşturabilirsiniz."
            action={
              <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center" }}>
                <Link href="/isletme/giris" className="ui-btn ui-btn-primary">
                  İşletme Girişi Yap
                </Link>
                <Link href="/isletme/kayit" className="ui-btn ui-btn-secondary">
                  Yeni İşletme Hesabı Oluştur
                </Link>
                <Link href="/giris" className="ui-btn ui-btn-ghost">
                  Müşteri Girişi
                </Link>
              </div>
            }
          />
        </Card>
      )}

      {tenantId && (
        <>
          {/* Sekme Navigasyonu */}
          <nav className="admin-tabs-bar" aria-label="İşletme paneli sekmeleri">
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`admin-tab-btn ${activeTab === "overview" ? "active" : ""}`}
            >
              <DashboardIcon size={16} />
              <span>Genel Bakış</span>
              {dashboardStats.pendingApprovalsCount > 0 && (
                <span className="admin-tab-count tabular-nums">
                  {dashboardStats.pendingApprovalsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("calendar")}
              className={`admin-tab-btn ${activeTab === "calendar" ? "active" : ""}`}
            >
              <CalendarIcon size={16} />
              <span>Takvim &amp; Bloklama</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("payments")}
              className={`admin-tab-btn ${activeTab === "payments" ? "active" : ""}`}
            >
              <WalletIcon size={16} />
              <span>Kapora &amp; Ödemeler</span>
              <span className="admin-tab-count tabular-nums">{tenantPayments.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("waitlist")}
              className={`admin-tab-btn ${activeTab === "waitlist" ? "active" : ""}`}
            >
              <ClockIcon size={16} />
              <span>Bekleme Listesi</span>
              <span className="admin-tab-count tabular-nums">{tenantWaitlist.length}</span>
            </button>
            {role === "OWNER" && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("profile")}
                  className={`admin-tab-btn ${activeTab === "profile" ? "active" : ""}`}
                >
                  <MapPinIcon size={16} />
                  <span>İşletme &amp; Şubeler</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("pitches")}
                  className={`admin-tab-btn ${activeTab === "pitches" ? "active" : ""}`}
                >
                  <PitchIcon size={16} />
                  <span>Sahalar</span>
                  <span className="admin-tab-count tabular-nums">{allPitches.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("schedule")}
                  className={`admin-tab-btn ${activeTab === "schedule" ? "active" : ""}`}
                >
                  <ClockIcon size={16} />
                  <span>Saatler &amp; Fiyatlar</span>
                </button>
              </>
            )}
          </nav>

          {/* SEKME 0: GENEL BAKIŞ (BENTO DASHBOARD + ISI HARİTASI + HIZLI ONAY + MÜDAVİM TAKIMLAR) */}
          {activeTab === "overview" && (
            <>
              <AdminBentoDashboard
                tenantId={tenantId}
                selectedDate={selectedDate}
                occupancyPercent={dashboardStats.occupancyPercent}
                occupiedSlotsCount={dashboardStats.occupiedSlots}
                totalBookableSlotsCount={dashboardStats.bookableSlots}
                pendingApprovalsCount={dashboardStats.pendingApprovalsCount}
                activeWaitlistCount={dashboardStats.activeWaitlistCount}
                metrics={dashboardStats.metrics}
                activePitchesCount={activePitchesCount}
                totalPitchesCount={allPitches.length}
                onJumpTab={(tab) => setActiveTab(tab)}
              />

              <OccupancyHeatmap schedules={schedules} selectedDate={selectedDate} />

              <div className="admin-overview-split">
                <PendingApprovalsCenter
                  bookings={dayBookings}
                  selectedDate={selectedDate}
                  onQuickAction={(id, status, reason) =>
                    handleAdminStatusTransition(id, status, reason)
                  }
                  onOpenCalendarTab={() => setActiveTab("calendar")}
                />

                <RegularTeamsPanel reportRows={weeklyReport?.rows} />
              </div>
            </>
          )}

          {/* SEKME 1: ADMİN TAKVİMİ & MANUEL BLOKLAMA */}
          {activeTab === "calendar" && (
            <>
              <Card variant="bento">
                <div className="admin-section-header" style={{ marginBottom: "0.85rem" }}>
                  <div>
                    <h2 className="admin-section-title">Manuel Saha Bloklama</h2>
                    <p className="admin-section-desc">
                      Bakım, özel turnuva veya hava durumu nedeniyle tek sahayı veya tüm tesisi kapatın.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleCreateBlackout} className="admin-form-grid">
                  <label className="admin-form-field">
                    <span>Blokaj Kapsamı</span>
                    <select value={blockPitchId} onChange={(e) => setBlockPitchId(e.target.value)}>
                      <option value="">Tüm Sahalar (Genel Tesis Blokajı)</option>
                      {allPitches.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="admin-form-field">
                    <span>Başlangıç</span>
                    <input
                      type="datetime-local"
                      required
                      value={blockStartLocal}
                      onChange={(e) => setBlockStartLocal(e.target.value)}
                    />
                  </label>

                  <label className="admin-form-field">
                    <span>Bitiş</span>
                    <input
                      type="datetime-local"
                      required
                      value={blockEndLocal}
                      onChange={(e) => setBlockEndLocal(e.target.value)}
                    />
                  </label>

                  <label className="admin-form-field">
                    <span>Bloklama Gerekçesi (Zorunlu)</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      placeholder="Örn: Çim bakımı / Özel turnuva"
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                    />
                  </label>

                  <Button type="submit" variant="amber">
                    Sahayı Blokla
                  </Button>
                </form>
              </Card>

              <Card variant="glass" padding="sm">
                <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap" }}>
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                    />
                    <select
                      value={filterPitchId}
                      onChange={(e) => setFilterPitchId(e.target.value)}
                    >
                      <option value="">Tüm Sahalar</option>
                      {allPitches.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="admin-segmented">
                    <button
                      type="button"
                      onClick={() => setViewMode("day")}
                      className={`admin-seg-btn ${viewMode === "day" ? "active" : ""}`}
                    >
                      Günlük
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("week")}
                      className={`admin-seg-btn ${viewMode === "week" ? "active" : ""}`}
                    >
                      Haftalık (7 Gün)
                    </button>
                  </div>
                </div>
              </Card>

              {loading ? (
                <div style={{ display: "grid", gap: "1rem" }}>
                  <CardSkeleton />
                  <CardSkeleton />
                </div>
              ) : schedules.length === 0 ? (
                <Card variant="bento">
                  <EmptyState
                    icon={<PitchIcon size={26} />}
                    title="Henüz tanımlı saha bulunmuyor"
                    description="Sahalar sekmesinden ilk halısahanızı tanımlayarak takvimi aktif hale getirebilirsiniz."
                  />
                </Card>
              ) : (
                schedules.map(({ pitch, branchName, days }) => (
                  <Card key={pitch.id} variant="bento">
                    <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", marginBottom: "0.95rem" }}>
                      <h3 style={{ margin: 0 }}>{pitch.name}</h3>
                      <Badge variant="neutral">{branchName}</Badge>
                      {!pitch.isActive && <Badge variant="danger">Pasif Saha</Badge>}
                    </div>

                    {days.map((day) => (
                      <div key={day.businessDate} style={{ marginBottom: "1.1rem" }}>
                        <div style={{ fontWeight: 700, fontSize: "0.9rem", marginBottom: "0.55rem", color: "var(--text-secondary)" }} className="tabular-nums">
                          📅 {day.businessDate} ({day.isDayClosed ? "Kapalı Gün" : `${day.openTime} – ${day.closeTime}`})
                        </div>
                        <div className="admin-slot-grid">
                          {day.slots.map((slot) => {
                            const statusCls =
                              slot.status === "AVAILABLE"
                                ? "admin-slot-available"
                                : slot.status === "OCCUPIED"
                                  ? "admin-slot-occupied"
                                  : slot.status === "BLACKOUT"
                                    ? "admin-slot-blackout"
                                    : "admin-slot-closed";
                            return (
                              <div key={slot.startTimeUtc} className={`admin-slot-card ${statusCls}`}>
                                <div style={{ fontWeight: 800, fontSize: "0.92rem" }} className="tabular-nums">
                                  {slot.localStartTime} – {slot.localEndTime}
                                </div>
                                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                                  {slot.statusLabel}
                                </div>
                                {slot.bookedByLabel && (
                                  <div style={{ fontSize: "0.78rem", color: "var(--danger-bright)", fontWeight: 600 }}>
                                    👤 {slot.bookedByLabel}
                                  </div>
                                )}
                                {slot.priceInCents !== null && (
                                  <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--primary-bright)" }} className="tabular-nums">
                                    {kurusToTlString(slot.priceInCents)}
                                  </div>
                                )}
                                {slot.status === "AVAILABLE" && (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    style={{ marginTop: "0.35rem" }}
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
                                  >
                                    + Manuel Rezervasyon
                                  </Button>
                                )}
                                {slot.status === "BLACKOUT" && slot.blackoutId && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    style={{ marginTop: "0.35rem" }}
                                    onClick={() => void handleDeleteBlackout(slot.blackoutId!)}
                                  >
                                    Blokajı Kaldır
                                  </Button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </Card>
                ))
              )}

              {manualSlotTarget && (
                <Card variant="highlight">
                  <form onSubmit={handleCreateManualBooking}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.9rem", flexWrap: "wrap" }}>
                      <div>
                        <Badge variant="emerald">Manuel Kayıt</Badge>
                        <h3 style={{ margin: "0.3rem 0 0" }} className="tabular-nums">
                          {manualSlotTarget.pitchName} ({manualSlotTarget.businessDate}{" "}
                          {manualSlotTarget.localStartTime} – {manualSlotTarget.localEndTime})
                        </h3>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => setManualSlotTarget(null)}>
                        Kapat
                      </Button>
                    </div>

                    <div className="admin-form-grid">
                      <label className="admin-form-field">
                        <span>Müşteri / Takım Adı (Zorunlu)</span>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={manualCustomerName}
                          onChange={(e) => setManualCustomerName(e.target.value)}
                          placeholder="Örn: Moda Yıldızları"
                        />
                      </label>
                      <label className="admin-form-field">
                        <span>Telefon (İsteğe Bağlı)</span>
                        <input
                          type="text"
                          value={manualCustomerPhone}
                          onChange={(e) => setManualCustomerPhone(e.target.value)}
                          placeholder="+905551112233"
                        />
                      </label>
                      <label className="admin-form-field">
                        <span>Başlangıç Durumu</span>
                        <select
                          value={manualInitialStatus}
                          onChange={(e) =>
                            setManualInitialStatus(e.target.value as "DEPOSIT_PENDING" | "CONFIRMED")
                          }
                        >
                          <option value="DEPOSIT_PENDING">Revize (Kapora Bekleniyor)</option>
                          <option value="CONFIRMED">Kesinleşti (Elden Kapora Alındı)</option>
                        </select>
                      </label>
                      <label className="admin-form-field">
                        <span>Manuel Kayıt Gerekçesi (Zorunlu)</span>
                        <input
                          type="text"
                          required
                          minLength={5}
                          value={manualReason}
                          onChange={(e) => setManualReason(e.target.value)}
                          placeholder="Örn: Telefonla aradı, gişede nakit kapora"
                        />
                      </label>
                      <label className="admin-form-field">
                        <span>Ek Not</span>
                        <input
                          type="text"
                          value={manualNotes}
                          onChange={(e) => setManualNotes(e.target.value)}
                        />
                      </label>
                    </div>

                    <div style={{ marginTop: "1rem" }}>
                      <Button type="submit" variant="primary">
                        Manuel Rezervasyonu Kaydet
                      </Button>
                    </div>
                  </form>
                </Card>
              )}

              {/* Seçili Günün Rezervasyon Operasyonları & Denetim Geçmişi */}
              <Card variant="bento">
                <div className="admin-section-header">
                  <div>
                    <h2 className="admin-section-title">
                      Seçili Gün Rezervasyonları ve Durum Yönetimi ({selectedDate})
                    </h2>
                    <p className="admin-section-desc">
                      Tüm durum geçişleri gerekçeli olarak denetim geçmişine (audit trail) kaydedilir.
                    </p>
                  </div>
                  <Badge variant="neutral">{dayBookings.length} Kayıt</Badge>
                </div>

                {dayBookings.length === 0 ? (
                  <p className="admin-empty-inline">Bu tarihte henüz rezervasyon kaydı bulunmuyor.</p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                    {dayBookings.map(({ booking: b, events }) => {
                      const isTerminal =
                        b.status === "CANCELLED" ||
                        b.status === "EXPIRED" ||
                        b.status === "COMPLETED" ||
                        b.status === "NO_SHOW";

                      return (
                        <div key={b.id} className="admin-list-card">
                          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                            <div>
                              <strong className="tabular-nums">
                                {b.pitchName} • {b.localStartTime} – {b.localEndTime}
                              </strong>{" "}
                              <span style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>
                                ({b.userFullName ?? "Müşteri"})
                              </span>
                              <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)", marginTop: "0.25rem" }} className="tabular-nums">
                                Toplam: <strong>{kurusToTlString(b.totalPriceInCents)}</strong> • Kapora:{" "}
                                <strong style={{ color: "var(--primary-bright)" }}>
                                  {kurusToTlString(b.depositPriceInCents)}
                                </strong>
                              </div>
                              {b.notes && (
                                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                                  📝 {b.notes}
                                </div>
                              )}
                            </div>
                            <Badge
                              variant={
                                b.status === "CONFIRMED" || b.status === "COMPLETED"
                                  ? "emerald"
                                  : b.status === "DEPOSIT_PENDING" || b.status === "HOLD"
                                    ? "amber"
                                    : "danger"
                              }
                            >
                              {b.statusLabel}
                            </Badge>
                          </div>

                          {!isTerminal && (
                            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center", marginTop: "0.35rem" }}>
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
                                style={{ flex: "1 1 240px" }}
                              />
                              {b.status === "DEPOSIT_PENDING" && (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  onClick={() => void handleAdminStatusTransition(b.id, "CONFIRMED")}
                                >
                                  Kesinleştir
                                </Button>
                              )}
                              {b.status === "CONFIRMED" && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() => void handleAdminStatusTransition(b.id, "COMPLETED")}
                                  >
                                    Tamamlandı (Geldi)
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="amber"
                                    onClick={() => void handleAdminStatusTransition(b.id, "NO_SHOW")}
                                  >
                                    Gelinmedi (No-Show)
                                  </Button>
                                </>
                              )}
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => void handleAdminStatusTransition(b.id, "CANCELLED")}
                              >
                                İptal Et
                              </Button>
                            </div>
                          )}

                          {events.length > 0 && (
                            <details style={{ marginTop: "0.3rem", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                              <summary style={{ cursor: "pointer", fontWeight: 600 }}>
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
              </Card>
            </>
          )}

          {/* SEKME 2: İŞLETME PROFİLİ VE ŞUBELER */}
          {activeTab === "profile" && role === "OWNER" && (
            <div className="admin-two-col">
              <Card variant="bento">
                <form onSubmit={handleSaveTenantProfile} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                  <h3 style={{ margin: 0 }}>İşletme Profili, İletişim ve Seans Varsayılanları</h3>
                  <label className="admin-form-field">
                    <span>İşletme Adı</span>
                    <input type="text" required minLength={2} value={profName} onChange={(e) => setProfName(e.target.value)} />
                  </label>
                  <label className="admin-form-field">
                    <span>Açıklama</span>
                    <textarea rows={2} value={profDesc} onChange={(e) => setProfDesc(e.target.value)} />
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                    <label className="admin-form-field">
                      <span>İletişim E-posta</span>
                      <input type="email" value={profEmail} onChange={(e) => setProfEmail(e.target.value)} />
                    </label>
                    <label className="admin-form-field">
                      <span>İletişim Telefonu</span>
                      <input type="text" placeholder="+902165550000" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                    <label className="admin-form-field">
                      <span>İl</span>
                      <input type="text" value={profCity} onChange={(e) => setProfCity(e.target.value)} />
                    </label>
                    <label className="admin-form-field">
                      <span>İlçe</span>
                      <input type="text" value={profDistrict} onChange={(e) => setProfDistrict(e.target.value)} />
                    </label>
                  </div>
                  <label className="admin-form-field">
                    <span>Açık Adres</span>
                    <input type="text" value={profAddress} onChange={(e) => setProfAddress(e.target.value)} />
                  </label>
                  <label className="admin-form-field">
                    <span>Logo URL (HTTPS veya /...)</span>
                    <input type="text" placeholder="https://..." value={profLogoUrl} onChange={(e) => setProfLogoUrl(e.target.value)} />
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                    <label className="admin-form-field">
                      <span>Kapora Modeli</span>
                      <select value={profDepositType} onChange={(e) => setProfDepositType(e.target.value as "PERCENTAGE" | "FIXED")}>
                        <option value="PERCENTAGE">Yüzde (%)</option>
                        <option value="FIXED">Sabit Tutar (TL)</option>
                      </select>
                    </label>
                    <label className="admin-form-field">
                      <span>{profDepositType === "PERCENTAGE" ? "Kapora Oranı (%)" : "Sabit Kapora (TL)"}</span>
                      <input type="number" min={1} required value={profDepositInput} onChange={(e) => setProfDepositInput(e.target.value)} />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                    <label className="admin-form-field">
                      <span>Kapora Son Ödeme (dk)</span>
                      <input type="number" min={5} max={60} value={profDepositTimeLimit} onChange={(e) => setProfDepositTimeLimit(Number(e.target.value))} />
                    </label>
                    <label className="admin-form-field">
                      <span>Hold / Kilit Süresi (dk)</span>
                      <input type="number" min={2} max={15} value={profHoldTimeLimit} onChange={(e) => setProfHoldTimeLimit(Number(e.target.value))} />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.55rem" }}>
                    <label className="admin-form-field">
                      <span>Maç (dk)</span>
                      <input type="number" min={30} max={240} value={profSlotDuration} onChange={(e) => setProfSlotDuration(Number(e.target.value))} />
                    </label>
                    <label className="admin-form-field">
                      <span>Adım (dk)</span>
                      <input type="number" min={15} max={240} value={profStartInterval} onChange={(e) => setProfStartInterval(Number(e.target.value))} />
                    </label>
                    <label className="admin-form-field">
                      <span>Tampon (dk)</span>
                      <input type="number" min={0} max={60} value={profBufferMinutes} onChange={(e) => setProfBufferMinutes(Number(e.target.value))} />
                    </label>
                  </div>
                  <Button type="submit" variant="primary" fullWidth>
                    İşletme Profilini Kaydet
                  </Button>
                </form>
              </Card>

              <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                <Card variant="bento">
                  <h3 style={{ marginTop: 0 }}>Mevcut Şubeler ({branches.length})</h3>
                  {branches.length === 0 ? (
                    <p className="admin-empty-inline">Henüz şube eklenmedi.</p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                      {branches.map((b) => (
                        <div key={b.id} className="admin-list-card" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                              <strong>{b.name}</strong>
                              <Badge variant={b.isActive ? "emerald" : "neutral"}>
                                {b.isActive ? "Aktif" : "Pasif"}
                              </Badge>
                            </div>
                            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                              {b.district}/{b.city} {b.address ? `• ${b.address}` : ""} {b.phone ? `• ${b.phone}` : ""}
                            </div>
                          </div>
                          <Button size="sm" variant="secondary" onClick={() => void handleToggleBranchActive(b)}>
                            {b.isActive ? "Pasife Al" : "Aktifleştir"}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card variant="bento">
                  <form onSubmit={handleCreateBranch} style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                    <h3 style={{ margin: 0 }}>Yeni Şube Ekle</h3>
                    <label className="admin-form-field">
                      <span>Şube Adı</span>
                      <input type="text" required minLength={2} placeholder="Örn: Ataşehir Şubesi" value={branchName} onChange={(e) => setBranchName(e.target.value)} />
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                      <label className="admin-form-field">
                        <span>İl</span>
                        <input type="text" required minLength={2} value={branchCity} onChange={(e) => setBranchCity(e.target.value)} />
                      </label>
                      <label className="admin-form-field">
                        <span>İlçe</span>
                        <input type="text" required minLength={2} value={branchDistrict} onChange={(e) => setBranchDistrict(e.target.value)} />
                      </label>
                    </div>
                    <label className="admin-form-field">
                      <span>Açık Adres</span>
                      <input type="text" value={branchAddress} onChange={(e) => setBranchAddress(e.target.value)} />
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                      <label className="admin-form-field">
                        <span>Telefon</span>
                        <input type="text" placeholder="+902165550000" value={branchPhone} onChange={(e) => setBranchPhone(e.target.value)} />
                      </label>
                      <label className="admin-form-field">
                        <span>E-posta</span>
                        <input type="email" value={branchEmail} onChange={(e) => setBranchEmail(e.target.value)} />
                      </label>
                    </div>
                    <label className="admin-form-field">
                      <span>Şube Açıklaması</span>
                      <input type="text" value={branchDesc} onChange={(e) => setBranchDesc(e.target.value)} />
                    </label>
                    <Button type="submit" variant="primary" fullWidth>
                      Şube Oluştur
                    </Button>
                  </form>
                </Card>
              </div>
            </div>
          )}

          {/* SEKME 3: SAHALAR */}
          {activeTab === "pitches" && role === "OWNER" && (
            <div className="admin-two-col">
              <Card variant="bento">
                <h3 style={{ marginTop: 0 }}>Tanımlı Sahalar ({allPitches.length})</h3>
                {allPitches.length === 0 ? (
                  <p className="admin-empty-inline">
                    Henüz saha eklenmemiş. Önce bir şube oluşturup saha tanımlayabilirsiniz.
                  </p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                    {allPitches.map((p) => (
                      <div key={p.id} className="admin-list-card">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                            <strong>{p.name}</strong>
                            <Badge variant={p.isActive ? "emerald" : "danger"}>
                              {p.isActive ? "Aktif" : "Pasif"}
                            </Badge>
                          </div>
                          <Button size="sm" variant="secondary" onClick={() => void handleTogglePitchActive(p)}>
                            {p.isActive ? "Pasife Al" : "Aktifleştir"}
                          </Button>
                        </div>
                        <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                          Şube: {branchNameById.get(p.branchId) ?? p.branchId} • {PITCH_TYPE_LABELS[p.pitchType]} • {p.capacity} Kişi
                          {p.dimensions ? ` • ${p.dimensions}` : ""}
                          {p.hasLighting ? " • 💡 Aydınlatmalı" : ""}
                        </div>
                        {p.description && (
                          <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>{p.description}</div>
                        )}
                        {p.features.length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                            {p.features.map((f) => (
                              <Badge key={f} variant="sky">
                                {f}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card variant="bento">
                <form onSubmit={handleAddPitch} style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
                  <h3 style={{ margin: 0 }}>Yeni Saha Tanımla</h3>
                  <label className="admin-form-field">
                    <span>Bağlı Şube</span>
                    <select
                      value={newPitchBranchId}
                      onChange={(e) => setNewPitchBranchId(e.target.value)}
                      required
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

                  <label className="admin-form-field">
                    <span>Saha Adı</span>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newPitchName}
                      onChange={(e) => setNewPitchName(e.target.value)}
                      placeholder="Örn: Saha 3 (Kapalı Suni Çim)"
                    />
                  </label>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                    <label className="admin-form-field">
                      <span>Saha Türü</span>
                      <select
                        value={newPitchType}
                        onChange={(e) => setNewPitchType(e.target.value as PitchTypeOption)}
                      >
                        <option value="OUTDOOR_SYNTHETIC">Açık Suni Çim</option>
                        <option value="INDOOR_SYNTHETIC">Kapalı Suni Çim</option>
                        <option value="NATURAL_GRASS">Doğal Çim</option>
                      </select>
                    </label>
                    <label className="admin-form-field">
                      <span>Kapasite (2–44 Oyuncu)</span>
                      <input
                        type="number"
                        min={2}
                        max={44}
                        required
                        value={newPitchCapacity}
                        onChange={(e) => setNewPitchCapacity(Number(e.target.value))}
                      />
                    </label>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem", alignItems: "end" }}>
                    <label className="admin-form-field">
                      <span>Saha Ölçüsü</span>
                      <input
                        type="text"
                        placeholder="Örn: 30x50m"
                        value={newPitchDimensions}
                        onChange={(e) => setNewPitchDimensions(e.target.value)}
                      />
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", paddingBottom: "0.55rem", fontSize: "0.86rem" }}>
                      <input
                        type="checkbox"
                        checked={newPitchHasLighting}
                        onChange={(e) => setNewPitchHasLighting(e.target.checked)}
                      />
                      Gece Aydınlatması Var
                    </label>
                  </div>

                  <label className="admin-form-field">
                    <span>Saha Açıklaması</span>
                    <textarea
                      rows={2}
                      value={newPitchDescription}
                      onChange={(e) => setNewPitchDescription(e.target.value)}
                      placeholder="Zemin kalitesi, çatı durumu vb. açıklamalar"
                    />
                  </label>

                  <label className="admin-form-field">
                    <span>Özellikler (Virgülle ayırın)</span>
                    <input
                      type="text"
                      value={newPitchFeatures}
                      onChange={(e) => setNewPitchFeatures(e.target.value)}
                    />
                  </label>

                  <label className="admin-form-field">
                    <span>Fotoğraf URL&apos;leri (Her satıra bir güvenli HTTPS URL)</span>
                    <textarea
                      rows={2}
                      placeholder="https://images.unsplash.com/..."
                      value={newPitchPhotoUrls}
                      onChange={(e) => setNewPitchPhotoUrls(e.target.value)}
                    />
                  </label>

                  <Button type="submit" variant="primary" fullWidth disabled={branches.length === 0}>
                    Saha Ekle
                  </Button>
                </form>
              </Card>
            </div>
          )}

          {/* SEKME 4: HAFTALIK ÇALIŞMA SAATLERİ & FİYATLANDIRMA */}
          {activeTab === "schedule" && role === "OWNER" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.35rem" }}>
              <Card variant="bento">
                <form onSubmit={handleSaveOpeningHours}>
                  <div className="admin-section-header">
                    <div>
                      <h2 className="admin-section-title">
                        Haftalık Çalışma Saatleri &amp; Seans Yapısı (12:00 – Ertesi Gün 05:00)
                      </h2>
                      <p className="admin-section-desc">
                        05:00–12:00 arası platform kuralı gereği kapalıdır ve sunucu tarafında doğrulanır.
                      </p>
                    </div>
                    <label className="admin-tenant-select">
                      <span>Kapsam:</span>
                      <select
                        value={hoursScopePitchId}
                        onChange={(e) => setHoursScopePitchId(e.target.value)}
                      >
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
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Gün</th>
                          <th>Kapalı</th>
                          <th>Açılış</th>
                          <th>Kapanış</th>
                          <th>Maç (dk)</th>
                          <th>Adım (dk)</th>
                          <th>Tampon (dk)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {weekRules.map((rule, idx) => {
                          const dayLabel =
                            DAY_LABELS.find((d) => d.day === rule.dayOfWeek)?.label ??
                            String(rule.dayOfWeek);
                          return (
                            <tr key={rule.dayOfWeek}>
                              <td style={{ fontWeight: 700 }}>{dayLabel}</td>
                              <td>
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
                              <td>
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
                              <td>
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
                              <td>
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
                                  style={{ width: 82 }}
                                />
                              </td>
                              <td>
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
                                  style={{ width: 82 }}
                                />
                              </td>
                              <td>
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
                                  style={{ width: 82 }}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginTop: "1rem" }}>
                    <Button type="submit" variant="primary">
                      Haftalık Çalışma Saatlerini Kaydet
                    </Button>
                  </div>
                </form>
              </Card>

              <Card variant="bento">
                <form onSubmit={handleSavePriceRules}>
                  <div className="admin-section-header">
                    <div>
                      <h2 className="admin-section-title">Gün / Saat / Saha Bazlı Fiyatlandırma</h2>
                      <p className="admin-section-desc">
                        Saha + gün özel kurallar genel kurallara göre önceliklidir. Rezervasyon anında fiyat sunucuda kuruş olarak yeniden hesaplanır.
                      </p>
                    </div>
                    <label className="admin-tenant-select">
                      <span>Fiyat Kapsamı:</span>
                      <select
                        value={priceScopePitchId}
                        onChange={(e) => setPriceScopePitchId(e.target.value)}
                      >
                        <option value="">Tüm Sahalar (Genel Tarife)</option>
                        {allPitches.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (Saha Özel Tarife)
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                    {priceRows.map((row, idx) => (
                      <div key={idx} className="admin-list-card">
                        <div className="admin-form-grid">
                          <label className="admin-form-field">
                            <span>Gün</span>
                            <select
                              value={row.dayOfWeek}
                              onChange={(e) => {
                                const next = [...priceRows];
                                next[idx] = { ...row, dayOfWeek: e.target.value };
                                setPriceRows(next);
                              }}
                            >
                              <option value="">Tüm Günler</option>
                              {DAY_LABELS.map((d) => (
                                <option key={d.day} value={String(d.day)}>
                                  {d.label}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="admin-form-field">
                            <span>Başlangıç Saati</span>
                            <select
                              value={row.startHour}
                              onChange={(e) => {
                                const next = [...priceRows];
                                next[idx] = { ...row, startHour: Number(e.target.value) };
                                setPriceRows(next);
                              }}
                            >
                              {START_HOURS.map((h) => (
                                <option key={h} value={h}>
                                  {String(h).padStart(2, "0")}:00
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="admin-form-field">
                            <span>Bitiş Saati</span>
                            <select
                              value={row.endHour}
                              onChange={(e) => {
                                const next = [...priceRows];
                                next[idx] = { ...row, endHour: Number(e.target.value) };
                                setPriceRows(next);
                              }}
                            >
                              {END_HOURS.map((h) => (
                                <option key={h} value={h}>
                                  {String(h).padStart(2, "0")}:00
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="admin-form-field">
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
                            />
                          </label>

                          <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", paddingBottom: "0.55rem", fontSize: "0.85rem" }}>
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
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => setPriceRows(priceRows.filter((_, i) => i !== idx))}
                            >
                              Satırı Sil
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "1rem" }}>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setPriceRows([
                          ...priceRows,
                          { dayOfWeek: "6", startHour: 18, endHour: 5, priceTl: "2300", isNightTariff: true },
                        ])
                      }
                    >
                      + Yeni Fiyat Kuralı Ekle
                    </Button>
                    <Button type="submit" variant="primary">
                      Fiyat Kurallarını Kaydet
                    </Button>
                  </div>
                </form>
              </Card>
            </div>
          )}

          {/* SEKME 5: KAPORA, MAKBUZ, İADE VE UZLAŞTIRMA */}
          {activeTab === "payments" && (
            <Card variant="bento">
              <div className="admin-section-header">
                <div>
                  <h2 className="admin-section-title">İşletme Kapora ve Ödeme Kayıtları</h2>
                  <p className="admin-section-desc">
                    Kuruş hassasiyetinde tahsilat, makbuz numaraları, kapora iadeleri ve sağlayıcı uzlaştırması.
                  </p>
                </div>
                {role === "OWNER" && (
                  <Button variant="secondary" onClick={() => void handleRunTenantReconcile()}>
                    🔄 Ödeme Uzlaştırması Çalıştır
                  </Button>
                )}
              </div>

              {tenantPayments.length === 0 ? (
                <EmptyState
                  icon={<WalletIcon size={26} />}
                  title="Henüz ödeme kaydı yok"
                  description="Müşteriler kapora ödedikçe makbuz ve iade kayıtları burada listelenecektir."
                />
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  {tenantPayments.map((item) => (
                    <div key={item.bookingId} className="admin-list-card">
                      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.65rem" }}>
                        <div>
                          <strong className="tabular-nums">
                            {item.pitchName} ({item.branchName}) • {item.businessDate}{" "}
                            {item.localStartTime}–{item.localEndTime}
                          </strong>
                          {item.customerFullName && (
                            <span style={{ color: "var(--text-muted)", marginLeft: "0.45rem" }}>
                              ({item.customerFullName})
                            </span>
                          )}
                          <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginTop: "0.25rem" }} className="tabular-nums">
                            Toplam: {kurusToTlString(item.totalPriceInCents)} • Kapora:{" "}
                            <strong style={{ color: "var(--primary-bright)" }}>
                              {kurusToTlString(item.depositPriceInCents)}
                            </strong>{" "}
                            • Kalan: {kurusToTlString(item.remainingBalanceInCents)}
                          </div>
                          {item.deposit?.receiptNumber && (
                            <div style={{ fontSize: "0.8rem", color: "var(--primary-bright)", marginTop: "0.2rem" }}>
                              🧾 Makbuz: <code className="font-mono">{item.deposit.receiptNumber}</code>
                            </div>
                          )}
                          {item.deposit?.refundedAt && (
                            <div style={{ fontSize: "0.8rem", color: "var(--accent-amber-text)", marginTop: "0.2rem" }}>
                              ↩ İade Edildi: {kurusToTlString(item.deposit.refundAmountInCents)} ({item.deposit.refundReason})
                            </div>
                          )}
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "0.3rem" }}>
                          <Badge variant={item.deposit?.refundedAt ? "amber" : "emerald"}>
                            {item.deposit?.statusLabel ?? "-"}
                          </Badge>
                          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                            {item.bookingStatusLabel}
                          </span>
                        </div>
                      </div>

                      {item.canRefund && (
                        <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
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
                            style={{ flex: "1 1 240px" }}
                          />
                          <Button
                            size="sm"
                            variant="amber"
                            onClick={() => void handleAdminRefund(item.bookingId)}
                          >
                            Kapora İade Et
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* SEKME 6: BEKLEME LİSTESİ & YEDEK TEKLİFLER */}
          {activeTab === "waitlist" && (
            <Card variant="bento">
              <div className="admin-section-header">
                <div>
                  <h2 className="admin-section-title">
                    Bekleme Listesi &amp; Yedek Teklifler ({selectedDate})
                  </h2>
                  <p className="admin-section-desc">
                    Revize (kapora bekleyen) slotlara gelen yedek takım talepleri, sıra numaraları ve süreli teklif durumları.
                  </p>
                </div>
                <Button variant="primary" onClick={() => void handleProcessWaitlist()}>
                  Süresi Dolanları &amp; Kuyruğu İşle
                </Button>
              </div>

              {tenantWaitlist.length === 0 ? (
                <EmptyState
                  icon={<ClockIcon size={26} />}
                  title="Bekleme listesi boş"
                  description={`Seçili tarih (${selectedDate}) ve saha filtresi için bekleme listesi kaydı bulunmuyor.`}
                />
              ) : (
                <div style={{ display: "grid", gap: "0.75rem" }}>
                  {tenantWaitlist.map((entry) => (
                    <div key={entry.id} className="admin-list-card">
                      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.55rem" }}>
                        <div>
                          <strong className="tabular-nums">
                            #{entry.queuePosition} {entry.userFullName ?? "Müşteri"}
                          </strong>{" "}
                          • {entry.pitchName} ({entry.branchName}) • {entry.businessDate}{" "}
                          <span className="tabular-nums">
                            {entry.localStartTime}–{entry.localEndTime}
                          </span>
                          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                            {entry.activePosition !== null
                              ? `Aktif Sıra: #${entry.activePosition}`
                              : "Kuyrukta aktif değil"}
                            {entry.statusReason ? ` • ${entry.statusReason}` : ""}
                          </div>
                          {entry.latestOffer && (
                            <div style={{ fontSize: "0.82rem", color: "var(--accent-amber-text)", marginTop: "0.25rem" }}>
                              Teklif: <strong>{entry.latestOffer.statusLabel}</strong> • Son Tarih:{" "}
                              {new Date(entry.latestOffer.expiresAt).toLocaleString("tr-TR", {
                                timeZone: "Europe/Istanbul",
                              })}
                            </div>
                          )}
                        </div>
                        <Badge variant={entry.status === "OFFERED" ? "amber" : "neutral"}>
                          {entry.statusLabel}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </main>
  );
}
