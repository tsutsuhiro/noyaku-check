import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DAYS_OUTSIDE,
  DAYS_UNKNOWN,
  DAYS_WITHIN,
  STATUS_APPLIES,
  STATUS_EXCLUDED,
  STATUS_OVERRIDDEN,
  STATUS_UNINTERPRETED,
  compareDays,
  conclusion,
  daysBetween,
  judge,
} from "../src/judge.js";

const BASE = "https://example.org/n/";
const TARGET = `${BASE}crop/t`;
const ja = (value) => ({ "@value": value });

function reach(code, basis, covers, level, needsReview = false) {
  return {
    "@id": `${TARGET}#reach-${code}`,
    "@type": "nrl:Reach",
    "nrl:targetCrop": { "@id": TARGET },
    "nrl:registeredAs": { "@id": `${BASE}crop/${code}` },
    "nrl:basis": { "@id": `nrl:basis-${basis}` },
    "nrl:covers": covers,
    "nrl:level": level,
    "nrl:needsReview": needsReview,
  };
}

function row(id, code, pest) {
  return {
    "@id": `${BASE}product/1#a-${id}`,
    "@type": "nrl:Application",
    "nrl:crop": { "@id": `${BASE}crop/${code}` },
    "nrl:registeredCropName": ja(code),
    "nrl:registeredPestName": ja(pest),
  };
}

const crop = {
  "@graph": [
    reach("t", "direct", true, 0),
    reach("g", "group", true, 1),
    reach("x", "excluded", false, 2),
    reach("u", "uninterpreted", false, 2, true),
  ],
};

test("rows of names that have no judgment for the crop are left out", () => {
  const rows = judge({ "@graph": [row("a", "t", "p"), row("b", "elsewhere", "p")] }, crop, TARGET);
  assert.deepEqual(rows.map((r) => r.registeredCropName), ["t"]);
});

test("the narrowest covering row is followed; a wider one is overridden", () => {
  const rows = judge({ "@graph": [row("a", "t", "p"), row("b", "g", "p")] }, crop, TARGET);
  assert.deepEqual(rows.map((r) => r.strict), [STATUS_APPLIES, STATUS_OVERRIDDEN]);
  assert.deepEqual(rows.map((r) => r.perPest), [STATUS_APPLIES, STATUS_OVERRIDDEN]);
});

test("comparing per pest keeps a group row for a pest the crop's own rows do not name", () => {
  const rows = judge({ "@graph": [row("a", "t", "p"), row("b", "g", "q")] }, crop, TARGET);
  assert.deepEqual(rows.map((r) => r.strict), [STATUS_APPLIES, STATUS_OVERRIDDEN]);
  assert.deepEqual(rows.map((r) => r.perPest), [STATUS_APPLIES, STATUS_APPLIES]);
  assert.match(conclusion(rows), /ラベルで確認/);
});

test("excluded and undecided names do not cover the crop", () => {
  const rows = judge({ "@graph": [row("a", "x", "p"), row("b", "u", "p")] }, crop, TARGET);
  assert.deepEqual(rows.map((r) => r.strict), [STATUS_EXCLUDED, STATUS_UNINTERPRETED]);
  assert.match(conclusion(rows), /ラベルで確認/);
  assert.match(conclusion(rows.slice(0, 1)), /見つかりませんでした/);
});

test("a plain covering row gives a plain conclusion", () => {
  const rows = judge({ "@graph": [row("a", "g", "p")] }, crop, TARGET);
  assert.equal(conclusion(rows), "この作物は、この農薬の対象です。");
});

test("days between use and harvest, and their comparison with the row", () => {
  assert.equal(daysBetween("2027-06-03", "2027-06-08"), 5);
  assert.equal(daysBetween("2027-06-08", "2027-06-03"), null);
  assert.equal(daysBetween("", "2027-06-03"), null);
  assert.equal(compareDays({ "nrl:preHarvestDays": 7 }, 5), DAYS_OUTSIDE);
  assert.equal(compareDays({ "nrl:preHarvestDays": 3 }, 5), DAYS_WITHIN);
  assert.equal(compareDays({}, 5), DAYS_UNKNOWN);
});
