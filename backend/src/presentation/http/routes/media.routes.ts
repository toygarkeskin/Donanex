"use strict";

import type { RouteContext } from "../types";
import type { Request, RequestHandler, Router } from "express";
import { raw } from "express";

import {
  UploadMediaCommand,
  UpdateMediaMetaCommand,
  ArchiveMediaCommand,
  ListMediaQuery,
  GetMediaUsageQuery
} from "../../../application/media";
import { yol, sorgu } from "../support/params";

/*
 * Medya kütüphanesi uçları; hem platform (/api/admin/media) hem mağaza
 * (/api/stores/:storeId/media) için AYNI tanım kullanılır, yalnızca kapsam
 * ve kapı farklıdır. Asıl yetki kararı handler içindedir (actor + kapsam +
 * işlem); rotadaki `may` birinci kattır.
 *
 * Yükleme gövdesi HAM ikilidir (ürün görseli ucuyla aynı biçim); açıklayıcı
 * alanlar URL kodlu başlıklarla gelir. İçerik türüne güvenilmez: tür ve
 * ölçüler handler'da baytlardan doğrulanır.
 */
const govde = raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: "6mb" });

function baslik(req: Request, ad: string): string | undefined {
  const ham = req.get(ad);
  if (ham === undefined) return undefined;
  try {
    return decodeURIComponent(ham);
  } catch {
    return undefined;
  }
}

export interface MediaRouteOptions {
  /** Kapsam: platformda null, mağazada yoldaki :storeId. */
  readonly storeIdOf: (req: Request) => string | null;
  /** İzin kapısı üretici (rota katmanı). */
  readonly may: (permission: string) => RequestHandler;
  readonly uploadLimiter: RequestHandler;
}

export function registerMediaRoutes(
  router: Router,
  { commands, queries }: Pick<RouteContext, "commands" | "queries">,
  { storeIdOf, may, uploadLimiter }: MediaRouteOptions,
  base: string
): void {
  router.get(base, may("media:read"), async (req, res) => {
    const yayin = sorgu(req, "yayinlanabilir");
    res.json(
      await queries.ask(
        new ListMediaQuery({
          storeId: storeIdOf(req),
          search: sorgu(req, "q"),
          tag: sorgu(req, "etiket"),
          archived: sorgu(req, "arsiv") === "1",
          publishable: yayin === "1" ? true : yayin === "0" ? false : undefined,
          page: Number(sorgu(req, "sayfa")) || 1,
          pageSize: Number(sorgu(req, "adet")) || 24
        }),
        req.context()
      )
    );
  });

  router.post(base, may("media:upload"), uploadLimiter, govde, async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(415).json({
        error: "unsupported_media_type",
        message: "Görsel PNG, JPEG ya da WebP olmalı ve ham veri olarak gönderilmeli."
      });
    }
    const sonuc = await commands.execute<{ media: unknown; duplicate: boolean }>(
      new UploadMediaCommand({
        storeId: storeIdOf(req),
        content: req.body,
        fileName: baslik(req, "X-Dosya-Adi"),
        altText: baslik(req, "X-Alt-Metin"),
        tags: baslik(req, "X-Etiketler"),
        source: baslik(req, "X-Kaynak"),
        rightsStatus: baslik(req, "X-Hak-Durumu")
      }),
      req.context()
    );
    res.status(sonuc.duplicate ? 200 : 201).json({
      ...sonuc,
      message: sonuc.duplicate ? "Bu görsel zaten kütüphanede; mevcut kayıt döndürüldü." : "Görsel yüklendi."
    });
  });

  router.get(`${base}/:mediaId/usage`, may("media:read"), async (req, res) => {
    res.json(
      await queries.ask(new GetMediaUsageQuery({ storeId: storeIdOf(req), mediaId: yol(req, "mediaId") }), req.context())
    );
  });

  router.patch(`${base}/:mediaId`, may("media:update"), async (req, res) => {
    const media = await commands.execute(
      new UpdateMediaMetaCommand({ storeId: storeIdOf(req), mediaId: yol(req, "mediaId"), data: req.body }),
      req.context()
    );
    res.json({ media, message: "Medya bilgileri güncellendi." });
  });

  router.post(`${base}/:mediaId/archive`, may("media:archive"), async (req, res) => {
    const media = await commands.execute(
      new ArchiveMediaCommand({ storeId: storeIdOf(req), mediaId: yol(req, "mediaId") }),
      req.context()
    );
    res.json({ media, message: "Medya arşivlendi." });
  });
}
