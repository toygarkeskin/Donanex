"use strict";

import { ValidationError } from "../shared/errors";
import { requireText, optionalText, requireUploadedImage } from "../shared/guards";

/**
 * Vitrin banner'ı: kural kaynağı. Doğrulama burada; API, panel ve ileride
 * başka istemciler aynı kuralı kullanır.
 */

export const BANNER_PLACEMENTS = ["home_hero", "home_strip"] as const;
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number];

export const BANNER_STATUSES = ["draft", "published", "paused", "archived"] as const;
export type BannerStatus = (typeof BANNER_STATUSES)[number];

/** Durum geçişleri backend'de tek noktadan: panel butonu kuralın kaynağı değildir. */
const GECISLER: Record<BannerStatus, readonly BannerStatus[]> = {
  draft: ["published", "archived"],
  published: ["paused", "archived"],
  paused: ["published", "archived"],
  archived: ["draft"]
};

export function assertBannerTransition(from: BannerStatus, to: BannerStatus): void {
  if (!GECISLER[from].includes(to)) {
    throw new ValidationError(`Banner "${from}" durumundan "${to}" durumuna geçirilemez.`);
  }
}

export interface BannerInput {
  placement?: unknown;
  eyebrow?: unknown;
  title?: unknown;
  subtitle?: unknown;
  ctaLabel?: unknown;
  targetPath?: unknown;
  imageUrl?: unknown;
  imageMobileUrl?: unknown;
  imageAlt?: unknown;
  imageRights?: unknown;
  priority?: unknown;
  sortOrder?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
}

export interface Banner {
  readonly placement: BannerPlacement;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly ctaLabel: string;
  readonly targetPath: string;
  readonly imageUrl: string;
  readonly imageMobileUrl: string | null;
  readonly imageAlt: string;
  readonly imageRights: string;
  readonly priority: number;
  readonly sortOrder: number;
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
}

/**
 * Yalnızca site içi yol: "/" ile başlar, "//" ya da "/\" ile başlamaz (dış
 * adrese kayma), boşluk ve kontrol karakteri içermez.
 */
export function requireInternalPath(value: unknown, field: string): string {
  const text = requireText(value, field, 300);
  if (!text.startsWith("/") || text.startsWith("//") || text.startsWith("/\\") || /[\s\u0000-\u001f]/.test(text)) {
    throw new ValidationError(`${field} site içi bir yol olmalı (ör. /urunler?kategori=mouse).`);
  }
  return text;
}

function optionalDate(value: unknown, field: string): Date | null {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new ValidationError(`${field} geçerli bir tarih olmalı.`);
  return date;
}

function intInRange(value: unknown, field: string, min: number, max: number): number {
  if (value === undefined || value === null || value === "") return 0;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ValidationError(`${field} ${min} ile ${max} arasında tam sayı olmalı.`);
  }
  return n;
}

export function createBanner(input?: BannerInput | null): Banner {
  const data = input ?? {};
  const placement = String(data.placement ?? "home_hero") as BannerPlacement;
  if (!BANNER_PLACEMENTS.includes(placement)) throw new ValidationError("Gösterim alanı geçersiz.");

  const startsAt = optionalDate(data.startsAt, "Başlangıç zamanı");
  const endsAt = optionalDate(data.endsAt, "Bitiş zamanı");
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new ValidationError("Bitiş zamanı başlangıçtan sonra olmalı.");
  }

  const ctaLabel = optionalText(data.ctaLabel, "Buton etiketi", 40) ?? "";
  return Object.freeze({
    placement,
    eyebrow: optionalText(data.eyebrow, "Üst başlık", 60) ?? "",
    title: requireText(data.title, "Başlık", 120),
    subtitle: optionalText(data.subtitle, "Açıklama", 240) ?? "",
    ctaLabel,
    targetPath: requireInternalPath(data.targetPath, "Bağlantı"),
    imageUrl: requireUploadedImage(data.imageUrl, "Masaüstü görseli"),
    imageMobileUrl:
      data.imageMobileUrl === undefined || data.imageMobileUrl === null || data.imageMobileUrl === ""
        ? null
        : requireUploadedImage(data.imageMobileUrl, "Mobil görsel"),
    imageAlt: requireText(data.imageAlt, "Görsel alternatif metni", 200),
    imageRights: requireText(data.imageRights, "Görsel kullanım hakkı / kaynak notu", 300),
    priority: intInRange(data.priority, "Öncelik", 0, 100),
    sortOrder: intInRange(data.sortOrder, "Sıra", 0, 1000),
    startsAt,
    endsAt
  });
}

/** Banner şu an vitrinde gösterilir mi: yayında ve zaman penceresinin içinde. */
export function isBannerLive(
  banner: { status: string; startsAt: Date | string | null; endsAt: Date | string | null },
  now: Date
): boolean {
  if (banner.status !== "published") return false;
  if (banner.startsAt && new Date(banner.startsAt) > now) return false;
  if (banner.endsAt && new Date(banner.endsAt) <= now) return false;
  return true;
}
