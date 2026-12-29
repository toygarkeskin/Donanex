"use strict";

import { ValidationError } from "../shared/errors";
import { requireText, optionalText, isEmail, isPhone } from "../shared/guards";
import { requireInternalPath } from "./Banner";

/**
 * Site ayarı belgeleri (footer, güven şeridi, iletişim, sosyal medya): kural
 * kaynağı. Her belge tek bir JSON'dur; kimlikleri (key) koddaki sabit listeden
 * gelir. Bağlantılar yalnızca site içi yol ya da izinli sitelerde https adresi
 * olabilir: javascript:, data:, http: ve "//dis.adres" biçimleri reddedilir.
 */
export const SITE_SETTING_KEYS = ["footer", "header", "maintenance", "newyear"] as const;
export type SiteSettingKey = (typeof SITE_SETTING_KEYS)[number];

export const SITE_SETTING_STATUSES = ["draft", "published"] as const;
export type SiteSettingStatus = (typeof SITE_SETTING_STATUSES)[number];

/** Dış bağlantıya izin verilen siteler (alt alan adları dahil). Yeni site eklemek bir kod değişikliğidir. */
export const ALLOWED_EXTERNAL_HOSTS = [
  "instagram.com", "facebook.com", "x.com", "twitter.com", "youtube.com", "linkedin.com", "tiktok.com", "wa.me"
] as const;

export const TRUST_ICONS = ["sepet", "onay", "kargo", "magaza"] as const;
export const MENU_ICONS = ["urunler", "magaza", "kargo", "sepet", "onay"] as const;

const LIMITS = { groups: 6, linksPerGroup: 10, trust: 6, social: 8, menu: 8 } as const;

export function requireSiteSettingKey(value: unknown): SiteSettingKey {
  if (typeof value !== "string" || !(SITE_SETTING_KEYS as readonly string[]).includes(value)) {
    throw new ValidationError("Ayar bulunamadı ya da yönetilemez.");
  }
  return value as SiteSettingKey;
}

/** Site içi yol ya da izinli sitede https adresi. Adres normalize edilmiş hâlde döner. */
export function requireSafeLink(value: unknown, field: string): string {
  const text = requireText(value, field, 300);
  if (text.startsWith("/")) return requireInternalPath(text, field);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ValidationError(`${field} site içi bir yol (/...) ya da https adresi olmalı.`);
  }
  const host = url.hostname.toLowerCase();
  const izinli = (ALLOWED_EXTERNAL_HOSTS as readonly string[]).some((h) => host === h || host.endsWith(`.${h}`));
  if (url.protocol !== "https:" || url.username || url.password || /[\s\u0000-\u001f]/.test(text) || !izinli) {
    throw new ValidationError(`${field} yalnızca site içi yol ya da izinli sitelerde (${ALLOWED_EXTERNAL_HOSTS.join(", ")}) https adresi olabilir.`);
  }
  return url.toString();
}

