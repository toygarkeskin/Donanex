"use strict";

/** Analitik dönemi: yalnızca 7, 30 ya da 90 gün. */
import test from "node:test";
import assert from "node:assert/strict";

import { ValidationError } from "../../src/domain/shared/errors";
import { analyticsDays } from "../../src/application/ordering/queries/AnalyticsQueries";

test("Analitik dönemi varsayılan 30; yalnızca 7, 30, 90", () => {
  assert.equal(analyticsDays(undefined), 30);
  assert.equal(analyticsDays(""), 30);
  assert.equal(analyticsDays("7"), 7);
  assert.equal(analyticsDays(90), 90);
  assert.throws(() => analyticsDays("15"), ValidationError);
  assert.throws(() => analyticsDays("abc"), ValidationError);
});
