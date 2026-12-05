"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import type { Row } from "../../src/application/shared/contracts";
import { ValidationError, ConflictError, ForbiddenError } from "../../src/domain/shared/errors";
import {
  ibanLast4,
  normalizeIban,
  subMerchantShareCents,
  validTckn,
  validateSubMerchant
} from "../../src/domain/stores/SubMerchant";
import { AccessPolicy } from "../../src/domain/identity/AccessPolicy";
import { RoleCodes } from "../../src/domain/identity/Role";
import { RegisterSubMerchantCommand, RegisterSubMerchantHandler } from "../../src/application/stores/commands/RegisterSubMerchant";

const IBAN = "TR330006100519786457841326";
const TCKN = "10000000146";
const STORE = "11111111-1111-4111-8111-111111111111";

const sahis = {
  subMerchantType: "PERSONAL",
  email: "satici@ornek.test",
  gsmNumber: "0555 123 45 67",
  address: "Atatürk Cad. No 1, Ankara",
  iban: "tr33 0006 1005 1978 6457 8413 26",
  contactName: "Ayşe",
  contactSurname: "Yılmaz",
  identityNumber: TCKN
};

test("IBAN: boşluk ve küçük harf temizlenir, kontrol hanesi denetlenir", () => {
  assert.equal(normalizeIban(" tr33 0006 1005 1978 6457 8413 26 "), IBAN);
  assert.throws(() => normalizeIban("TR340006100519786457841326"), ValidationError, "kontrol hanesi tutmuyor");
  assert.throws(() => normalizeIban("DE89370400440532013000"), ValidationError, "yalnızca TR");
  assert.throws(() => normalizeIban("TR33000610051978645784132"), ValidationError, "eksik hane");
  assert.equal(ibanLast4(IBAN), "1326");
});

test("TCKN: 11 hane, ilk hane 0 değil, iki kontrol hanesi", () => {
  assert.equal(validTckn(TCKN), TCKN);
  assert.throws(() => validTckn("10000000147"), ValidationError);
  assert.throws(() => validTckn("01234567890"), ValidationError);
  assert.throws(() => validTckn("1234"), ValidationError);
});

test("alt üye işyeri: türe göre zorunlu alanlar", () => {
  const s = validateSubMerchant(sahis);
  assert.equal(s.iban, IBAN);
  assert.equal(s.gsmNumber, "+905551234567");
  assert.equal(s.taxOffice, null);

  assert.throws(() => validateSubMerchant({ ...sahis, subMerchantType: "BILINMEYEN" }), ValidationError);
  assert.throws(() => validateSubMerchant({ ...sahis, identityNumber: "" }), ValidationError, "şahısta TCKN zorunlu");
  assert.throws(() => validateSubMerchant({ ...sahis, gsmNumber: "0312 123 45 67" }), ValidationError, "cep telefonu");

  const sirket = {
    ...sahis,
    subMerchantType: "LIMITED_OR_JOINT_STOCK_COMPANY",
    taxOffice: "Çankaya",
    legalCompanyTitle: "Örnek Teknoloji A.Ş.",
    taxNumber: "1234567890"
  };
  const ls = validateSubMerchant(sirket);
  assert.deepEqual([ls.contactName, ls.identityNumber, ls.taxNumber], [null, null, "1234567890"]);
  assert.throws(() => validateSubMerchant({ ...sirket, taxNumber: "" }), ValidationError, "limitedde vergi no zorunlu");
  assert.throws(() => validateSubMerchant({ ...sirket, legalCompanyTitle: "" }), ValidationError);

  const sahisSirketi = validateSubMerchant({ ...sirket, subMerchantType: "PRIVATE_COMPANY", taxNumber: "" });
  assert.equal(sahisSirketi.taxNumber, null, "şahıs şirketinde vergi no isteğe bağlı");
  assert.equal(sahisSirketi.identityNumber, TCKN);
});

test("mağaza payı: kalem tutarı − komisyon (yarım kuruş komisyona yuvarlanır)", () => {
  assert.equal(subMerchantShareCents(30000, 1000), 27000);
  assert.equal(subMerchantShareCents(15005, 1000), 13504, "1500.5 → 1501 kuruş komisyon");
  assert.equal(subMerchantShareCents(999, 0), 999);
});

/* ------------------------------------------------------------ komut */

function kur({ mode = "iyzico", kayitli = false } = {}) {
  const magaza: Row = { id: STORE, name: "Deneme Mağaza", subMerchantKey: kayitli ? "anahtar" : null };
  const yazilan: Row[] = [];
  const denetim: Row[] = [];
  const giden: Row[] = [];
  const repos = {
    stores: {
      findById: async () => magaza,
      setSubMerchant: async (_id: string, v: Row) => {
        if (magaza.subMerchantKey) return null;
        magaza.subMerchantKey = v.subMerchantKey;
        yazilan.push(v);
        return { id: STORE };
      }
    },
    audit: { record: async (a: Row) => void denetim.push(a) }
  };
  const handler = new RegisterSubMerchantHandler({
    unitOfWork: { run: (fn: (r: never) => unknown) => fn(repos as never) } as never,
    paymentGateway: {
      createSubMerchant: async (r: Row) => {
        giden.push(r);
        return { subMerchantKey: "iyzico-anahtar" };
      }
    } as never,
    ids: { uuid: () => "22222222-2222-4222-8222-222222222222" } as never,
    paymentsMode: mode
  });
  const sahip = {
    actorId: "u1",
    policy: new AccessPolicy([{ roleCode: RoleCodes.STORE_OWNER, storeId: STORE, permissions: ["store:read", "store:write"] }])
  };
  return { handler, yazilan, denetim, giden, sahip };
}

test("ödeme hesabı: bilgiler sağlayıcıya gider; Donanex yalnızca anahtar, tür ve IBAN son 4 haneyi yazar", async () => {
  const { handler, yazilan, denetim, giden, sahip } = kur();
  const sonuc = await handler.handle(new RegisterSubMerchantCommand({ storeId: STORE, data: sahis }), sahip);
  assert.deepEqual(sonuc, { registered: true, type: "PERSONAL", ibanLast4: "1326" });
  assert.equal(giden[0].iban, IBAN);
  assert.equal(giden[0].externalId, STORE);
  assert.deepEqual(yazilan, [{ subMerchantKey: "iyzico-anahtar", type: "PERSONAL", ibanLast4: "1326" }]);
  assert.ok(!JSON.stringify(denetim).includes(TCKN) && !JSON.stringify(denetim).includes(IBAN), "denetim kaydında kişisel veri yok");
});

test("ödeme hesabı: benzetim modunda, kayıtlıyken ve yetkisizken reddedilir", async () => {
  const benzetim = kur({ mode: "simulated" });
  await assert.rejects(benzetim.handler.handle(new RegisterSubMerchantCommand({ storeId: STORE, data: sahis }), benzetim.sahip), ConflictError);

  const kayitli = kur({ kayitli: true });
  await assert.rejects(kayitli.handler.handle(new RegisterSubMerchantCommand({ storeId: STORE, data: sahis }), kayitli.sahip), ConflictError);
  assert.equal(kayitli.giden.length, 0, "sağlayıcıya ikinci kayıt gitmez");

  const yabanci = kur();
  await assert.rejects(
    yabanci.handler.handle(new RegisterSubMerchantCommand({ storeId: STORE, data: sahis }), { actorId: "u2", policy: new AccessPolicy([]) }),
    ForbiddenError
  );
});
