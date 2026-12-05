"use strict";

/**
 * Yorum hakkı: TEK kural kaynağı. API (yazma ve "yazabilir miyim" sorusu),
 * arayüz ve ileride mobil/arka plan işleri hep bunu kullanır; başka yerde
 * "satın aldı mı" sorusu yeniden yazılmaz.
 *
 * Kural: ürün için yorum hakkı, kişinin KENDİ siparişindeki, ÖDEMESİ ALINMIŞ
 * ve paketi TESLİM EDİLMİŞ bir sipariş kaleminden doğar. Her kalem bir
 * değerlendirme hakkı verir; hak yorumla tüketilir.
 *
 *  - Ödeme bekleyen, ödemesi başarısız, iptal edilen sipariş hak vermez.
 *  - Hazırlanıyor / kargoda paket hak vermez (ürün henüz elde değil).
 *  - Paketin TAMAMI iade edilmişse yeni hak doğmaz; kısmi iade (paket
 *    teslim edilmiş kalır) hak vermeye devam eder. Daha önce yazılmış yorum
 *    ve rozeti iade ile silinmez.
 *  - Süre sınırı yok (teslimden sonra istenen zamanda yazılır).
 */

export interface ReviewCandidate {
  readonly orderItemId: string;
  readonly orderStatus: string;
  readonly packageStatus: string;
  /** Bu kalemle zaten bir yorum yazılmış mı. */
  readonly reviewed: boolean;
}

export type ReviewEligibilityReason =
  | "ok"
  | "no_purchase"
  | "not_delivered"
  | "refunded"
  | "already_reviewed";

export interface ReviewEligibility {
  readonly eligible: boolean;
  readonly reason: ReviewEligibilityReason;
  readonly message: string;
  /** Hakkın doğduğu sipariş kalemi (yalnız eligible iken). */
  readonly orderItemId: string | null;
}

export const REVIEW_MESSAGES: Record<ReviewEligibilityReason, string> = {
  ok: "Bu ürünü değerlendirebilirsiniz.",
  no_purchase: "Bu ürünü değerlendirmeniz için teslim edilmiş bir siparişiniz olmalı.",
  not_delivered: "Siparişiniz teslim edildikten sonra bu ürünü değerlendirebilirsiniz.",
  refunded: "İade edilen siparişteki ürün için yeni değerlendirme yazılamaz.",
  already_reviewed: "Bu ürünü zaten değerlendirdiniz."
};

const ODEME_ALINMIS = new Set(["paid", "completed"]);

function sonuc(reason: ReviewEligibilityReason, orderItemId: string | null = null): ReviewEligibility {
  return Object.freeze({ eligible: reason === "ok", reason, message: REVIEW_MESSAGES[reason], orderItemId });
}

/**
 * Adayların (kişinin bu ürünü içeren sipariş kalemleri) en iyi sonucunu verir:
 * hak veren bir kalem varsa o, yoksa kişiye en açıklayıcı neden.
 */
export function evaluateReviewEligibility(candidates: readonly ReviewCandidate[]): ReviewEligibility {
  if (!candidates.length) return sonuc("no_purchase");

  const gecerli = candidates.filter((c) => ODEME_ALINMIS.has(c.orderStatus));
  if (!gecerli.length) return sonuc("no_purchase");

  const acik = gecerli.find((c) => c.packageStatus === "delivered" && !c.reviewed);
  if (acik) return sonuc("ok", acik.orderItemId);
  if (gecerli.some((c) => c.packageStatus === "delivered" && c.reviewed)) return sonuc("already_reviewed");
  if (gecerli.some((c) => ["pending", "preparing", "shipped"].includes(c.packageStatus))) return sonuc("not_delivered");
  return sonuc("refunded");
}
