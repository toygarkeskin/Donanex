"use strict";

import { ConflictError, ValidationError } from "../shared/errors";
import { isUuid } from "../shared/guards";

/**
 * İade (cayma) talebi kuralları.
 *
 *   requested ──onay──▶ approved ──ürün geldi──▶ completed
 *       └──────ret──────▶ rejected
 *
 * Talep yalnızca TESLİM EDİLMİŞ paket için ve teslimden itibaren
 * RETURN_WINDOW_DAYS gün içinde açılabilir. Bir kalemden en fazla satın
 * alınan adet kadar iade istenebilir (önceki iadeler ve açık talepler düşülür).
 * Tamamlanırken her kalem "yeniden satılabilir" ya da "hasarlı" işaretlenir;
 * yalnızca yeniden satılabilir olanlar stoğa döner.
 */
export const RETURN_WINDOW_DAYS = 14;

export const ReturnReason = {
  DEFECTIVE: "defective",
  WRONG_ITEM: "wrong_item",
  NOT_AS_DESCRIBED: "not_as_described",
  DAMAGED_IN_SHIPPING: "damaged_in_shipping",
  CHANGED_MIND: "changed_mind",
  OTHER: "other"
} as const;
export type ReturnReasonKind = (typeof ReturnReason)[keyof typeof ReturnReason];

export const ReturnStatus = {
  REQUESTED: "requested",
  APPROVED: "approved",
  REJECTED: "rejected",
  COMPLETED: "completed"
} as const;
export type ReturnStatusKind = (typeof ReturnStatus)[keyof typeof ReturnStatus];

export const ItemCondition = { RESALEABLE: "resaleable", DAMAGED: "damaged" } as const;
export type ItemConditionKind = (typeof ItemCondition)[keyof typeof ItemCondition];

const GECIS: Readonly<Record<ReturnStatusKind, readonly ReturnStatusKind[]>> = Object.freeze({
  [ReturnStatus.REQUESTED]: [ReturnStatus.APPROVED, ReturnStatus.REJECTED],
  [ReturnStatus.APPROVED]: [ReturnStatus.COMPLETED],
  [ReturnStatus.REJECTED]: [],
  [ReturnStatus.COMPLETED]: []
});

export function assertReturnTransition(from: ReturnStatusKind, to: ReturnStatusKind): void {
  if (!(GECIS[from] ?? []).includes(to)) {
    throw new ConflictError(`İade talebi "${from}" durumundan "${to}" durumuna geçemez.`);
  }
}

/** Teslimden bu yana cayma süresi içinde mi? */
export function assertWithinReturnWindow(deliveredAt: Date | null, now: Date): void {
  if (!deliveredAt) throw new ConflictError("İade talebi yalnızca teslim edilmiş paket için açılabilir.");
  const son = deliveredAt.getTime() + RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  if (now.getTime() > son) {
    throw new ConflictError(`İade süresi doldu: teslimden itibaren ${RETURN_WINDOW_DAYS} gün içinde talep açılabilir.`);
  }
}

export interface ValidatedReturn {
  readonly reason: ReturnReasonKind;
  readonly note: string | null;
  readonly lines: readonly { productId: string; quantity: number }[];
}

/**
 * Talebi doğrular. `kalan`: her ürün için iade edilebilecek en fazla adet
 * (satın alınan − tamamlanmış iadeler − açık talepler).
 */
export function validateReturnRequest(
  input: { reason?: unknown; note?: unknown; items?: unknown },
  kalan: ReadonlyMap<string, number>
): ValidatedReturn {
  const reason = input.reason as ReturnReasonKind;
  if (!(Object.values(ReturnReason) as string[]).includes(reason as string)) {
    throw new ValidationError("İade sebebi seçin.");
  }
  let note: string | null = null;
  if (input.note !== undefined && input.note !== null && input.note !== "") {
    if (typeof input.note !== "string" || input.note.trim().length > 1000) {
      throw new ValidationError("Açıklama en fazla 1000 karakter olabilir.");
    }
    note = input.note.trim() || null;
  }
  if (reason === ReturnReason.OTHER && !note) throw new ValidationError("\"Diğer\" seçildiyse kısa bir açıklama yazın.");

  if (!Array.isArray(input.items) || input.items.length === 0) throw new ValidationError("İade edilecek en az bir ürün seçin.");
  const birlesik = new Map<string, number>();
  for (const satir of input.items as { productId?: unknown; quantity?: unknown }[]) {
    const productId = satir?.productId;
    const quantity = Number(satir?.quantity);
    if (!isUuid(productId)) throw new ValidationError("Ürün geçersiz.");
    if (!Number.isInteger(quantity) || quantity < 1) throw new ValidationError("Adet en az 1 olmalı.");
    birlesik.set(productId, (birlesik.get(productId) ?? 0) + quantity);
  }
  for (const [productId, quantity] of birlesik) {
    const izin = kalan.get(productId);
    if (izin === undefined) throw new ValidationError("Seçilen ürün bu pakette yok.");
    if (quantity > izin) {
      throw new ConflictError(izin === 0 ? "Bu ürün için zaten iade ya da garanti talebi var." : `Bu üründen en fazla ${izin} adet iade edilebilir.`);
    }
  }
  return { reason, note, lines: [...birlesik].map(([productId, quantity]) => ({ productId, quantity })) };
}

/** Tamamlarken her kalemin durumu: talepteki her ürün tam bir kez işaretlenmeli. */
export function validateConditions(input: unknown, talepUrunleri: readonly string[]): ReadonlyMap<string, ItemConditionKind> {
  if (!Array.isArray(input)) throw new ValidationError("Her ürünün durumunu işaretleyin.");
  const sonuc = new Map<string, ItemConditionKind>();
  for (const satir of input as { productId?: unknown; condition?: unknown }[]) {
    const id = satir?.productId as string;
    const durum = satir?.condition as ItemConditionKind;
    if (!talepUrunleri.includes(id)) throw new ValidationError("İşaretlenen ürün talepte yok.");
    if (!(Object.values(ItemCondition) as string[]).includes(durum)) {
      throw new ValidationError("Ürün durumu \"yeniden satılabilir\" ya da \"hasarlı\" olmalı.");
    }
    sonuc.set(id, durum);
  }
  if (sonuc.size !== talepUrunleri.length) throw new ValidationError("Talepteki her ürünün durumunu işaretleyin.");
  return sonuc;
}

/** İade numarası: IA-<yıl>-<6 hane>. Adres çubuğunda ve e-postada görünen biçim. */
const IADE_NUMARASI = /^IA-\d{4}-\d{6}$/;

export const formatReturnNumber = (year: number, sequence: number | string): string =>
  `IA-${year}-${String(sequence).padStart(6, "0")}`;

/**
 * İade talebine iç kimlikle (UUID) ya da iade numarasıyla erişilir; hangisi
 * olduğu sorguya ayrı alanda iletilir (bkz. orderReference).
 */
export function returnReference(value: unknown): { id: string | null; number: string | null } {
  if (isUuid(value)) return { id: value, number: null };
  if (typeof value === "string" && IADE_NUMARASI.test(value.trim().toUpperCase())) {
    return { id: null, number: value.trim().toUpperCase() };
  }
  throw new ValidationError("İade numarası geçersiz.");
}

/** İade edilecek tutar: kalemlerin satın alındığı fiyattan toplamı (kuruş). */
export const refundAmountCents = (items: readonly { unitPriceCents: number; quantity: number }[]): number =>
  items.reduce((toplam, kalem) => toplam + Number(kalem.unitPriceCents) * kalem.quantity, 0);
