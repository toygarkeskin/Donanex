"use strict";

import { ConflictError, ValidationError } from "../shared/errors";
import { Money } from "../shared/Money";
import { isPositiveInteger, requireEnum } from "../shared/guards";

/**
 * Mağaza kuponu. İndirimi kuponu tanımlayan MAĞAZA karşılar ve yalnızca o
 * mağazanın paketine uygulanır; platform komisyonundan bağımsızdır. Bir
 * siparişte tek kupon kullanılır.
 *
 * Tutarlar kuruş (tam sayı). Yüzde indirim aşağı yuvarlanır; müşteri lehine
 * kesir oluşmaz, mağaza da yuvarlamadan zarar görmez.
 */
export const CouponKind = { PERCENT: "percent", FIXED: "fixed" } as const;
export type CouponKindValue = (typeof CouponKind)[keyof typeof CouponKind];

export const MAX_PERCENT = 90;
const KOD = /^[A-Z0-9-]{4,30}$/;

export interface CouponRule {
  readonly id: string;
  readonly storeId: string;
  readonly storeName?: string;
  readonly code: string;
  readonly kind: CouponKindValue;
  /** Yüzdede 1–90, sabit tutarda kuruş. */
  readonly value: number;
  readonly minSubtotalCents: number;
  readonly maxDiscountCents: number | null;
  readonly startsAt: Date | string;
  readonly endsAt: Date | string | null;
  readonly usageLimit: number | null;
  readonly perUserLimit: number;
  readonly active: boolean;
}

export interface CouponInput {
  readonly code: string;
  readonly kind: CouponKindValue;
  readonly value: number;
  readonly minSubtotalCents: number;
  readonly maxDiscountCents: number | null;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly usageLimit: number | null;
  readonly perUserLimit: number;
}

/** Kod büyük harfe çevrilir; boşluk kabul edilmez. */
export function normalizeCouponCode(raw: unknown): string {
  const kod = typeof raw === "string" ? raw.trim().toLocaleUpperCase("tr-TR").replace(/İ/g, "I") : "";
  if (!KOD.test(kod)) {
    throw new ValidationError("Kupon kodu 4–30 karakter olmalı; yalnızca harf (A–Z), rakam ve tire.");
  }
  return kod;
}

function tutar(value: unknown, alan: string, zorunlu: boolean): number | null {
  if (value === undefined || value === null || value === "") {
    if (zorunlu) throw new ValidationError(`${alan} zorunlu.`);
    return null;
  }
  return Money.fromAmount(value as string | number, alan).cents;
}

function tarih(value: unknown, alan: string): Date | null {
  if (value === undefined || value === null || value === "") return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new ValidationError(`${alan} geçersiz.`);
  return d;
}

function adet(value: unknown, alan: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  if (!isPositiveInteger(n, 1_000_000)) throw new ValidationError(`${alan} 1 ile 1.000.000 arasında bir tam sayı olmalı.`);
  return n;
}

/** Mağaza panelinden gelen kupon tanımını doğrular. Tutarlar TL olarak gelir. */
export function validateCouponInput(data: Record<string, unknown> | null | undefined, now: Date): CouponInput {
  const d = data ?? {};
  const code = normalizeCouponCode(d.code);
  const kind = requireEnum(d.kind, [CouponKind.PERCENT, CouponKind.FIXED] as const, "Kupon türü");

  let value: number;
  if (kind === CouponKind.PERCENT) {
    const yuzde = Number(d.percent);
    if (!Number.isInteger(yuzde) || yuzde < 1 || yuzde > MAX_PERCENT) {
      throw new ValidationError(`İndirim yüzdesi 1 ile ${MAX_PERCENT} arasında bir tam sayı olmalı.`);
    }
    value = yuzde;
  } else {
    value = tutar(d.amount, "İndirim tutarı", true)!;
    if (value <= 0) throw new ValidationError("İndirim tutarı sıfırdan büyük olmalı.");
  }

  const minSubtotalCents = tutar(d.minSubtotal, "En az sepet tutarı", false) ?? 0;
  const maxDiscountCents = kind === CouponKind.PERCENT ? tutar(d.maxDiscount, "En fazla indirim", false) : null;
  if (maxDiscountCents !== null && maxDiscountCents <= 0) throw new ValidationError("En fazla indirim sıfırdan büyük olmalı.");
  // Sabit indirim paketi sıfıra indiremez: en az sepet tutarı indirimden büyük olmalı.
  if (kind === CouponKind.FIXED && minSubtotalCents <= value) {
    throw new ValidationError("Sabit tutarlı kuponda en az sepet tutarı, indirim tutarından büyük olmalı.");
  }

  const startsAt = tarih(d.startsAt, "Başlangıç") ?? now;
  const endsAt = tarih(d.endsAt, "Bitiş");
  if (endsAt && endsAt <= startsAt) throw new ValidationError("Bitiş, başlangıçtan sonra olmalı.");
  if (endsAt && endsAt <= now) throw new ValidationError("Bitiş tarihi geçmişte olamaz.");

  return Object.freeze({
    code,
    kind,
    value,
    minSubtotalCents,
    maxDiscountCents,
    startsAt,
    endsAt,
    usageLimit: adet(d.usageLimit, "Toplam kullanım sınırı"),
    perUserLimit: adet(d.perUserLimit, "Kişi başı kullanım") ?? 1
  });
}

