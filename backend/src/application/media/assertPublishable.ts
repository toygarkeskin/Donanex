"use strict";

import { ValidationError } from "../../domain/shared/errors";
import type { Repositories } from "../shared/contracts";

const KUTUPHANE_DOSYASI = /\/yuklenen\/([^/?#]+)/;

/**
 * Yayına YENİ çıkan görsellerin hakkını denetler: medya kütüphanesindeki
 * kaydında kaynak ya da kullanım hakkı eksikse işlem durur.
 *
 * `yayinda`: kayıt zaten yayındaysa gösterdiği görseller. Onlar yeniden
 * sorulmaz; yoksa eski kaydı olan bir ürünün fiyatı bile değiştirilemezdi.
 * Formdan doğrudan yüklenen görselin kütüphane kaydı yoktur, etkilenmez.
 */
export async function assertPublishableImages(
  repos: Pick<Repositories, "media">,
  gorseller: readonly unknown[],
  yayinda: readonly unknown[] = []
): Promise<void> {
  const adlar = new Set<string>();
  for (const adres of gorseller) {
    if (typeof adres !== "string" || yayinda.includes(adres)) continue;
    const ad = KUTUPHANE_DOSYASI.exec(adres)?.[1];
    if (ad) adlar.add(ad);
  }
  if (!adlar.size) return;
  const eksik = await repos.media.findUnpublishable([...adlar]);
  if (eksik.length) {
    throw new ValidationError(
      `"${eksik.join('", "')}" yayına çıkamaz: medya kütüphanesinde kaynak notunu ve kullanım hakkını girin.`
    );
  }
}
