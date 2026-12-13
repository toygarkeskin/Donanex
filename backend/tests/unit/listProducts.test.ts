"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { ListProductsHandler, ListProductsQuery } from "../../src/application/catalog/queries/ListProducts";
import { InMemoryCache } from "../../src/infrastructure/cache/RedisCache";

test("aynı anda gelen istekler veritabanına tek sorgu gönderir", async () => {
  let sorgu = 0;
  const readModel = {
    async listProducts() {
      sorgu++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { items: [], total: 0 };
    }
  };
  const handler = new ListProductsHandler({ catalogReadModel: readModel as never, cache: new InMemoryCache() });
  await Promise.all(Array.from({ length: 50 }, () => handler.handle(new ListProductsQuery({}))));
  assert.equal(sorgu, 1);
});

test("başarısız sorgu sonraki istekte yeniden denenir", async () => {
  let sorgu = 0;
  const readModel = {
    async listProducts() {
      if (++sorgu === 1) throw new Error("kopuk");
      return { items: [], total: 0 };
    }
  };
  const handler = new ListProductsHandler({ catalogReadModel: readModel as never, cache: new InMemoryCache() });
  await assert.rejects(handler.handle(new ListProductsQuery({})), /kopuk/);
  await handler.handle(new ListProductsQuery({}));
  assert.equal(sorgu, 2);
});
