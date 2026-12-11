"use strict";

import type { RouteContext } from "../types";

import { yol } from "../support/params";
import { Router } from "express";
import {
  ListProductsQuery,
  GetProductQuery,
  ListCategoriesQuery,
  ListBrandsQuery,
  GetBrandQuery,
  ListRecommendationsQuery
} from "../../../application/catalog";
import { ListStoresQuery, GetStoreQuery } from "../../../application/stores";
import {
  ListLiveBannersQuery,
  GetPublishedPageQuery,
  GetPublishedSiteSettingQuery,
  ListPublishedCustomPagesQuery
} from "../../../application/content";

/**
 * Vitrin. Tamamı herkese açıktır: kayıtsız kullanıcı ürünleri görür,
 * arar ve filtreler. Giriş yalnızca sipariş geçmişi gibi kişisel
 * bilgiler için gerekir.
 */
export function catalogRoutes({ queries }: Pick<RouteContext, "queries">): Router {
  const router = Router();

  /*
   * Öneriler: ?urun=<id>&urun=<id> (sepet ya da ürün sayfası). Ürün yoksa
   * farklı kategorilerden en yeni ürünler döner (boş sepet).
   */
  router.get("/oneriler", async (req, res) => {
    res.json(await queries.ask(new ListRecommendationsQuery({ productIds: req.query.urun, limit: req.query.adet })));
  });

  router.get("/products", async (req, res) => {
    res.json(await queries.ask(new ListProductsQuery(req.query)));
  });

  router.get("/products/:storeSlug/:productSlug", async (req, res) => {
    res.json(
      await queries.ask(
        new GetProductQuery({ storeSlug: yol(req, "storeSlug"), productSlug: yol(req, "productSlug") })
      )
    );
  });

  router.get("/categories", async (_req, res) => {
    res.json({ items: await queries.ask(new ListCategoriesQuery()) });
  });

  // ?tumu=1: ürün formu için ürünü olmayan markalar da.
  router.get("/brands", async (req, res) => {
    res.json({ items: await queries.ask(new ListBrandsQuery({ tumu: req.query.tumu === "1" })) });
  });

  router.get("/brands/:slug", async (req, res) => {
    res.json(await queries.ask(new GetBrandQuery({ slug: yol(req, "slug") })));
  });

  // Vitrin banner'ları: yayında ve zaman penceresi içindekiler (?alan=home_hero).
  router.get("/banners", async (req, res) => {
    res.json({ items: await queries.ask(new ListLiveBannersQuery({ placement: req.query.alan })) });
  });

  // Panelden açılan ek sayfalar (yalnız yayındakiler; karar 95).
  router.get("/pages", async (_req, res) => {
    res.json({ items: await queries.ask(new ListPublishedCustomPagesQuery()) });
  });

  // Bilgilendirme sayfası: yayındaysa panelden girilen metin; yoksa 404 (istemci varsayılana döner).
  router.get("/pages/:slug", async (req, res) => {
    res.json(await queries.ask(new GetPublishedPageQuery({ slug: yol(req, "slug") })));
  });

  // Footer vb. site ayarı: yayındaysa panelden girilen; yoksa `data: null` (istemci koddaki varsayılana döner).
  router.get("/site-settings/:key", async (req, res) => {
    res.json(await queries.ask(new GetPublishedSiteSettingQuery({ key: yol(req, "key") })));
  });

  router.get("/storefront/stores", async (req, res) => {
    res.json({ items: await queries.ask(new ListStoresQuery(req.query)) });
  });

  router.get("/storefront/stores/:slug", async (req, res) => {
    res.json(await queries.ask(new GetStoreQuery({ slug: yol(req, "slug") })));
  });

  return router;
}

