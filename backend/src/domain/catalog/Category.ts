"use strict";

import { ValidationError } from "../shared/errors";
import { requireText, optionalText, slugify, requireUploadedImage, requireUuid } from "../shared/guards";

/** Kategori oluşturulurken dışarıdan gelen ham girdi. */
export interface CategoryInput {
  name?: unknown;
  slug?: unknown;
  parentId?: string | null;
}

export const CATEGORY_STATUSES = ["active", "hidden"] as const;
export type CategoryStatus = (typeof CATEGORY_STATUSES)[number];

/** Yönetimden kategori ayrıntıları. */
export interface CategoryDetailsInput {
  name?: unknown;
  parentId?: unknown;
  description?: unknown;
  imageUrl?: unknown;
  position?: unknown;
  status?: unknown;
  seoTitle?: unknown;
  seoDescription?: unknown;
}

export interface CategoryDetails {
  readonly name: string;
  readonly parentId: string | null;
  readonly description: string;
  readonly imageUrl: string | null;
  readonly position: number;
  readonly status: CategoryStatus;
  readonly seoTitle: string;
  readonly seoDescription: string;
}

export function validateCategoryDetails(input?: CategoryDetailsInput | null): CategoryDetails {
  const data = input ?? {};
  const status = String(data.status ?? "active") as CategoryStatus;
  if (!CATEGORY_STATUSES.includes(status)) throw new ValidationError("Görünürlük geçersiz.");
  const position = data.position === undefined || data.position === null || data.position === "" ? 0 : Number(data.position);
  if (!Number.isInteger(position) || position < 0 || position > 10000) {
    throw new ValidationError("Sıra 0 ile 10000 arasında tam sayı olmalı.");
  }
  return Object.freeze({
    name: requireText(data.name, "Kategori adı", 120),
    parentId: data.parentId === undefined || data.parentId === null || data.parentId === "" ? null : requireUuid(data.parentId, "Üst kategori"),
    description: optionalText(data.description, "Açıklama", 500) ?? "",
    imageUrl:
      data.imageUrl === undefined || data.imageUrl === null || data.imageUrl === ""
        ? null
        : requireUploadedImage(data.imageUrl, "Kategori görseli"),
    position,
    status,
    seoTitle: optionalText(data.seoTitle, "SEO başlığı", 70) ?? "",
    seoDescription: optionalText(data.seoDescription, "SEO açıklaması", 160) ?? ""
  });
}

export interface Category {
  readonly name: string;
  readonly slug: string;
  readonly parentId: string | null;
}

export function createCategory(input?: CategoryInput | null): Category {
  const data = input ?? {};
  const name = requireText(data.name, "Kategori adı", 120);
  return Object.freeze({
    name,
    slug: slugify(data.slug || name),
    parentId: data.parentId ?? null
  });
}
