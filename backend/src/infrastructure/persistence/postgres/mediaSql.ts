"use strict";

import type { Db } from "./pool";
import type { Row } from "../../../application/shared/contracts";

/**
 * Medya kullanım yerleri: hangi kayıt bu görseli gösteriyor?
 *
 * Şimdilik mevcut alanlardan türetilir (ürün kapağı/galerisi, marka logosu,
 * mağaza logosu). Yeni bir alan medyaya bağlandığında (kategori görseli,
 * banner, bilgi sayfası) buraya bir kol eklenir; arşivleme ve kullanım
 * ekranı otomatik olarak onu da sayar.
 *
 * Hem yazma (arşivlemeden önce kontrol) hem okuma (kullanım listesi) tarafı
 * aynı SQL'i kullanır; ikisi ayrışırsa "arşivlendi ama kullanımdaydı" olur.
 */
export const MEDIA_URL_PREFIX = "/yuklenen/";

export async function queryMediaUsage(db: Db, storageName: string): Promise<Row[]> {
  const url = `${MEDIA_URL_PREFIX}${storageName}`;
  const { rows } = await db.query(
    `SELECT 'product' AS kind, p.id, p.name, 'Kapak görseli' AS field, p.store_id AS "storeId"
       FROM products p WHERE p.image_url = $1
     UNION ALL
     SELECT 'product', p.id, p.name, 'Galeri', p.store_id
       FROM products p WHERE $1 = ANY(p.gallery_urls)
     UNION ALL
     SELECT 'brand', b.id, b.name, 'Logo', NULL::uuid
       FROM brands b WHERE b.logo_url = $1
     UNION ALL
     SELECT 'store', s.id, s.name, 'Logo', s.id
       FROM stores s WHERE s.logo_url = $1
     ORDER BY kind, name`,
    [url]
  );
  return rows;
}
