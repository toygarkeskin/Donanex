"use strict";

/** Varyant grubu ve seçenek kuralları. */
import test from "node:test";
import assert from "node:assert/strict";

import { ValidationError } from "../../src/domain/shared/errors";
import { validateVariantGroup, validateVariantOptions, variantLabel } from "../../src/domain/catalog/Variant";

test("Grup: 1–3 seçenek türü, boşluklar sadeleşir, tekrar yok", () => {
  assert.deepEqual(validateVariantGroup({ name: "Fury Beast", axes: [" Kapasite ", "Renk"] }).axes, ["Kapasite", "Renk"]);
  assert.deepEqual(validateVariantGroup({ name: "X", axes: "Kapasite, Hız" }).axes, ["Kapasite", "Hız"]);
  assert.throws(() => validateVariantGroup({ name: "X", axes: [] }), /1 ile 3/);
  assert.throws(() => validateVariantGroup({ name: "X", axes: ["A", "B", "C", "D"] }), /1 ile 3/);
  assert.throws(() => validateVariantGroup({ name: "X", axes: ["Renk", "renk"] }), /iki kez/);
  assert.throws(() => validateVariantGroup({ axes: ["Renk"] }), ValidationError);
});

test("Seçenek: her eksen tam bir değer; anahtar büyük/küçük harf ve boşluk duyarsız", () => {
  const a = validateVariantOptions(["Kapasite", "Renk"], { Kapasite: "32  GB", Renk: "Siyah" });
  assert.deepEqual(a.options, { Kapasite: "32 GB", Renk: "Siyah" });
  assert.equal(a.label, "Kapasite: 32 GB · Renk: Siyah");
  const b = validateVariantOptions(["Kapasite", "Renk"], { Renk: "SİYAH", Kapasite: "32 gb" });
  assert.equal(a.key, b.key, "aynı seçenek aynı anahtar");
  assert.throws(() => validateVariantOptions(["Kapasite"], {}), /"Kapasite" seçeneğini/);
  assert.throws(() => validateVariantOptions(["Kapasite"], { Kapasite: "16 GB", Renk: "Mavi" }), /olmayan seçenek: Renk/);
  assert.throws(() => validateVariantOptions(["Kapasite"], { Kapasite: "x".repeat(51) }), /en fazla 50/);
  assert.throws(() => validateVariantOptions(["Kapasite"], "16 GB"), ValidationError);
  assert.equal(variantLabel(["Hız"], { Hız: "3200 MHz" }), "Hız: 3200 MHz");
});
