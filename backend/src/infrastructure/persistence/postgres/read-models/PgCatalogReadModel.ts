"use strict";

import type { Pool } from "pg";
import { escapeLike, money, binder, paginate } from "./sql";
import type { CatalogReadModel, ListFilters, Row } from "../../../../application/shared/contracts";
import { MAX_REDEEM_PERCENT, POINT_VALUE_CENTS } from "../../../../domain/ordering/Loyalty";

const CARD = `
  p.id, p.slug, p.name, p.image_url AS "imageUrl", p.stock, p.status,
  ${money("p.price_cents")} AS price,
  s.id AS "storeId", s.slug AS "storeSlug", s.name AS "storeName",
  c.slug AS "categorySlug", c.name AS "categoryName",
  b.slug AS "brandSlug", b.name AS "brandName",
  p.published_at AS "publishedAt",
  /*
   * Kartın fareyle gezilen görselleri: kapak + galeriden ilk dördü.
   * Önceden galeri yalnızca ürün detayında okunuyordu; artık kart da fareyi
   * yatay gezdirince fotoğraf değiştiriyor. Taşınan şey yalnızca birkaç
   * adres (metin), görsellerin kendisi değil — görseller tarayıcıda ancak
   * fare üstüne geldiğinde iniyor.
   */
  array_remove(ARRAY[p.image_url]::text[] || COALESCE(p.gallery_urls[1:4]::text[], ARRAY[]::text[]), NULL) AS "previewUrls",
  -- Varyantlı üründe satıştaki seçenek sayısı (kartta "3 seçenek").
  CASE WHEN p.variant_group_id IS NULL THEN NULL
       ELSE (SELECT COUNT(*)::int FROM products v WHERE v.variant_group_id = p.variant_group_id AND v.status = 'active')
  END AS "variantCount",
  -- Karttaki yıldızlar: ürün sayfasıyla aynı kural, yalnızca yayındaki yorumlar.
  (SELECT ROUND(AVG(r.rating)::numeric, 1)::float FROM product_reviews r
    WHERE r.product_id = p.id AND r.status = 'published') AS "ratingAverage",
  (SELECT COUNT(*)::int FROM product_reviews r
    WHERE r.product_id = p.id AND r.status = 'published') AS "ratingCount"`;

/*
 * Varyant grubu vitrinde TEK kart. Temsilci, FİLTRELERE UYAN varyantlar
 * arasından stokta olan en ucuzudur: "32 GB" aranınca kart 32 GB varyantı
 * olur, grup listeden kaybolmaz. Aynı ürünün beş rengi listeyi beş kez
 * doldurmaz.
 */
const TEMSILCI_SIRASI = `ROW_NUMBER() OVER (
  PARTITION BY COALESCE(p.variant_group_id, p.id)
  ORDER BY (p.stock > 0) DESC, p.price_cents, p.id
) AS _sira`;
const SIRALAMA_SUTUNLARI = `p.published_at AS _yayin, p.created_at AS _olusma, p.price_cents AS _fiyat, p.name AS _ad`;

/**
 * Sıralama seçenekleri BURADA sabittir: kullanıcının gönderdiği metin asla
 * doğrudan ORDER BY'a girmez, yalnızca bu haritada anahtar arar.
 */
const SORTS: Record<string, string> = {
  /*
   * "En yeni" = rafa en son konan: yayına alınma anı, oluşturulma değil.
   * Taslak kaydedilip sonradan yayınlanan ürün de şeridin başına geliyor
   * (bkz. 007_product_published_at.sql).
   */
  newest: "_yayin DESC NULLS LAST, _olusma DESC, id DESC",
  price_asc: "_fiyat ASC, id",
  price_desc: "_fiyat DESC, id",
  name_asc: "_ad ASC, id"
};

