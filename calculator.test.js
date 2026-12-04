const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const C = require("./calculator");
const rates = vm.runInNewContext(
  fs.readFileSync("rates.js", "utf8") + ";rates",
);
const input = {
  product: "CIA",
  birth: "1996-12-04",
  start: "2026-12-04",
  term: 20,
  amount: 100,
  held: 0,
  first: 1,
  renew: 1,
  health: false,
};
const q = (overrides) => C.quote({ ...input, ...overrides }, rates);
test("document premium examples and all rate eligibility boundaries", () => {
  assert.equal(C.premium(q(), 1), 29700);
  assert.equal(C.premium(q({ product: "CIB" }), 1), 29007);
  for (const product of ["CIA", "CIB"])
    for (const term of [10, 20, 30]) {
      const max = C.products[product].ages[term];
      assert.ok(!q({ product, term, birth: `${2026 - max}-12-04` }).error);
      assert.ok(q({ product, term, birth: `${2025 - max}-12-04` }).error);
    }
});
test("strict dates, half-year, month ends and leap birthdays", () => {
  assert.equal(C.date("2025-02-29"), null);
  assert.equal(C.insuranceAge("1996-06-04", "2026-12-04"), 30);
  assert.equal(C.insuranceAge("1996-06-04", "2026-12-05"), 31);
  assert.equal(C.insuranceAge("2000-08-31", "2027-02-28"), 26);
  assert.equal(C.insuranceAge("2000-08-31", "2027-03-01"), 27);
  assert.equal(C.fullYears("2000-02-29", "2027-02-28"), 27);
  assert.ok(q({ birth: "2027-01-01" }).error);
  assert.ok(q({ start: "2026-10-22" }).error);
});
test("shared cumulative limits and valid amounts", () => {
  assert.ok(q({ held: 450, amount: 100 }).error);
  assert.ok(!q({ held: 450, amount: 50 }).error);
  for (const amount of [49, 501, 50.5, NaN]) assert.ok(q({ amount }).error);
  assert.ok(q({ held: NaN }).error);
});
test("health discount begins in the following eligible policy year", () => {
  const teen = q({ birth: "2009-12-04", health: true });
  assert.equal(C.premium(teen, 2), Math.round(teen.base * 0.99));
  assert.equal(C.premium(teen, 3), Math.round(teen.base * 0.98));
  const adult = q({ health: true });
  assert.equal(C.premium(adult, 1), 29700);
  assert.equal(C.premium(adult, 2), 29400);
  assert.equal(C.premium(adult, 21), 0);
});
test("waiting periods reject before day 90, accept at end of 90 days", () => {
  assert.ok(C.scenario(q(), { early: "2027-03-03" }).error);
  assert.ok(!C.scenario(q(), { early: "2027-03-04" }).error);
  assert.ok(C.scenario(q(), { surgery: "2026-12-20" }).error);
  assert.ok(!C.scenario(q(), { surgery: "2026-12-20", accident: true }).error);
  assert.equal(C.benefits(q(), C.scenario(q()), "2026-12-05").early, 0);
});
test("claims reduce benefits, extra benefit and later premiums", () => {
  const quote = q();
  const sc = C.scenario(quote, {
    early: "2028-01-01",
    severe: "2029-01-01",
    specific: true,
    surgery: "2028-02-01",
  });
  assert.ok(!sc.error);
  assert.equal(sc.events.find((e) => e.kind === "severe").amount, 900000);
  assert.equal(sc.events.find((e) => e.kind === "extra").amount, 200000);
  const before = C.benefits(quote, sc, "2028-06-01");
  assert.equal(before.early, 0);
  assert.equal(before.severe, 900000);
  assert.equal(before.surgery, 0);
  const after = C.benefits(quote, sc, "2030-01-01");
  assert.equal(after.severe, 0);
  assert.equal(after.extra, 0);
  assert.equal(after.premium, 0);
  assert.equal(after.death, 0);
  assert.equal(after.total, 29700 * 3);
  assert.ok(
    C.scenario(quote, { early: "2029-01-01", severe: "2029-01-01" }).error,
  );
  assert.ok(C.scenario(quote, { specific: true }).error);
});
test("first-year benefits and extra growth cap", () => {
  const quote = q(),
    sc = C.scenario(quote);
  assert.equal(C.benefits(quote, sc, "2027-05-01").early, 31800);
  assert.equal(C.benefits(quote, sc, "2027-05-01").severe, 31800);
  assert.equal(C.benefits(quote, sc, "2027-05-01").extra, 0);
  assert.equal(C.benefits(quote, sc, "2032-05-01").extra, 500000);
  assert.equal(C.benefits(quote, sc, "2040-05-01").extra, 500000);
});
test("minor death uses actual birthday and policy age, independent of cash discount", () => {
  const quote = q({ birth: "2012-06-04" }),
    sc = C.scenario(quote, { policyPremium: 12345 });
  const before = C.benefits(quote, sc, "2027-06-03"),
    after = C.benefits(quote, sc, "2027-06-04");
  assert.match(before.deathLabel, /未滿/);
  assert.equal(before.death, 12345);
  assert.match(after.deathLabel, /滿 15/);
  assert.equal(after.death, 12345);
  const adult = C.benefits(quote, sc, "2028-12-04");
  assert.equal(adult.age, 16);
  assert.equal(adult.death, Math.round(quote.base * 3 * 1.06));
  assert.ok(C.benefits(quote, sc, quote.maturity).error);
});
test("waiver respects due date and continues standard premium benefit basis", () => {
  const quote = q(),
    sc = C.scenario(quote, { waiver: "2027-12-04" });
  assert.equal(C.premium(quote, 2, sc.waiver), 29700);
  assert.equal(C.premium(quote, 3, sc.waiver), 0);
  assert.equal(C.benefits(quote, sc, "2029-01-01").death, 95400);
});
const family = {
  budget: 2000,
  expense: 20000,
  months: 12,
  reserve: 600000,
  existing: 0,
  share: 100,
  children: 0,
  childCost: 10000,
  childYears: 10,
  parents: 0,
  parentCost: 10000,
  parentYears: 10,
};
test("family responsibility, budget, no gap and insufficient capacity", () => {
  assert.equal(C.plan(family, q()).gap, 840000);
  assert.equal(C.plan({ ...family, children: 1 }, q()).gap, 2040000);
  assert.equal(C.plan({ ...family, children: 1, share: 50 }, q()).gap, 1320000);
  assert.equal(C.plan({ ...family, existing: 1000000 }, q()).pick, 0);
  assert.equal(C.plan({ ...family, budget: 0 }, q()).pick, 0);
  assert.equal(C.plan(family, { ...q(), held: 480 }).pick, 0);
  assert.equal(C.plan(family, q()).pick, 80);
  assert.ok(C.plan({ ...family, children: NaN }, q()).error);
});
test("maturity uses standard premiums and deducts claims with zero floor", () => {
  const quote = q({ health: true });
  assert.equal(C.maturityBenefit(quote, C.scenario(quote)).amount, 636000);
  assert.equal(
    C.maturityBenefit(quote, C.scenario(quote, { early: "2028-01-01" })).amount,
    536000,
  );
  assert.equal(
    C.maturityBenefit(quote, C.scenario(quote, { severe: "2028-01-01" }))
      .amount,
    0,
  );
  assert.equal(C.maturityBenefit(quote, C.scenario(quote)).date, "2091-12-04");
});
