"use strict";

import { ValidationError } from "../shared/errors";
import { requireText } from "../shared/guards";

/**
 * Ürün varyantları. Her varyant ayrı bir ürün satırıdır (kendi SKU'su,
 * stoğu, fiyatı); grup onları bağlar ve seçenek eksenlerini tanımlar.
 */
export const MAX_AXES = 3;
const EKSEN_UZUNLUK = 30;
const DEGER_UZUNLUK = 50;

export interface VariantGroupInput {
  readonly name: string;
  readonly axes: readonly string[];
}

export interface VariantSelection {
  /** Eksen sırasıyla seçenekler: { Kapasite: "32 GB", Renk: "Siyah" } */
  readonly options: Readonly<Record<string, string>>;
  /** Karşılaştırma anahtarı (büyük/küçük harf ve boşluk duyarsız). */
  readonly key: string;
  /** Okunur açıklama: "Kapasite: 32 GB · Renk: Siyah" */
  readonly label: string;
}

const sade = (s: string) => s.trim().replace(/\s+/g, " ");
const anahtar = (s: string) => sade(s).toLocaleLowerCase("tr-TR");

export function validateVariantGroup(data: Record<string, unknown> | null | undefined): VariantGroupInput {
  const d = data ?? {};
  const name = requireText(d.name, "Grup adı", 150);
  const ham = Array.isArray(d.axes) ? d.axes : typeof d.axes === "string" ? d.axes.split(",") : [];
  const axes = ham.map((a) => sade(String(a ?? ""))).filter(Boolean);
  if (!axes.length || axes.length > MAX_AXES) {
    throw new ValidationError(`1 ile ${MAX_AXES} arasında seçenek türü girin (ör. Kapasite, Renk).`);
  }
  if (axes.some((a) => a.length > EKSEN_UZUNLUK)) throw new ValidationError(`Seçenek türü en fazla ${EKSEN_UZUNLUK} karakter olabilir.`);
  if (new Set(axes.map(anahtar)).size !== axes.length) throw new ValidationError("Aynı seçenek türü iki kez yazılmış.");
  return Object.freeze({ name, axes: Object.freeze(axes) });
}

/** Ürünün bu gruptaki seçenekleri: her eksen için tam bir değer. */
export function validateVariantOptions(axes: readonly string[], raw: unknown): VariantSelection {
  const giris = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const bilinmeyen = Object.keys(giris).filter((k) => !axes.includes(k));
  if (bilinmeyen.length) throw new ValidationError(`Bu grupta olmayan seçenek: ${bilinmeyen.join(", ")}.`);
  const options: Record<string, string> = {};
  for (const eksen of axes) {
    const deger = sade(String(giris[eksen] ?? ""));
    if (!deger) throw new ValidationError(`"${eksen}" seçeneğini girin.`);
    if (deger.length > DEGER_UZUNLUK) throw new ValidationError(`"${eksen}" en fazla ${DEGER_UZUNLUK} karakter olabilir.`);
    options[eksen] = deger;
  }
  return Object.freeze({
    options: Object.freeze(options),
    key: axes.map((a) => `${anahtar(a)}=${anahtar(options[a])}`).join("|"),
    label: variantLabel(axes, options)
  });
}

export const variantLabel = (axes: readonly string[], options: Readonly<Record<string, string>>): string =>
  axes.map((a) => `${a}: ${options[a]}`).join(" · ");