/** Mağaza ara toplamına göre indirim (kuruş). Ara toplamı asla aşmaz. */
export function couponDiscountCents(coupon: Pick<CouponRule, "kind" | "value" | "maxDiscountCents">, subtotalCents: number): number {
  let indirim =
    coupon.kind === CouponKind.PERCENT ? Math.floor((subtotalCents * coupon.value) / 100) : Number(coupon.value);
  if (coupon.maxDiscountCents !== null && coupon.maxDiscountCents !== undefined) {
    indirim = Math.min(indirim, Number(coupon.maxDiscountCents));
  }
  return Math.max(0, Math.min(indirim, subtotalCents));
}

const tl = (cents: number) => `${Money.fromCents(cents).toDecimalString().replace(".", ",")} TL`;

function gecersiz(message: string, code: string): ConflictError {
  return new ConflictError(message, { reason: "coupon_invalid", code });
}

/**
 * Kupon şu an bu sepette kullanılabilir mi? Değilse müşteriye ne yapacağını
 * söyleyen bir mesajla 409. `storeSubtotalCents` null: sepette kuponun
 * mağazasından ürün yok.
 */
export function assertCouponUsable(
  coupon: CouponRule,
  {
    now,
    storeSubtotalCents,
    totalUsed,
    buyerUsed
  }: { now: Date; storeSubtotalCents: number | null; totalUsed: number; buyerUsed: number }
): void {
  const magaza = coupon.storeName ? `"${coupon.storeName}"` : "kuponun mağazası";
  if (!coupon.active) throw gecersiz("Bu kupon artık geçerli değil.", coupon.code);
  if (new Date(coupon.startsAt) > now) throw gecersiz("Bu kupon henüz başlamadı.", coupon.code);
  if (coupon.endsAt && new Date(coupon.endsAt) <= now) throw gecersiz("Bu kuponun süresi doldu.", coupon.code);
  if (storeSubtotalCents === null) {
    throw gecersiz(`Bu kupon yalnızca ${magaza} ürünlerinde geçerli; sepetinizde bu mağazadan ürün yok.`, coupon.code);
  }
  if (storeSubtotalCents < coupon.minSubtotalCents) {
    throw gecersiz(
      `Bu kupon ${magaza} ürünlerinde en az ${tl(coupon.minSubtotalCents)} alışverişte geçerli.`,
      coupon.code
    );
  }
  if (coupon.usageLimit !== null && totalUsed >= coupon.usageLimit) {
    throw gecersiz("Bu kuponun kullanım hakkı doldu.", coupon.code);
  }
  if (buyerUsed >= coupon.perUserLimit) throw gecersiz("Bu kuponu kullanım hakkınız doldu.", coupon.code);
}

/**
 * İndirimi satırlara tutarlarıyla orantılı dağıtır (en büyük kalan yöntemi).
 * Toplam her zaman tam olarak `discountCents` eder; hiçbir satır kendi
 * tutarını aşmaz. İade bu dağıtıma göre hesaplanır.
 */
export function allocateDiscount(lineTotals: readonly number[], discountCents: number): number[] {
  const toplam = lineTotals.reduce((a, b) => a + b, 0);
  if (discountCents <= 0 || toplam <= 0) return lineTotals.map(() => 0);
  if (discountCents > toplam) throw new ValidationError("İndirim ara toplamı aşamaz.");
  // Çarpım büyük tutarlarda güvenli tam sayı sınırını aşabilir: BigInt ile.
  const D = BigInt(discountCents);
  const T = BigInt(toplam);
  const tabanlar = lineTotals.map((t) => Number((BigInt(t) * D) / T));
  let kalan = discountCents - tabanlar.reduce((a, b) => a + b, 0);
  const sira = lineTotals
    .map((t, i) => ({ i, kesir: (BigInt(t) * D) % T }))
    .sort((a, b) => (b.kesir > a.kesir ? 1 : b.kesir < a.kesir ? -1 : a.i - b.i));
  for (const { i } of sira) {
    if (kalan === 0) break;
    if (tabanlar[i] < lineTotals[i]) {
      tabanlar[i] += 1;
      kalan -= 1;
    }
  }
  return tabanlar;
}
