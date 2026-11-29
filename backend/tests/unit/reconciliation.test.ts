"use strict";

/** Mutabakat raporu tarih aralığı kuralları. */
import test from "node:test";
import assert from "node:assert/strict";

import { ValidationError } from "../../src/domain/shared/errors";
import { istanbulToday, reportRange } from "../../src/domain/ordering/Reconciliation";

const NOW = new Date("2026-11-29T22:30:00.000Z"); // İstanbul'da 30 Kasım 01:30

test("Varsayılan aralık İstanbul gününe göre bugün dahil son 30 gün", () => {
  assert.equal(istanbulToday(NOW), "2026-11-30");
  assert.deepEqual(reportRange({}, NOW), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(reportRange({ to: "2026-03-01" }, NOW), { from: "2026-01-31", to: "2026-03-01" });
});

test("Geçersiz tarih, ters aralık ve 366 günü aşan aralık reddedilir", () => {
  assert.throws(() => reportRange({ from: "2026-02-30" }, NOW), ValidationError);
  assert.throws(() => reportRange({ from: "30.11.2026" }, NOW), /YYYY-AA-GG/);
  assert.throws(() => reportRange({ from: "2026-11-30", to: "2026-11-01" }, NOW), /bitişten sonra/);
  assert.throws(() => reportRange({ from: "2025-01-01", to: "2026-01-02" }, NOW), /366/);
  assert.deepEqual(reportRange({ from: "2025-01-01", to: "2026-01-01" }, NOW), { from: "2025-01-01", to: "2026-01-01" });
});
