"use strict";

import crypto from "node:crypto";
import type { RequestHandler } from "express";

import { parseCookies } from "../support/cookies";
import type { Logger } from "../../../application/shared/contracts";
import type { LogLevel } from "../../../infrastructure/logging/SeqLogger";

/** Türev günlükçü üretebilen günlükçü (SeqLogger.child). */
export interface ChildLogger extends Logger {
  child(context: Record<string, unknown>): ChildLogger;
}

/**
 * Her isteğe kimlik ve bağlam ekler: istek numarası, istemci IP'si, tarayıcı.
 * Bu bağlam hem günlüklere hem denetim kaydına gider; bir sorunu uçtan uca
 * izlemek için tek bir numara yeter.
 */
export function requestContext(logger: ChildLogger): RequestHandler {
  return (req, res, next) => {
    // İstemciden gelen numara 64 karakterle sınırlı: günlüğe sınırsız metin yazılmasın.
    req.id = req.get("x-request-id")?.slice(0, 64) || crypto.randomUUID();
    req.cookies = parseCookies(req);
    req.log = logger.child({ RequestId: req.id });
    req.context = () => ({
      requestId: req.id,
      actorId: req.auth?.userId ?? null,
      policy: req.auth?.policy ?? null,
      ip: req.ip,
      userAgent: req.get("user-agent") || null
    });
    res.setHeader("X-Request-Id", req.id);
    next();
  };
}

/**
 * İstek ölçümü: yöntem + ROTA DESENİ ("/api/me/orders/:orderId") başına süre ve
 * durum. Gerçek kimlikler anahtara girmez; uç sayısı sınırlı kalır.
 */
export function requestMetrics(metrics: { record(key: string, status: number, durationMs: number): void }): RequestHandler {
  return (req, res, next) => {
    const startedAt = process.hrtime.bigint();
    res.on("finish", () => {
      /*
       * Express, alt yönlendiriciden çıkınca req.baseUrl'i sıfırlıyor; bu yüzden
       * desen, gerçek yoldaki parametre DEĞERLERİ rota adlarıyla değiştirilerek
       * üretiliyor: "/api/me/orders/PZ-2026-001005" → "/api/me/orders/:orderId".
       */
      let desen = "(eşleşmeyen yol)";
      if (req.route?.path) {
        desen = req.originalUrl.split("?")[0];
        for (const [ad, deger] of Object.entries(req.params ?? {})) {
          if (typeof deger !== "string" || !deger) continue;
          desen = desen.split(`/${encodeURIComponent(deger)}`).join(`/:${ad}`).split(`/${deger}`).join(`/:${ad}`);
        }
        // Üst yönlendiricinin parametreleri (/:storeId) alt rotada görünmüyor:
        // kalan kimlik ve numaralar da yer tutucuya çevrilir (anahtar sayısı sınırlı kalsın).
        desen = desen
          .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, "/:id")
          .replace(/\/(PZ|IA|GT|DT)-\d{4}-\d{6}(?=\/|$)/gi, "/:no")
          .replace(/\/\d+(?=\/|$)/g, "/:n");
      }
      metrics.record(`${req.method} ${desen}`, res.statusCode, Number(process.hrtime.bigint() - startedAt) / 1e6);
    });
    next();
  };
}

/** Tek satırlık erişim günlüğü. Sorgu dizesi ve gövde YAZILMAZ. */
export function accessLog(): RequestHandler {
  return (req, res, next) => {
    const startedAt = process.hrtime.bigint();
    res.on("finish", () => {
      const path = req.originalUrl.split("?")[0];
      if (path === "/api/health") return;
      const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const level: LogLevel = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
      req.log[level]("{Method} {Path} {StatusCode} ({Duration} ms)", {
        Method: req.method,
        Path: path,
        StatusCode: res.statusCode,
        Duration: Number(ms.toFixed(1)),
        UserId: req.auth?.userId ?? null
      });
    });
    next();
  };
}
