"use strict";

/** Mağaza paneli tek ürün sorgusu (veritabanısız). */
import test from "node:test";
import assert from "node:assert/strict";

import { ForbiddenError, NotFoundError, ValidationError } from "../../src/domain/shared/errors";
import { GetStoreProductHandler, GetStoreProductQuery } from "../../src/application/catalog/queries/GetStoreProduct";
import type { CatalogReadModel } from "../../src/application/shared/contracts";

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const P1 = "aaaaaaa1-1111-4111-8111-111111111111";

const ürün = { id: P1, name: "SSD", galleryUrls: ["/a.png"] };

function kur() {
  const çağrılar: Array<[string, string]> = [];
  const okuma = {
    getProductForStore: async (storeId: string, productId: string) => {
      çağrılar.push([storeId, productId]);
      // Gerçek sorgu "p.store_id = $2" ile süzer: yalnız kendi mağazasının ürünü döner.
      return storeId === S1 && productId === P1 ? ürün : null;
    }
  } as unknown as CatalogReadModel;
  return { işleyici: new GetStoreProductHandler({ catalogReadModel: okuma }), çağrılar };
}
const izinli = { policy: { can: () => true } } as never;
const izinsiz = { policy: { can: () => false } } as never;

test("Tek ürün: ürünü galerisiyle döndürür", async () => {
  const { işleyici } = kur();
  const sonuç = await işleyici.handle(new GetStoreProductQuery({ storeId: S1, productId: P1 }), izinli);
  assert.deepEqual(sonuç, ürün);
});

test("Tek ürün: başka mağazanın ürünü ya da olmayan ürün 'bulunamadı' olur", async () => {
  const { işleyici } = kur();
  await assert.rejects(() => işleyici.handle(new GetStoreProductQuery({ storeId: S2, productId: P1 }), izinli), NotFoundError);
  await assert.rejects(
    () => işleyici.handle(new GetStoreProductQuery({ storeId: S1, productId: S2 }), izinli),
    NotFoundError
  );
});

test("Tek ürün: yetkisiz kullanıcı veriye ulaşmadan reddedilir; geçersiz numara doğrulanır", async () => {
  const { işleyici, çağrılar } = kur();
  await assert.rejects(() => işleyici.handle(new GetStoreProductQuery({ storeId: S1, productId: P1 }), izinsiz), ForbiddenError);
  await assert.rejects(() => işleyici.handle(new GetStoreProductQuery({ storeId: "x", productId: P1 }), izinli), ValidationError);
  await assert.rejects(() => işleyici.handle(new GetStoreProductQuery({ storeId: S1, productId: "x" }), izinli), ValidationError);
  assert.equal(çağrılar.length, 0, "yetki ve doğrulama veritabanından önce çalışmalı");
});
