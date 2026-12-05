"use strict";

import { ValidationError } from "../shared/errors";

/** Kullanım hakkı durumu. 'unknown' ise görsel yayına çıkmaz. */
export const RIGHTS_STATUSES = ["unknown", "owned", "licensed", "permission"] as const;
export type RightsStatus = (typeof RIGHTS_STATUSES)[number];

export const ALT_MAX = 250;
export const SOURCE_MAX = 200;
export const TAG_MAX = 30;
export const TAGS_MAX_COUNT = 10;

export function normalizeAlt(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ValidationError("Alt metin yazı olmalı.");
  const text = value.trim();
  if (text.length > ALT_MAX) throw new ValidationError(`Alt metin en fazla ${ALT_MAX} karakter olabilir.`);
  return text;
}

export function normalizeSource(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ValidationError("Kaynak yazı olmalı.");
  const text = value.trim();
  if (text.length > SOURCE_MAX) throw new ValidationError(`Kaynak en fazla ${SOURCE_MAX} karakter olabilir.`);
  return text;
}

export function normalizeRights(value: unknown): RightsStatus {
  if (value === undefined || value === null || value === "") return "unknown";
  if (typeof value !== "string" || !(RIGHTS_STATUSES as readonly string[]).includes(value)) {
    throw new ValidationError("Kullanım hakkı durumu geçersiz.");
  }
  return value as RightsStatus;
}

/** Etiketler: küçük harf, kırpılmış, tekrarsız; en fazla 10 adet. */
export function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : null;
  if (!list) throw new ValidationError("Etiketler liste olmalı.");
  const tags = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") throw new ValidationError("Etiket yazı olmalı.");
    const tag = item.trim().toLocaleLowerCase("tr-TR");
    if (!tag) continue;
    if (tag.length > TAG_MAX) throw new ValidationError(`Etiket en fazla ${TAG_MAX} karakter olabilir.`);
    tags.add(tag);
  }
  if (tags.size > TAGS_MAX_COUNT) throw new ValidationError(`En fazla ${TAGS_MAX_COUNT} etiket eklenebilir.`);
  return [...tags];
}

/** Kaynağı bilinmeyen ya da hakkı belirsiz görsel yayına çıkamaz (veritabanındaki publishable ile aynı kural). */
export function isPublishable(rights: RightsStatus, source: string): boolean {
  return rights !== "unknown" && source.trim().length > 0;
}
