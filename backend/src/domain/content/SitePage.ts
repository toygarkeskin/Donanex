"use strict";

import { ValidationError } from "../shared/errors";
import { requireText, optionalText } from "../shared/guards";

/**
 * Bilgilendirme sayfaları: kural kaynağı. Adresler sabit listeden gelir (yeni
 * adres açılmaz). Metin düz yazıdır, HTML değildir: vitrin metni kaçışlayarak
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

export function requireSitePageSlug(value: unknown): SitePageSlug {
  if (typeof value !== "string" || !(SITE_PAGE_SLUGS as readonly string[]).includes(value)) {
    throw new ValidationError("Sayfa bulunamadı ya da yönetilemez.");
  }
  return value as SitePageSlug;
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
