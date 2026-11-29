"use strict";

import { ValidationError } from "../shared/errors";
import { optionalText, requireEnum } from "../shared/guards";

/**
 * Sipariş risk puanı — YALNIZCA İNCELEME DESTEĞİ.
 *
 * Puan hiçbir işlemi otomatik engellemez, siparişi iptal etmez, hesabı
 * kapatmaz. Kural tabanlı ve açıklanabilir: her puan, hangi sinyalden
 * geldiğini söyleyen satırların toplamı. Yanlış pozitifler yönetici
 * incelemesiyle "meşru" işaretlenir; karar insanda.
 *
 * Sinyaller siparişin VERİLDİĞİ ANA göre hesaplanır (o andan önceki kayıtlar):
 * puan sonradan olanlarla değişmez, aynı sipariş her bakışta aynı açıklamayı
 * verir.
 */
export interface RiskFacts {
  readonly isGuest: boolean;
  readonly accountAgeHours: number | null;
  readonly totalCents: number;
  readonly maxLineQuantity: number;
  /** Aynı e-postayla son 24 saatte verilen diğer siparişler. */
  readonly recentOrders: number;
  /** Aynı e-postanın son 7 günde başarısız ödemeleri. */
  readonly failedPayments: number;
  /** Hesapta son 24 saatte başarısız giriş denemeleri. */
  readonly failedSignins: number;
  /** Son 24 saatte parola sıfırlama, kurtarma kodu ya da cihaz eşleştirme. */
  readonly recoveryEvents: number;
  /** Hesabın daha önce ödenmiş siparişleri ve ortalaması. */
  readonly previousPaidOrders: number;
  readonly previousAverageCents: number | null;
  /** Hesap e-postası ile siparişin iletişim e-postası farklı. */
  readonly contactMismatch: boolean;
}

export interface RiskReason {
  readonly code: string;
  readonly weight: number;
  readonly label: string;
}

export type RiskLevel = "low" | "medium" | "high";

export interface RiskAssessment {
  readonly score: number;
  readonly level: RiskLevel;
  readonly reasons: readonly RiskReason[];
}

export const RISK_THRESHOLDS = Object.freeze({ medium: 25, high: 50 });
const TL = 100;

export function assessRisk(f: RiskFacts): RiskAssessment {
  const reasons: RiskReason[] = [];
  const ekle = (code: string, weight: number, label: string) => reasons.push({ code, weight, label });

  if (f.totalCents >= 100_000 * TL) ekle("very_high_value", 25, "Sipariş tutarı 100.000 TL ve üzeri");
  else if (f.totalCents >= 50_000 * TL) ekle("high_value", 15, "Sipariş tutarı 50.000 TL ve üzeri");

  if (f.isGuest && f.totalCents >= 10_000 * TL) ekle("guest_high_value", 10, "Üyeliksiz, 10.000 TL üzeri sipariş");
  if (!f.isGuest && f.accountAgeHours !== null && f.accountAgeHours < 24) ekle("new_account", 15, "Hesap 24 saatten yeni");

  if (f.maxLineQuantity >= 10) ekle("bulk_quantity", 20, "Bir üründen 10 ve üzeri adet");
  else if (f.maxLineQuantity >= 5) ekle("bulk_quantity", 10, "Bir üründen 5 ve üzeri adet");

  if (f.recentOrders >= 3) ekle("velocity", 20, `Aynı e-postayla son 24 saatte ${f.recentOrders} sipariş daha`);
  if (f.failedPayments >= 2) ekle("failed_payments", 20, `Son 7 günde ${f.failedPayments} başarısız ödeme`);
  if (f.failedSignins >= 3) ekle("failed_signins", 15, `Hesapta son 24 saatte ${f.failedSignins} başarısız giriş`);
  if (f.recoveryEvents > 0) {
    ekle("account_recovery", 20, "Siparişten önceki 24 saatte parola sıfırlama, kurtarma kodu ya da yeni cihaz eşleştirme");
  }
  if (f.contactMismatch) ekle("contact_mismatch", 5, "İletişim e-postası hesap e-postasından farklı");

  if (f.previousPaidOrders >= 2 && f.previousAverageCents && f.totalCents > 5 * f.previousAverageCents) {
    ekle("unusual_amount", 15, "Tutar hesabın önceki sipariş ortalamasının 5 katından fazla");
  }
  if (f.previousPaidOrders >= 3 && f.failedPayments === 0 && f.recoveryEvents === 0) {
    ekle("trusted_history", -10, `Daha önce ${f.previousPaidOrders} ödenmiş sipariş`);
  }

  const score = Math.max(0, Math.min(100, reasons.reduce((t, r) => t + r.weight, 0)));
  const level: RiskLevel = score >= RISK_THRESHOLDS.high ? "high" : score >= RISK_THRESHOLDS.medium ? "medium" : "low";
  return Object.freeze({ score, level, reasons: Object.freeze(reasons) });
}

export const RiskDecision = { LEGIT: "legit", SUSPICIOUS: "suspicious" } as const;
export type RiskDecisionKind = (typeof RiskDecision)[keyof typeof RiskDecision];

/** Yönetici incelemesi: şüpheli işaretlemede gerekçe zorunlu. */
export function validateRiskReview(data: Record<string, unknown> | null | undefined): {
  decision: RiskDecisionKind;
  note: string | null;
} {
  const d = data ?? {};
  const decision = requireEnum(d.decision, [RiskDecision.LEGIT, RiskDecision.SUSPICIOUS] as const, "Karar");
  const note = optionalText(d.note, "Not", 500);
  if (decision === RiskDecision.SUSPICIOUS && !note) {
    throw new ValidationError("Şüpheli işaretlerken nedenini yazın.");
  }
  return { decision, note };
}
