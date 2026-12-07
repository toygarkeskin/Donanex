"use strict";

import { ValidationError } from "../shared/errors";
import { requireText, optionalText } from "../shared/guards";

/**
 * Bilgilendirme sayfaları: kural kaynağı. Dokuz sabit adres koddadır; panelden
 * ek sayfa da açılabilir (aşağıda, /sayfa/<adres>). Metin düz yazıdır, HTML değildir: vitrin metni kaçışlayarak
 * çizer, betik ya da etiket taşınamaz.
 *
 * Biçim: boş satır paragrafı ayırır; "## " ile başlayan satır ara başlık;
 * "- " ile başlayan satırlar madde listesi.
 */
export const SITE_PAGE_SLUGS = [
  "hakkimizda", "kvkk", "gizlilik", "cerez-politikasi", "mesafeli-satis",
  "iptal-iade", "garanti", "odeme-guvenlik", "sss"
] as const;
export type SitePageSlug = (typeof SITE_PAGE_SLUGS)[number];

export const SITE_PAGE_STATUSES = ["draft", "published"] as const;
export type SitePageStatus = (typeof SITE_PAGE_STATUSES)[number];

export const SITE_PAGE_BODY_MAX = 30000;

export interface SitePageInput {
  title?: unknown;
  description?: unknown;
  body?: unknown;
  status?: unknown;
}

export interface SitePageDetails {
  readonly title: string;
  readonly description: string;
  readonly body: string;
  readonly status: SitePageStatus;
}

/*
 * Panelden açılan ek sayfalar (karar 95): vitrinde /sayfa/<adres> altında
 * durur, bu yüzden uygulamanın kendi rotalarıyla çakışamaz. Adres küçük harf,
 * rakam ve tirelerden oluşur (Türkçe karakter yok: bağlantı paylaşımında
 * bozulmasın). Sabit dokuz sayfanın adresi ek sayfa olarak açılamaz.
 */
export const CUSTOM_PAGE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CUSTOM_PAGE_LIMIT = 50;

export function isFixedSitePageSlug(value: unknown): value is SitePageSlug {
  return typeof value === "string" && (SITE_PAGE_SLUGS as readonly string[]).includes(value);
}

export function isCustomSitePageSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 3 &&
    value.length <= 40 &&
    CUSTOM_PAGE_SLUG_PATTERN.test(value) &&
    !isFixedSitePageSlug(value)
  );
}

/** Sabit sayfa ya da kurala uyan ek sayfa adresi; değilse 400. */
export function requireSitePageSlug(value: unknown): string {
  if (isFixedSitePageSlug(value) || isCustomSitePageSlug(value)) return value;
  throw new ValidationError(
    "Sayfa adresi geçersiz: 3–40 karakter; küçük harf, rakam ve tire (örnek: kargo-bilgisi)."
  );
}

/** Vitrindeki yol: sabit sayfa kökte, ek sayfa /sayfa/ altında. */
export function sitePagePath(slug: string): string {
  return isFixedSitePageSlug(slug) ? `/${slug}` : `/sayfa/${slug}`;
}

export function validateSitePage(input?: SitePageInput | null): SitePageDetails {
  const data = input ?? {};
  const status = String(data.status ?? "draft") as SitePageStatus;
  if (!SITE_PAGE_STATUSES.includes(status)) throw new ValidationError("Durum geçersiz.");
  const body = requireText(data.body, "Sayfa metni", SITE_PAGE_BODY_MAX).replace(/\r\n/g, "\n");
  return Object.freeze({
    title: requireText(data.title, "Başlık", 120),
    description: optionalText(data.description, "Açıklama", 300) ?? "",
    body,
    status
  });
}
