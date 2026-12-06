"use strict";

import { ValidationError, ConflictError } from "../shared/errors";
import { requireText } from "../shared/guards";

/**
 * Yorum durumu ve moderasyon kuralları — TEK yer.
 *
 * published: herkese açık. pending: onay bekliyor. rejected: reddedildi.
 * hidden: gizlendi (geri açılabilir). reported: müşteri raporladı, inceleniyor.
 * Yalnız published herkese açık listede ve ortalamada sayılır.
 */
export const ReviewStatus = Object.freeze({
  PUBLISHED: "published",
  PENDING: "pending",
  REJECTED: "rejected",
  HIDDEN: "hidden",
  REPORTED: "reported"
} as const);

export type ReviewStatusValue = (typeof ReviewStatus)[keyof typeof ReviewStatus];

/** Tanımlı gerekçeler. "Düşük puan" bilerek YOK: puan tek başına gerekçe olamaz. */
export const MODERATION_REASONS = Object.freeze({
  spam: "Spam",
  personal_data: "Kişisel veri",
  abuse: "Hakaret",
  illegal: "Hukuka aykırı",
  policy: "Politika ihlali"
} as const);

export type ModerationReason = keyof typeof MODERATION_REASONS;

/** Bir durumdan hangi durumlara geçilebilir. rejected sondur. */
const TRANSITIONS: Readonly<Record<ReviewStatusValue, readonly ReviewStatusValue[]>> = Object.freeze({
  pending: ["published", "rejected"],
  published: ["hidden", "rejected", "reported"],
  reported: ["published", "hidden", "rejected"],
  hidden: ["published"],
  rejected: []
});

export const isReviewStatus = (value: unknown): value is ReviewStatusValue =>
  typeof value === "string" && Object.hasOwn(TRANSITIONS, value);

export const isPubliclyVisible = (status: unknown): boolean => status === ReviewStatus.PUBLISHED;

export function canTransition(from: ReviewStatusValue, to: ReviewStatusValue): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/** Geçersiz geçişi reddeder (409). Durumu değiştiren her kod yolu bunu çağırır. */
export function assertTransition(from: unknown, to: ReviewStatusValue): void {
  if (!isReviewStatus(from)) throw new ValidationError("Yorum durumu geçersiz.");
  if (!canTransition(from, to)) {
    throw new ConflictError(`Yorum "${from}" durumundan "${to}" durumuna alınamaz.`);
  }
}

/** Gerekçeyi doğrular; tanımsız (ör. "low_rating") reddedilir. */
export function parseReason(value: unknown): ModerationReason {
  if (typeof value !== "string" || !Object.hasOwn(MODERATION_REASONS, value)) {
    throw new ValidationError(
      `Gerekçe şunlardan biri olmalı: ${Object.keys(MODERATION_REASONS).join(", ")}. Düşük puan tek başına gerekçe olamaz.`
    );
  }
  return value as ModerationReason;
}

export type ModerationAction = "reject" | "hide" | "publish";

const ACTION_TARGET: Readonly<Record<ModerationAction, ReviewStatusValue>> = Object.freeze({
  reject: ReviewStatus.REJECTED,
  hide: ReviewStatus.HIDDEN,
  publish: ReviewStatus.PUBLISHED
});

export interface ModerationDecision {
  readonly to: ReviewStatusValue;
  readonly reason: ModerationReason | null;
}

/** Yönetici kararı: reddet/gizle gerekçe ister, yayına al istemez. */
export function decideModeration(from: unknown, action: unknown, reason: unknown): ModerationDecision {
  if (typeof action !== "string" || !Object.hasOwn(ACTION_TARGET, action)) {
    throw new ValidationError("İşlem reject, hide ya da publish olmalı.");
  }
  const to = ACTION_TARGET[action as ModerationAction];
  assertTransition(from, to);
  return Object.freeze({ to, reason: to === ReviewStatus.PUBLISHED ? null : parseReason(reason) });
}

/** Müşteri raporu: yalnız yayındaki yoruma; durum reported olur. */
export function decideReport(from: unknown, reason: unknown): ModerationDecision {
  assertTransition(from, ReviewStatus.REPORTED);
  return Object.freeze({ to: ReviewStatus.REPORTED, reason: parseReason(reason) });
}

export function createReplyBody(value: unknown): string {
  const body = requireText(value, "Yanıt", 1000).trim();
  if (body.length < 2) throw new ValidationError("Yanıt en az 2 karakter olmalı.");
  return body;
}

/** Mağaza yanıtının herkese açık etiketi; müşteri yorumundan ayrı alan. */
export const STORE_REPLY_LABEL = "Mağaza yanıtı";
