"use strict";

import type { RequestHandler } from "express";

import { GetPublishedSiteSettingQuery } from "../../../application/content";
import type { QueryBus } from "../../../application/shared/cqrs/bus";
import type { UseCaseContext } from "../../../application/shared/authorize";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Bakım sırasında bile geçmesi gereken yazma uçları: yönetim paneli (bakımı
 * kapatabilmek için), giriş/OAuth, ödeme sağlayıcısı geri çağrıları (para
 * alınmış bir ödemenin bildirimi kaybolmamalı) ve tarayıcı hata bildirimi.
 */
const ALLOWED = [/^\/api\/admin(\/|$)/, /^\/api\/auth(\/|$)/, /^\/oauth(\/|$)/, /^\/api\/payments\/provider(\/|$)/, /^\/api\/telemetry(\/|$)/];

/**
 * Bakım modu: yayındaki "maintenance" ayarı varsa, okuma istekleri (gezinme)
 * sürer; sepet, sipariş, hesap ve mağaza panelindeki yazma istekleri 503 ile
 * reddedilir. Ayar sorgusu 60 sn önbellekli; kayıt kaydedilince önbellek temizlenir.
 */
export function maintenance(queries: QueryBus<UseCaseContext>): RequestHandler {
  return async (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const path = req.originalUrl.split("?")[0] ?? "";
    if (ALLOWED.some((re) => re.test(path))) return next();
    let ayar: { data?: { message?: string } } | null = null;
    try {
      ayar = (await queries.ask(new GetPublishedSiteSettingQuery({ key: "maintenance" }), {})) as { data?: { message?: string } };
    } catch {
      return next(); // ayar okunamadı: bakım açık sayılmaz, site çalışmaya devam eder
    }
    // Yayında kayıt yoksa sorgu 404 değil `data: null` döner: bu bakım AÇIK demek değildir.
    if (!ayar || ayar.data == null) return next();
    res.set("Retry-After", "300");
    return res.status(503).json({ error: "maintenance", message: ayar.data?.message ?? "Site kısa süreli bakımda." });
  };
}
