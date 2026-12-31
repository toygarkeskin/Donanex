"use strict";

import { Router } from "express";
import type { RouteContext } from "../types";
import type { Sonuc } from "../support/results";
import { CompleteCheckoutFormCommand, HandlePaymentWebhookCommand } from "../../../application/ordering";

/**
 * Ödeme sağlayıcısının çağırdığı uçlar. Uygulama API'sinin CSRF korumasının
 * (Origin denetimi) DIŞINDA: geri dönüş, sağlayıcının sayfasından gelen
 * siteler arası bir form gönderimidir. Güven kaynağı Origin değil:
 *  - geri dönüş: token bizim açtığımız bir denemeye ait olmalı ve sonuç
 *    sağlayıcıya sunucudan SORULUR;
 *  - webhook: imza (X-IYZ-SIGNATURE-V3), zaman toleransı ve tekrar kaydı.
 */
export function paymentProviderRoutes({ commands, config }: Pick<RouteContext, "commands" | "config">): Router {
  const router = Router();

  // Tarayıcı ödeme sayfasından buraya POST eder (token ile); sonuç sayfasına yönlendirilir.
  router.post("/iyzico/callback", async (req, res) => {
    const sonucSayfasi = (orderId: string | null, sonuc: string) =>
      orderId ? `${config.publicUrl}/odeme/${orderId}?sonuc=${sonuc}` : `${config.publicUrl}/?odeme=${sonuc}`;
    try {
      const r = await commands.execute<Sonuc>(
        new CompleteCheckoutFormCommand({ token: req.body?.token, source: "callback" }),
        req.context()
      );
      const harita: Record<string, string> = { paid: "odendi", review: "inceleme", pending: "bekliyor", failed: "basarisiz", refunding: "iade", error: "hata" };
      res.redirect(303, sonucSayfasi(String(r.orderId), harita[String(r.outcome)] ?? "hata"));
    } catch {
      res.redirect(303, sonucSayfasi(null, "hata"));
    }
  });

  // Sağlayıcı bildirimi. 2xx dönmezse sağlayıcı yeniden gönderir; imzasız/eskiye 400.
  router.post("/iyzico/webhook", async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new HandlePaymentWebhookCommand({ payload: req.body ?? {}, signature: req.get("x-iyz-signature-v3") }),
      req.context()
    );
    res.json({ ok: true, ...(sonuc.duplicate ? { duplicate: true } : {}) });
  });

  return router;
}
