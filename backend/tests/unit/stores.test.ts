"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { SetStoreStatusCommand, SetStoreStatusHandler } from "../../src/application/stores/commands/SetStoreStatus";
import { ListStoresHandler, ListStoresQuery } from "../../src/application/stores/queries/ListStores";
import { AccessPolicy } from "../../src/domain/identity/AccessPolicy";
import { InMemoryCache } from "../../src/infrastructure/cache/RedisCache";
import type { Row } from "../../src/application/shared/contracts";

const MAGAZA = "33333333-3333-4333-8333-333333333333";
const SAHIP = "22222222-2222-4222-8222-222222222222";
const yonetici = { policy: new AccessPolicy([{ roleCode: "SYSTEM_ADMIN", storeId: null, permissions: [] }]) };

function kur(durum: string) {
  const magaza = { id: MAGAZA, name: "Teknoloji Deposu", ownerUserId: SAHIP, status: durum };
  const olaylar: Row[] = [];
  const roller: Row[] = [];
  const repos = {
    stores: {
      findById: async () => ({ ...magaza }),
      setStatus: async (_id: string, status: string) => {
        magaza.status = status;
      }
    },
    roles: { assign: async (rol: Row) => roller.push(rol) },
    users: { findById: async () => ({ email: "sahip@example.com", fullName: "Ali Veli" }) },
    outbox: { add: async (olay: Row) => olaylar.push(olay) },
    audit: { record: async () => undefined }
  };
  const handler = new SetStoreStatusHandler({
    unitOfWork: { run: (is: (r: unknown) => unknown) => is(repos) } as never,
    cache: new InMemoryCache()
  });
  const yap = (status: string) => handler.handle(new SetStoreStatusCommand({ storeId: MAGAZA, status }), yonetici);
  return { yap, olaylar, roller };
}

for (const onceki of ["active", "pending"]) {
  test(`askıya alınan mağazanın (${onceki}) sahibine bir kez haber verilir, rol dağıtılmaz`, async () => {
    const { yap, olaylar, roller } = kur(onceki);
    await yap("suspended");
    await yap("suspended"); // zaten askıda
    assert.deepEqual(
      olaylar.map((olay) => olay.type),
      ["store.suspended"]
    );
    assert.deepEqual(olaylar[0].payload, {
      name: "Teknoloji Deposu",
      ownerUserId: SAHIP,
      email: "sahip@example.com",
      fullName: "Ali Veli",
      previousStatus: onceki
    });
    assert.equal(roller.length, 0);
  });
}

test("onaylanan mağaza onay olayı üretir ve sahibine rol verilir", async () => {
  const { yap, olaylar, roller } = kur("pending");
  await yap("active");
  assert.equal(olaylar[0].type, "store.approved");
  assert.equal(roller.length, 1);
});

test("mağaza listesi sayfa numarasını sorguya çevirir; bozuk ve aşırı değerler sınırlanır", async () => {
  const gelen: Row[] = [];
  const handler = new ListStoresHandler({
    storeReadModel: { listPublic: async (filtre: Row) => gelen.push(filtre) } as never
  });
  await handler.handle(new ListStoresQuery({}));
  await handler.handle(new ListStoresQuery({ page: "3", pageSize: "20", q: " ev " }));
  await handler.handle(new ListStoresQuery({ page: "-4", pageSize: "2.7" }));
  await handler.handle(new ListStoresQuery({ page: "1e99", pageSize: "9999" }));
  assert.deepEqual(gelen, [
    { search: "", limit: 50, offset: 0, page: 1, pageSize: 50 },
    { search: "ev", limit: 20, offset: 40, page: 3, pageSize: 20 },
    { search: "", limit: 2, offset: 0, page: 1, pageSize: 2 },
    { search: "", limit: 100, offset: 9_999_900, page: 100_000, pageSize: 100 }
  ]);
});
