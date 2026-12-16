export type ExtraServiceCode =
  | "REFEREE"
  | "JERSEY_SET"
  | "MATCH_BALL"
  | "VIDEO_RECORDING"
  | "WATER_PACK";

export interface ExtraServiceDefinition {
  code: ExtraServiceCode;
  nameTr: string;
  nameEn: string;
  unitPriceKurus: number;
  maxQuantity: number;
}

export interface SelectedExtraService {
  code: ExtraServiceCode;
  quantity: number;
}

export const EXTRA_SERVICES_CATALOG: readonly ExtraServiceDefinition[] = [
  {
    code: "REFEREE",
    nameTr: "Hakem Hizmeti",
    nameEn: "Referee Service",
    unitPriceKurus: 45000,
    maxQuantity: 1,
  },
  {
    code: "JERSEY_SET",
    nameTr: "Forma / Yelek Seti",
    nameEn: "Jersey / Bib Set",
    unitPriceKurus: 15000,
    maxQuantity: 2,
  },
  {
    code: "MATCH_BALL",
    nameTr: "Maç Topu Kiralama",
    nameEn: "Match Ball Rental",
    unitPriceKurus: 5000,
    maxQuantity: 2,
  },
  {
    code: "VIDEO_RECORDING",
    nameTr: "Maç Video Kaydı",
    nameEn: "Match Video Recording",
    unitPriceKurus: 35000,
    maxQuantity: 1,
  },
  {
    code: "WATER_PACK",
    nameTr: "Su & İçecek Paketi (14'lü)",
    nameEn: "Water & Drink Pack (14x)",
    unitPriceKurus: 12000,
    maxQuantity: 4,
  },
] as const;

export function getExtraServiceByCode(
  code: ExtraServiceCode,
): ExtraServiceDefinition | undefined {
  return EXTRA_SERVICES_CATALOG.find((item) => item.code === code);
}

export function calculateExtrasTotalKurus(
  selections: readonly SelectedExtraService[],
): number {
  let total = 0;
  for (const sel of selections) {
    if (sel.quantity <= 0) continue;
    const def = getExtraServiceByCode(sel.code);
    if (!def) continue;
    const clampedQty = Math.min(sel.quantity, def.maxQuantity);
    total += def.unitPriceKurus * clampedQty;
  }
  return total;
}
