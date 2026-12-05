"use strict";

import { ValidationError } from "../shared/errors";
import { requireText, optionalText, slugify, requireUploadedImage } from "../shared/guards";

/** Marka oluşturulurken dışarıdan gelen ham girdi. */
export interface BrandInput {
  name?: unknown;
}

export const BRAND_STATUSES = ["active", "hidden"] as const;
export type BrandStatus = (typeof BRAND_STATUSES)[number];

/** Yönetimden marka ayrıntıları (ad, açıklama, logo, onay, görünürlük). */
export interface BrandDetailsInput {
  name?: unknown;
  description?: unknown;
  logoUrl?: unknown;
  verified?: unknown;
  status?: unknown;
}

export interface BrandDetails {
  readonly name: string;
  readonly description: string;
  readonly logoUrl: string | null;
  readonly verified: boolean;
  readonly status: BrandStatus;
}

export function validateBrandDetails(input?: BrandDetailsInput | null): BrandDetails {
  const data = input ?? {};
  const status = String(data.status ?? "active") as BrandStatus;
  if (!BRAND_STATUSES.includes(status)) throw new ValidationError("Görünürlük geçersiz.");
  if (data.verified !== undefined && typeof data.verified !== "boolean") {
    throw new ValidationError("Onay işareti doğru ya da yanlış olmalı.");
  }
  return Object.freeze({
    name: requireText(data.name, "Marka adı", 120),
    description: optionalText(data.description, "Açıklama", 2000) ?? "",
    logoUrl:
      data.logoUrl === undefined || data.logoUrl === null || data.logoUrl === ""
        ? null
        : requireUploadedImage(data.logoUrl, "Logo"),
    verified: data.verified === true,
    status
  });
}

export interface Brand {
  readonly name: string;
  readonly slug: string;
}

/**
 * Marka: ürünü KİMİN ürettiği ("Kingston"). Kısa ad (adres) her zaman addan
 * türetiliyor; "Kingston", "KINGSTON" ve "kingston" aynı markadır.
 */
export function createBrand(input?: BrandInput | null): Brand {
  const name = requireText((input ?? {}).name, "Marka adı", 120);
  return Object.freeze({ name, slug: slugify(name) });
}