function list(value: unknown, field: string, max: number): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${field} bir liste olmalı.`);
  if (value.length > max) throw new ValidationError(`${field} en fazla ${max} kayıt içerebilir.`);
  return value;
}

function obj(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ValidationError(`${field} geçersiz.`);
  return value as Record<string, unknown>;
}

export interface FooterDocument {
  readonly tagline: string;
  readonly contact: { readonly phone: string; readonly email: string; readonly hours: string };
  readonly trust: readonly { icon: string; title: string; text: string }[];
  readonly groups: readonly { title: string; links: readonly { label: string; href: string }[] }[];
  readonly social: readonly { label: string; url: string }[];
}

export function validateFooter(input: unknown): FooterDocument {
  const d = obj(input ?? {}, "Footer");
  const c = d.contact === undefined || d.contact === null ? {} : obj(d.contact, "İletişim");
  const phone = optionalText(c.phone, "Telefon", 30) ?? "";
  if (phone && !isPhone(phone)) throw new ValidationError("Telefon geçersiz.");
  const email = optionalText(c.email, "E-posta", 254) ?? "";
  if (email && !isEmail(email)) throw new ValidationError("E-posta geçersiz.");

  const trust = list(d.trust, "Güven şeridi", LIMITS.trust).map((raw, i) => {
    const t = obj(raw, `Güven şeridi ${i + 1}`);
    const icon = String(t.icon ?? "onay");
    if (!(TRUST_ICONS as readonly string[]).includes(icon)) throw new ValidationError(`Güven şeridi simgesi geçersiz (${TRUST_ICONS.join(", ")}).`);
    return { icon, title: requireText(t.title, "Güven şeridi başlığı", 60), text: optionalText(t.text, "Güven şeridi metni", 120) ?? "" };
  });

  const groups = list(d.groups, "Bağlantı grupları", LIMITS.groups).map((raw, i) => {
    const g = obj(raw, `Grup ${i + 1}`);
    const links = list(g.links, "Bağlantılar", LIMITS.linksPerGroup).map((l) => {
      const link = obj(l, "Bağlantı");
      return { label: requireText(link.label, "Bağlantı etiketi", 60), href: requireSafeLink(link.href, "Bağlantı adresi") };
    });
    if (!links.length) throw new ValidationError("Her grupta en az bir bağlantı olmalı.");
    return { title: requireText(g.title, "Grup başlığı", 40), links };
  });

  const social = list(d.social, "Sosyal medya", LIMITS.social).map((raw) => {
    const s = obj(raw, "Sosyal medya");
    const url = requireSafeLink(s.url, "Sosyal medya adresi");
    if (url.startsWith("/")) throw new ValidationError("Sosyal medya adresi https ile başlamalı.");
    return { label: requireText(s.label, "Sosyal medya adı", 40), url };
  });

  return Object.freeze({
    tagline: optionalText(d.tagline, "Tanıtım cümlesi", 160) ?? "",
    contact: { phone, email, hours: optionalText(c.hours, "Çalışma saatleri", 80) ?? "" },
    trust,
    groups,
    social
  });
}

export interface HeaderDocument {
  readonly links: readonly { label: string; href: string; icon: string }[];
}

/**
 * Üst menü: yalnızca site içi yol (router bağlantısı olarak çizilir; dış adres
 * burada yoktur). En az bir bağlantı zorunlu: boş menü siteyi gezilemez bırakır.
 */
export function validateHeader(input: unknown): HeaderDocument {
  const d = obj(input ?? {}, "Menü");
  const links = list(d.links, "Menü bağlantıları", LIMITS.menu).map((raw, i) => {
    const l = obj(raw, `Menü bağlantısı ${i + 1}`);
    const icon = String(l.icon ?? "urunler");
    if (!(MENU_ICONS as readonly string[]).includes(icon)) throw new ValidationError(`Menü simgesi geçersiz (${MENU_ICONS.join(", ")}).`);
    return { label: requireText(l.label, "Menü etiketi", 40), href: requireInternalPath(l.href, "Menü adresi"), icon };
  });
  if (!links.length) throw new ValidationError("Menüde en az bir bağlantı olmalı.");
  return Object.freeze({ links });
}

export interface MaintenanceDocument {
  readonly message: string;
}

/**
 * Bakım modu: yayındaysa (status = published) site AÇIK bakımdadır; taslak ya da
 * kayıt yokken kapalıdır. Belgede yalnızca ziyaretçiye gösterilen mesaj var;
 * açık/kapalı durumu yayın durumundan gelir, böylece sürüm geçmişi ve denetim
 * kaydı her açma/kapamayı kendiliğinden tutar.
 */
export function validateMaintenance(input: unknown): MaintenanceDocument {
  const d = obj(input ?? {}, "Bakım ayarı");
  const message = optionalText(d.message, "Bakım mesajı", 200) ?? "";
  return Object.freeze({ message: message || "Kısa bir bakım çalışması yapıyoruz. Sepet ve sipariş işlemleri geçici olarak kapalı; birazdan tekrar deneyin." });
}

export interface NewYearDocument {
  readonly message: string;
  readonly snow: boolean;
  /** Görünümün açık kalacağı SON gün (YYYY-MM-DD, Europe/Istanbul). null: yönetici kapatana kadar. */
  readonly endsOn: string | null;
}

/**
 * Yılbaşı görünümü: bakım moduyla aynı kalıp. Yayındaysa AÇIK, taslak ya da kayıt yokken kapalıdır.
 */
export function validateNewYear(input: unknown): NewYearDocument {
  const d = obj(input ?? {}, "Yılbaşı ayarı");
  const message = optionalText(d.message, "Kutlama mesajı", 120) ?? "";
  if (d.snow !== undefined && typeof d.snow !== "boolean") throw new ValidationError("Kar ayarı geçersiz.");
  const endsOn = optionalText(d.endsOn, "Bitiş tarihi", 10) || null;
  // Date.parse 30 Şubat gibi günleri kaydırabilir; geri yazınca aynı metin çıkmalı.
  if (endsOn) {
    const gun = /^\d{4}-\d{2}-\d{2}$/.test(endsOn) ? new Date(`${endsOn}T00:00:00Z`) : null;
    if (!gun || Number.isNaN(gun.getTime()) || gun.toISOString().slice(0, 10) !== endsOn) throw new ValidationError("Bitiş tarihi geçersiz.");
  }
  return Object.freeze({ message: message || "Mutlu yıllar! Yeni yılınız kutlu olsun.", snow: d.snow !== false, endsOn });
}

/** Son gün dahil açık kalır; ertesi gün (Türkiye saatiyle) kendiliğinden kapanır. */
export function isNewYearOver(data: { readonly endsOn?: unknown } | null | undefined, now: Date = new Date()): boolean {
  if (typeof data?.endsOn !== "string") return false;
  const bugun = new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10); // Europe/Istanbul
  return data.endsOn < bugun;
}

export type SiteDocument = FooterDocument | HeaderDocument | MaintenanceDocument | NewYearDocument;

export function validateSiteSetting(key: SiteSettingKey, input?: { data?: unknown; status?: unknown } | null, now: Date = new Date()): { data: SiteDocument; status: SiteSettingStatus } {
  const status = String(input?.status ?? "draft") as SiteSettingStatus;
  if (!SITE_SETTING_STATUSES.includes(status)) throw new ValidationError("Durum geçersiz.");
  switch (key) {
    case "footer":
      return { data: validateFooter(input?.data), status };
    case "header":
      return { data: validateHeader(input?.data), status };
    case "maintenance":
      return { data: validateMaintenance(input?.data), status };
    case "newyear": {
      const data = validateNewYear(input?.data);
      if (status === "published" && isNewYearOver(data, now)) throw new ValidationError("Bitiş tarihi geçmişte olamaz.");
      return { data, status };
    }
  }
}