export class PgCatalogReadModel implements CatalogReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  /** Vitrin: yalnızca aktif mağazaların yayındaki ürünleri. */
  async listProducts(filters: ListFilters): Promise<Row> {
    const { params, bind } = binder();
    const where = ["p.status = 'active'", "s.status = 'active'"];

    if (filters.search) {
      const term = bind(`%${escapeLike(filters.search)}%`);
      // Tek OR koşulunda planlayıcı üçlü harf dizinlerini seçmiyor; iki küme ayrı bulunup birleştirilir.
      where.push(`p.id IN (
        SELECT id FROM products WHERE name ILIKE ${term} OR description ILIKE ${term}
        UNION ALL
        SELECT id FROM products WHERE store_id IN (SELECT id FROM stores WHERE name ILIKE ${term}))`);
    }
    // Çoklu seçim: aynı türden filtreler VEYA'lanır (laptop YA DA monitör),
    // farklı türdekiler VE'lenir (laptop kategorisi VE şu mağaza).
    // ANY(...) kullanılıyor; slug'lar yine parametre olarak bağlanıyor,
    // sorgu metnine girmiyor.
    if (filters.categorySlugs?.length) where.push(`c.slug = ANY(${bind(filters.categorySlugs)}::text[])`);
    if (filters.storeSlugs?.length) where.push(`s.slug = ANY(${bind(filters.storeSlugs)}::text[])`);
    if (filters.brandSlugs?.length) where.push(`b.slug = ANY(${bind(filters.brandSlugs)}::text[])`);
    if (filters.minPriceCents !== null) where.push(`p.price_cents >= ${bind(filters.minPriceCents)}`);
    if (filters.maxPriceCents !== null) where.push(`p.price_cents <= ${bind(filters.maxPriceCents)}`);
    if (filters.inStockOnly) where.push("p.stock > 0");

    const from = `
      FROM products p
      JOIN stores s ON s.id = p.store_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE ${where.join(" AND ")}`;

    const count = await this.db.query(
      `SELECT COUNT(DISTINCT COALESCE(p.variant_group_id, p.id))::int AS total ${from}`,
      params
    );
    const { rows } = await this.db.query(
      `SELECT * FROM (SELECT ${CARD}, ${SIRALAMA_SUTUNLARI}, ${TEMSILCI_SIRASI} ${from}) aday
       WHERE _sira = 1
       ORDER BY ${SORTS[filters.sort] || SORTS.newest}
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    // Sıralama ve seçim yardımcı sütunları yanıta girmez.
    const kartlar = rows.map(({ _sira, _yayin, _olusma, _fiyat, _ad, ...kart }) => kart);
    return paginate(kartlar, count.rows[0].total, filters);
  }

  async loyaltySummary(userId: string): Promise<Row> {
    const { rows: bakiye } = await this.db.query(
      "SELECT COALESCE(SUM(points), 0)::int AS balance FROM loyalty_ledger WHERE user_id = $1",
      [userId]
    );
    const { rows } = await this.db.query(
      `SELECT l.points, l.reason, l.created_at AS "createdAt", o.order_number AS "orderNumber"
       FROM loyalty_ledger l
       JOIN order_packages op ON op.id = l.package_id
       JOIN orders o ON o.id = op.order_id
       WHERE l.user_id = $1 ORDER BY l.id DESC LIMIT 50`,
      [userId]
    );
    return {
      balance: bakiye[0].balance,
      // Ödemede kullanım kuralı (ekran hesabı için): 1 puan = pointValueCents, sipariş tutarının en çok %maxRedeemPercent'i.
      pointValueCents: POINT_VALUE_CENTS,
      maxRedeemPercent: MAX_REDEEM_PERCENT,
      items: rows
    };
  }

  async listFavorites(userId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT ${CARD}
       FROM favorites f
       JOIN products p ON p.id = f.product_id
       JOIN stores s ON s.id = p.store_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE f.user_id = $1 AND p.status = 'active' AND s.status = 'active'
       ORDER BY f.created_at DESC
       LIMIT 200`,
      [userId]
    );
    return rows;
  }

  async getProductBySlug(storeSlug: string, productSlug: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      // Galeri YALNIZCA ürün detayında okunuyor: listelerde kart tek görsel
      // gösteriyor, oraya da taşımak her sayfada boşuna veri çekmek olurdu.
      `SELECT ${CARD}, p.description, p.sku, p.gallery_urls AS "galleryUrls",
              s.description AS "storeDescription",
              p.variant_options AS "variantOptions", vg.axes AS "variantAxes",
              -- Satıştaki kardeş varyantlar (bu ürün dahil): seçici bunlardan kurulur.
              CASE WHEN p.variant_group_id IS NULL THEN NULL ELSE (
                SELECT json_agg(json_build_object(
                  'id', v.id, 'slug', v.slug, 'sku', v.sku, 'options', v.variant_options,
                  'stock', v.stock, 'price', ${money("v.price_cents")}
                ) ORDER BY v.variant_key)
                FROM products v WHERE v.variant_group_id = p.variant_group_id AND v.status = 'active'
              ) END AS variants
       FROM products p
       LEFT JOIN product_variant_groups vg ON vg.id = p.variant_group_id
       JOIN stores s ON s.id = p.store_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       WHERE s.slug = $1 AND p.slug = $2 AND p.status = 'active' AND s.status = 'active'`,
      [storeSlug, productSlug]
    );
    return rows[0] || null;
  }

  async listCategories(): Promise<Row[]> {
    const { rows } = await this.db.query(
      /*
       * imageUrl: ana sayfadaki kategori kutusunun görseli.
       *
       * Kategorinin kendi fotoğrafı yok ve uydurmak istemiyoruz; onun
       * yerine o kategorideki EN YENİ ürünün fotoğrafı kullanılıyor.
       * Gerçek katalog verisi, kategori boşaldığında da kendiliğinden
       * boşalıyor — elle bakımı olan ayrı bir görsel alanı değil.
       */
      `SELECT c.id, c.slug, c.name, c.description, c.seo_title AS "seoTitle", c.seo_description AS "seoDescription",
              -- Sayım ve görsel yalnız vitrinde görünen ürünlerden: askıdaki mağazanınki girmez.
              COUNT(p.id) FILTER (WHERE s.id IS NOT NULL)::int AS "productCount",
              COALESCE(c.image_url, (ARRAY_AGG(p.image_url ORDER BY p.created_at DESC)
                 FILTER (WHERE p.image_url IS NOT NULL AND s.id IS NOT NULL))[1]) AS "imageUrl"
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id AND p.status = 'active'
       LEFT JOIN stores s ON s.id = p.store_id AND s.status = 'active'
       WHERE c.status = 'active'
       GROUP BY c.id
       ORDER BY c.position, c.name`
    );
    return rows;
  }

  /** Yönetim: gizli kategoriler dahil; ürün sayısı durumdan bağımsız (silme kararı için). */
  async listCategoriesForAdmin(): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT c.id, c.slug, c.name, c.parent_id AS "parentId", c.description, c.image_url AS "imageUrl",
              c.position, c.status, c.seo_title AS "seoTitle", c.seo_description AS "seoDescription", c.version,
              (SELECT COUNT(*)::int FROM products p WHERE p.category_id = c.id) AS "productCount",
              (SELECT COUNT(*)::int FROM categories k WHERE k.parent_id = c.id) AS "childCount"
       FROM categories c
       ORDER BY c.position, c.name`
    );
    return rows;
  }

  /** Mağaza paneli: taslak ve arşivli ürünler de görünür. */
  async listStoreProducts(storeId: string, filters: ListFilters): Promise<Row> {
    const { params, bind } = binder([storeId]);
    const where = ["p.store_id = $1"];

    if (filters.search) {
      const term = bind(`%${escapeLike(filters.search)}%`);
      where.push(`(p.name ILIKE ${term} OR p.sku ILIKE ${term})`);
    }
    if (filters.status) where.push(`p.status = ${bind(filters.status)}`);

    const from = `FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${where.join(" AND ")}`;
    const count = await this.db.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const { rows } = await this.db.query(
      // galleryUrls burada da gerekli: panelin düzenleme formu ürünü BU
      // listeden dolduruyor. Alan gelmezse form galeriyi boş sanır ve
      // kaydederken var olan ek görselleri siler.
      `SELECT p.id, p.slug, p.sku, p.name, p.description, p.stock, p.status,
              p.image_url AS "imageUrl", p.gallery_urls AS "galleryUrls",
              p.category_id AS "categoryId", p.brand_id AS "brandId",
              c.name AS "categoryName", ${money("p.price_cents")} AS price,
              p.created_at AS "createdAt",
              EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id) AS "hasOrders"
       ${from}
       ORDER BY p.created_at DESC
       LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}`,
      params
    );
    return paginate(rows, count.rows[0].total, filters);
  }

  async getProductForStore(storeId: string, productId: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT p.id, p.slug, p.sku, p.name, p.description, p.stock, p.status,
              p.image_url AS "imageUrl", p.gallery_urls AS "galleryUrls",
              p.category_id AS "categoryId", p.brand_id AS "brandId",
              ${money("p.price_cents")} AS price
       FROM products p WHERE p.id = $1 AND p.store_id = $2`,
      [productId, storeId]
    );
    return rows[0] || null;
  }

  /**
   * Markalar sayfası.
   *
   * Ürünü olmayan marka LİSTELENMEZ: boş bir marka sayfasına götüren bir
   * kart, kullanıcıya verilmiş boş bir sözdür. Sayım yalnızca vitrinde
   * görünen ürünleri kapsar (aktif ürün, aktif mağaza) — taslak ürünler
   * marka sayfasında da görünmemeli.
   */
  async listBrands({ tumu = false }: { tumu?: boolean } = {}): Promise<Row[]> {
    /*
     * Ürün formu BÜTÜN markaları ister: satışta ürünü olmayan bir marka
     * (ör. tek ürünü taslakta) formda seçilemiyordu, çünkü form da bu vitrin
     * listesini kullanıyordu.
     */
    if (tumu) {
      const { rows } = await this.db.query("SELECT id, slug, name, verified FROM brands WHERE status = 'active' ORDER BY name");
      return rows;
    }
    const { rows } = await this.db.query(
      `SELECT b.id, b.slug, b.name, b.description, b.logo_url AS "logoUrl", b.verified,
              COUNT(p.id)::int AS "productCount"
       FROM brands b
       JOIN products p ON p.brand_id = b.id AND p.status = 'active'
       JOIN stores s ON s.id = p.store_id AND s.status = 'active'
       WHERE b.status = 'active'
       GROUP BY b.id
       ORDER BY b.name`
    );
    return rows;
  }

  async listBrandsForAdmin(): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT b.id, b.slug, b.name, b.description, b.logo_url AS "logoUrl", b.verified, b.status, b.version,
              b.updated_at AS "updatedAt", COUNT(p.id)::int AS "productCount"
       FROM brands b
       LEFT JOIN products p ON p.brand_id = b.id
       GROUP BY b.id
       ORDER BY b.name`
    );
    return rows;
  }

  async getBrandBySlug(slug: string): Promise<Row | null> {
    const { rows } = await this.db.query(
      `SELECT b.id, b.slug, b.name, b.description, b.logo_url AS "logoUrl", b.verified,
              COUNT(p.id) FILTER (WHERE p.status = 'active' AND s.status = 'active')::int AS "productCount"
       FROM brands b
       LEFT JOIN products p ON p.brand_id = b.id
       LEFT JOIN stores s ON s.id = p.store_id
       WHERE b.slug = $1 AND b.status = 'active'
       GROUP BY b.id`,
      [slug]
    );
    return rows[0] || null;
  }

  /**
   * Markayı satan mağazalar.
   *
   * "Onaylı satıcı" rozeti BURADAN geliyor ve uydurma değil: mağaza
   * yöneticinin başvurusunu onaylamasıyla 'active' durumuna geçiyor.
   * Sistemin gerçekten bildiği tek güven işareti bu.
   */
  async listBrandStores(brandId: string): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT s.id, s.slug, s.name, s.description,
              (s.status = 'active') AS "approved",
              COUNT(p.id)::int AS "productCount"
       FROM stores s
       JOIN products p ON p.store_id = s.id AND p.brand_id = $1 AND p.status = 'active'
       WHERE s.status = 'active'
       GROUP BY s.id
       ORDER BY COUNT(p.id) DESC, s.name`,
      [brandId]
    );
    return rows;
  }

  async categorySlugsOf(productIds: readonly string[]): Promise<string[]> {
    if (!productIds.length) return [];
    const { rows } = await this.db.query(
      `SELECT DISTINCT c.slug FROM products p JOIN categories c ON c.id = p.category_id
       WHERE p.id = ANY($1::uuid[])`,
      [productIds]
    );
    return rows.map((row) => row.slug);
  }

  /**
   * Öneri listesi.
   *
   * İki sıralama birlikte çalışıyor:
   *  1. Kategori içi sıra (rn): her kategorinin en yeni ürünü 1, ikincisi 2…
   *  2. Tercih sırası: preferSlugs listesinde önce gelen kategori önce.
   * "ORDER BY rn, tercih" kategoriler arasında DÖNÜŞÜMLÜ diziyor: önce her
   * tamamlayıcı kategorinin en yenisi, sonra ikincileri. Yalnızca tercihe
   * göre sıralansaydı ilk kategoride 10 ürün varsa şerit 10 mousepad'le
   * başlardı.
   *
   * Tercih listesinde olmayan kategoriler EN SONA düşüyor ama çıkmıyor:
   * tamamlayıcı ürün azsa şerit yine dolu kalıyor ("sitemde ne kadar ürün
   * varsa o kadar öneri").
   *
   * Stokta olmayan ürün önerilmiyor: "sepete ekle" düğmesi taşıyan bir
   * öneride tükenmiş ürün, tıklanınca hata veren bir söz olurdu.
   */
  async listRecommendations({
    preferSlugs,
    excludeSlugs,
    excludeProductIds,
    limit
  }: {
    preferSlugs: readonly string[];
    excludeSlugs: readonly string[];
    excludeProductIds: readonly string[];
    limit: number;
  }): Promise<Row[]> {
    const { rows } = await this.db.query(
      `SELECT * FROM (
         SELECT ${CARD},
                ROW_NUMBER() OVER (PARTITION BY p.category_id ORDER BY p.published_at DESC NULLS LAST, p.id) AS rn,
                array_position($1::text[], c.slug) AS tercih
         FROM products p
         JOIN stores s ON s.id = p.store_id
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN brands b ON b.id = p.brand_id
         WHERE p.status = 'active' AND s.status = 'active' AND p.stock > 0
           AND NOT (p.id = ANY($3::uuid[]))
           AND (c.slug IS NULL OR NOT (c.slug = ANY($2::text[])))
       ) adaylar
       ORDER BY (tercih IS NULL), rn, tercih, "publishedAt" DESC NULLS LAST
       LIMIT $4`,
      [preferSlugs, excludeSlugs, excludeProductIds, limit]
    );
    // Sıralama yardımcıları istemciye gitmiyor.
    return rows.map(({ rn, tercih, ...urun }) => urun);
  }
}
