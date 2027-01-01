"use strict";

/**
 * Domain olayları. Komut, işini yaptığı transaction içinde olay üretir;
 * olaylar outbox'a yazılır ve ayrı bir süreç tarafından kuyruğa aktarılır.
 * Böylece "veritabanına yazdım ama kuyruğa atamadım" durumu oluşmaz.
 */
export const EventTypes = {
  USER_REGISTERED: "user.registered",
  USER_PASSWORD_RESET_REQUESTED: "user.password_reset_requested",
  USER_PASSWORD_CHANGED: "user.password_changed",
  USER_ACCOUNT_DELETED: "user.account_deleted",
  USER_EMAIL_VERIFICATION_REQUESTED: "user.email_verification_requested",
  USER_LOGIN_CODE_REQUESTED: "user.login_code_requested",
  USER_PASSKEY_ADDED: "user.passkey_added",
  USER_PASSKEY_REMOVED: "user.passkey_removed",
  USER_NEW_DEVICE_SIGNIN: "user.new_device_signin",
  USER_RECOVERY_CODES_GENERATED: "user.recovery_codes_generated",
  USER_RECOVERY_CODE_USED: "user.recovery_code_used",
  USER_TOTP_ENABLED: "user.totp_enabled",
  USER_TOTP_DISABLED: "user.totp_disabled",
  STORE_APPLIED: "store.applied",
  STORE_APPROVED: "store.approved",
  STORE_SUSPENDED: "store.suspended",
  ORDER_PLACED: "order.placed",
  ORDER_PAID: "order.paid",
  ORDER_PAYMENT_FAILED: "order.payment_failed",
  ORDER_CANCELLED: "order.cancelled",
  PACKAGE_STATUS_CHANGED: "order.package_status_changed",
  RETURN_REQUESTED: "return.requested",
  RETURN_APPROVED: "return.approved",
  RETURN_REJECTED: "return.rejected",
  RETURN_COMPLETED: "return.completed",
  WARRANTY_REQUESTED: "warranty.requested",
  WARRANTY_APPROVED: "warranty.approved",
  WARRANTY_REJECTED: "warranty.rejected",
  WARRANTY_RESOLVED: "warranty.resolved",
  SUPPORT_TICKET_OPENED: "support.ticket_opened",
  SUPPORT_TICKET_ANSWERED: "support.ticket_answered",
  PRODUCT_QUESTION_ASKED: "product.question_asked",
  PRODUCT_QUESTION_ANSWERED: "product.question_answered",
  REVIEW_MODERATED: "product.review_moderated",
  REVIEW_REPLIED: "product.review_replied",
  FAVORITE_ALERT: "product.favorite_alert"
} as const;

/** Yalnızca yukarıdaki olay adları geçerlidir; yazım hatası derlemede yakalanır. */
export type EventType = (typeof EventTypes)[keyof typeof EventTypes];

/**
 * Olay içeriği.
 *
 * Olaylar KENDİ KENDİNE YETERLİ olmalıdır: tüketici alıcıyı yalnızca buradan
 * bulur, veritabanına geri dönmez. Bu yüzden e-posta üreten olaylara
 * "email" ve "fullName" konur.
 */
export type EventPayload = Record<string, unknown>;

/**
 * Kişisel veri ve tek kullanımlık kod taşıyan alanlar. Olay kuyruğa verilince
 * outbox kaydından silinir. Yeni bir olaya böyle bir alan eklenirse buraya da eklenir.
 */
export const SENSITIVE_PAYLOAD_KEYS = [
  "email", "fullName", "ip", "device", "passkeyName",
  "code", "resetToken", "verificationToken", "trackingCode",
  "subject", "body", "question", "answer", "answeredBy", "storeNote"
] as const;

export interface DomainEventShape {
  readonly type: EventType;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly payload: EventPayload;
  readonly occurredAt: string;
}

export function domainEvent(
  type: EventType,
  aggregateType: string,
  aggregateId: string,
  payload: EventPayload = {}
): DomainEventShape {
  return Object.freeze({ type, aggregateType, aggregateId, payload, occurredAt: new Date().toISOString() });
}
