"use strict";

import { ValidationError } from "../shared/errors";
import { optionalText } from "../shared/guards";

export const CARRIERS = Object.freeze([
  "Yurtiçi Kargo",
  "Aras Kargo",
  "MNG Kargo",
  "PTT Kargo",
  "Sürat Kargo",
  "UPS",
  "Diğer"
] as const);

/**
 * Kargo firmasının herkese açık takip sayfası. Mağaza bağlantıyı elle girmediyse, firma ve takip numarasından
 * üretilir. Kalıplar firmaların sitesine bağlıdır ve değişebilir; elle girilen bağlantı her zaman önceliklidir.
 */
const TAKIP_KALIPLARI: Readonly<Record<string, string>> = Object.freeze({
  "Yurtiçi Kargo": "https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=",
  "Aras Kargo": "https://kargotakip.araskargo.com.tr/mainpage.aspx?code=",
  "MNG Kargo": "https://www.mngkargo.com.tr/gonderi-takip/?takipNo=",
  "PTT Kargo": "https://gonderitakip.ptt.gov.tr/Track/Verify?q=",
  "Sürat Kargo": "https://www.suratkargo.com.tr/KargoTakip/?kargotakipno=",
  UPS: "https://www.ups.com/track?tracknum="
});

/** Yalnız harf, rakam ve tireli numaradan bağlantı üretilir; başka karakter varsa üretilmez (hata da vermez). */
const TAKIP_NO = /^[A-Za-z0-9-]{4,40}$/;

export function generatedTrackingUrl(carrier: string | null, trackingNumber: string | null): string | null {
  if (!carrier || !trackingNumber) return null;
  const kalip = TAKIP_KALIPLARI[carrier];
  if (!kalip || !TAKIP_NO.test(trackingNumber)) return null;
  return kalip + encodeURIComponent(trackingNumber);
}

export interface ShippingInput {
  carrier?: unknown;
  trackingNumber?: unknown;
  trackingUrl?: unknown;
}

export interface Shipping {
  readonly carrier: string | null;
  readonly trackingNumber: string | null;
  readonly trackingUrl: string | null;
}

/** Kargo bilgisi değer nesnesi. Boş alanlar null olarak saklanır. */
export function createShipping(input?: ShippingInput | null): Shipping {
  const data = input ?? {};
  const trackingUrl = optionalText(data.trackingUrl, "Takip bağlantısı", 500);

  if (trackingUrl) {
    // Yalnızca http/https: "javascript:" gibi bir şema mağaza panelinden
    // girilip müşteriye tıklatılabilirdi.
    let protocol: string | null = null;
    try {
      protocol = new URL(trackingUrl).protocol;
    } catch {
      /* aşağıda reddedilir */
    }
    if (protocol === null || !["http:", "https:"].includes(protocol)) {
      throw new ValidationError("Takip bağlantısı http:// veya https:// ile başlamalı.");
    }
  }

  const carrier = optionalText(data.carrier, "Kargo firması", 100);
  const trackingNumber = optionalText(data.trackingNumber, "Takip numarası", 100);

  return Object.freeze({
    carrier,
    trackingNumber,
    trackingUrl: trackingUrl ?? generatedTrackingUrl(carrier, trackingNumber)
  });
}
