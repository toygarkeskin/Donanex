"use strict";

import { ValidationError } from "../shared/errors";

/**
 * Bildirim tercihleri.
 *
 * Yalnız BİLGİ amaçlı bildirimler kapatılabilir. Güvenlik uyarıları, giriş
 * kodu, sipariş ve ödeme, paket iptali ve para iadesi, iade/garanti kararları
 * bu listede YOKTUR: kişi bunları bilmezse hesabı ya da parası etkilenir.
 *
 * Saklanan şey "kapatılanlar"dır; kayıt yoksa her şey açıktır, böylece yeni
 * bir konu eklendiğinde eski hesaplar için veri taşımak gerekmez.
 */
const KONULAR = {
  shipping: ["order.package_preparing", "order.package_shipped", "order.package_delivered"],
  support: ["support.ticket_answered"],
  feedback: ["product.question_answered", "product.review_replied"]
} as const;

export type PreferenceTopic = keyof typeof KONULAR;
export type PreferenceChannel = "email" | "in_app";

export const PREFERENCE_TOPICS = Object.keys(KONULAR) as PreferenceTopic[];

export interface NotificationMute {
  readonly topic: PreferenceTopic;
  readonly channel: PreferenceChannel;
}

export interface TopicPreference {
  readonly topic: PreferenceTopic;
  readonly email: boolean;
  readonly inApp: boolean;
}

/** Bildirim türünün konusu; null ise tür kapatılamaz. */
export function topicOf(kind: string): PreferenceTopic | null {
  return PREFERENCE_TOPICS.find((topic) => (KONULAR[topic] as readonly string[]).includes(kind)) ?? null;
}

export function toPreferences(mutes: readonly NotificationMute[]): TopicPreference[] {
  const kapali = (topic: string, channel: PreferenceChannel) => mutes.some((m) => m.topic === topic && m.channel === channel);
  return PREFERENCE_TOPICS.map((topic) => ({ topic, email: !kapali(topic, "email"), inApp: !kapali(topic, "in_app") }));
}

/** İstek gövdesi: bütün konular, her biri iki mantıksal değerle. */
export function toMutes(input: unknown): NotificationMute[] {
  const satirlar = Array.isArray(input) ? (input as Array<Partial<TopicPreference> | null>) : [];
  return PREFERENCE_TOPICS.flatMap((topic) => {
    const satir = satirlar.find((s) => s?.topic === topic);
    if (typeof satir?.email !== "boolean" || typeof satir.inApp !== "boolean") {
      throw new ValidationError("Her bildirim konusu için e-posta ve site içi tercihi gönderilmeli.");
    }
    return [
      ...(satir.email ? [] : [{ topic, channel: "email" as const }]),
      ...(satir.inApp ? [] : [{ topic, channel: "in_app" as const }])
    ];
  });
}
