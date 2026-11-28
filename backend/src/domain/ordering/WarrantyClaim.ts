"use strict";

import { ConflictError, ValidationError } from "../shared/errors";
import { isUuid } from "../shared/guards";

/**
 * Garanti talebi kuralları.
 *
 *   requested ──onay──▶ approved ──sonuç──▶ resolved (onarıldı | değiştirildi | para iadesi)
 *       └──────ret──────▶ rejected
 *
 * Talep TESLİM EDİLMİŞ paketteki bir ürün için, teslimden itibaren
 * WARRANTY_YEARS yıl içinde açılır. Tamamlanmış iadeyle geri verilen adet
 * ve aynı üründe açık talepteki adet düşülür. Arızalı ürün hiçbir sonuçta
 * stoğa girmez; "değiştirildi" sonucunda yeni ürün stoktan düşer.
 */
export const WARRANTY_YEARS = 2;

export const WarrantyStatus = {
  REQUESTED: "requested",
  APPROVED: "approved",
  REJECTED: "rejected",
  RESOLVED: "resolved"
} as const;
export type WarrantyStatusKind = (typeof WarrantyStatus)[keyof typeof WarrantyStatus];

export const WarrantyResolution = {
  REPAIRED: "repaired",
  REPLACED: "replaced",
  REFUNDED: "refunded"
} as const;
export type WarrantyResolutionKind = (typeof WarrantyResolution)[keyof typeof WarrantyResolution];

const GECIS: Readonly<Record<WarrantyStatusKind, readonly WarrantyStatusKind[]>> = Object.freeze({
  [WarrantyStatus.REQUESTED]: [WarrantyStatus.APPROVED, WarrantyStatus.REJECTED],
  [WarrantyStatus.APPROVED]: [WarrantyStatus.RESOLVED],
  [WarrantyStatus.REJECTED]: [],
  [WarrantyStatus.RESOLVED]: []
});

export function assertWarrantyTransition(from: WarrantyStatusKind, to: WarrantyStatusKind): void {
  if (!(GECIS[from] ?? []).includes(to)) {
    throw new ConflictError(`Garanti talebi "${from}" durumundan "${to}" durumuna geçemez.`);
  }
}

/** Teslimden itibaren garanti bitişi. */
export function warrantyEndsAt(deliveredAt: Date): Date {
  const son = new Date(deliveredAt.getTime());
  son.setUTCFullYear(son.getUTCFullYear() + WARRANTY_YEARS);
  return son;
}

export function assertWithinWarranty(deliveredAt: Date | null, now: Date): void {
  if (!deliveredAt) throw new ConflictError("Garanti talebi yalnızca teslim edilmiş ürün için açılabilir.");
  if (now.getTime() > warrantyEndsAt(deliveredAt).getTime()) {
    throw new ConflictError(`Garanti süresi doldu: teslimden itibaren ${WARRANTY_YEARS} yıl içinde talep açılabilir.`);
  }
}

export interface ValidatedWarrantyClaim {
  readonly productId: string;
  readonly quantity: number;
  readonly description: string;
}

/**
 * Talebi doğrular. `kalan`: her ürün için garanti talebi açılabilecek adet
 * (satın alınan − tamamlanmış iadeler − açık garanti talepleri).
 */
export function validateWarrantyClaim(
  input: { productId?: unknown; quantity?: unknown; description?: unknown },
  kalan: ReadonlyMap<string, number>
): ValidatedWarrantyClaim {
  const productId = input.productId;
  if (!isUuid(productId)) throw new ValidationError("Ürün seçin.");
  const quantity = input.quantity === undefined || input.quantity === null || input.quantity === "" ? 1 : Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) throw new ValidationError("Adet en az 1 olmalı.");
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (description.length < 10) throw new ValidationError("Arızayı en az 10 karakterle anlatın.");
  if (description.length > 2000) throw new ValidationError("Açıklama en fazla 2000 karakter olabilir.");

  const izin = kalan.get(productId);
  if (izin === undefined) throw new ValidationError("Seçilen ürün bu pakette yok.");
  if (quantity > izin) {
    throw new ConflictError(
      izin === 0 ? "Bu ürün için açık bir garanti talebi var ya da ürün iade edildi." : `Bu üründen en fazla ${izin} adet için talep açılabilir.`
    );
  }
  return { productId, quantity, description };
}

export interface ValidatedResolution {
  readonly resolution: WarrantyResolutionKind;
  readonly note: string | null;
}

/** Sonuç ve not. Not, müşteriye giden e-postada görünür. */
export function validateResolution(input: { resolution?: unknown; note?: unknown }): ValidatedResolution {
  const resolution = input.resolution as WarrantyResolutionKind;
  if (!(Object.values(WarrantyResolution) as string[]).includes(resolution as string)) {
    throw new ValidationError("Sonuç onarım, değişim ya da para iadesi olmalı.");
  }
  let note: string | null = null;
  if (input.note !== undefined && input.note !== null && input.note !== "") {
    if (typeof input.note !== "string" || input.note.trim().length > 1000) {
      throw new ValidationError("Not en fazla 1000 karakter olabilir.");
    }
    note = input.note.trim() || null;
  }
  if (resolution === WarrantyResolution.REPAIRED && !note) {
    throw new ValidationError("Onarımda ne yapıldığını yazın; müşteriye iletilecek.");
  }
  return { resolution, note };
}

/** Garanti numarası: GT-<yıl>-<6 hane>. */
const GARANTI_NUMARASI = /^GT-\d{4}-\d{6}$/;

export const formatWarrantyNumber = (year: number, sequence: number | string): string =>
  `GT-${year}-${String(sequence).padStart(6, "0")}`;

export function warrantyReference(value: unknown): { id: string | null; number: string | null } {
  if (isUuid(value)) return { id: value, number: null };
  if (typeof value === "string" && GARANTI_NUMARASI.test(value.trim().toUpperCase())) {
    return { id: null, number: value.trim().toUpperCase() };
  }
  throw new ValidationError("Garanti talebi numarası geçersiz.");
}
