"use strict";

/**
 * Ürünün okunur varyant açıklaması ("Kapasite: 32 GB · Renk: Siyah"), grubun
 * eksen sırasıyla. Varyantsız üründe NULL. `p` ürün tablosunun takma adı.
 */
export const VARIANT_LABEL = (p = "p"): string => `(
  SELECT string_agg(u.eksen || ': ' || (${p}.variant_options ->> u.eksen), ' · ' ORDER BY u.sira)
  FROM product_variant_groups vg, unnest(vg.axes) WITH ORDINALITY AS u(eksen, sira)
  WHERE vg.id = ${p}.variant_group_id
)`;
