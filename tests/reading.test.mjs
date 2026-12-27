import assert from "node:assert/strict";
import { test } from "node:test";

import { filterProducts, readCrop, summarize } from "../src/reading.js";

const BASE = "https://example.org/n/";
const crop = (code) => `${BASE}crop/${code}`;
const BROCCOLI = crop("b");
const FLOWER_VEGETABLES = crop("f");
const VEGETABLES_EXCEPT_BROCCOLI = crop("x");
const ja = (value) => ({ "@value": value });

function reach(registered, basis, covers, level, needsReview = false) {
  return {
    "@id": `${BROCCOLI}#reach-${registered.split("/").pop()}`,
    "@type": "nrl:Reach",
    "nrl:targetCrop": { "@id": BROCCOLI },
    "nrl:registeredAs": { "@id": registered },
    "nrl:basis": { "@id": `nrl:basis-${basis}` },
    "nrl:covers": covers,
    "nrl:level": level,
    "nrl:needsReview": needsReview,
  };
}

const cropDocument = {
  "@graph": [
    { "@id": BROCCOLI, "@type": ["skos:Concept", "nrl:CropItem"], "skos:prefLabel": ja("ブロッコリー") },
    reach(BROCCOLI, "direct", true, 0),
    reach(FLOWER_VEGETABLES, "group", true, 1),
    reach(VEGETABLES_EXCEPT_BROCCOLI, "excluded", false, 3),
  ],
};

function product(number, name, use) {
  return {
    "@id": `${BASE}product/${number}`,
    "@type": "nrl:Product",
    "skos:prefLabel": ja(name),
    "nrl:registrationNumber": ja(String(number)),
    "nrl:use": ja(use),
  };
}

function row(number, id, registered, name, pest, extra = {}) {
  return {
    "@id": `${BASE}product/${number}#a-${id}`,
    "@type": "nrl:Application",
    "nrl:product": { "@id": `${BASE}product/${number}` },
    "nrl:crop": { "@id": registered },
    "nrl:registeredCropName": ja(name),
    "nrl:registeredPestName": ja(pest),
    ...extra,
  };
}

// 作物名ごとのファイル。農薬 1 は作物の名前と作物群の名前の両方、2 は作物群の名前だけ、
// 3 は「ブロッコリーを除く」だけに行がある。
const rowDocuments = [
  {
    "@graph": [
      product(1, "いち乳剤", "殺虫剤"),
      row(1, "own", BROCCOLI, "ブロッコリー", "アオムシ", {
        "nrl:usageTime": ja("収穫7日前まで"),
        "nrl:preHarvestDays": 7,
      }),
    ],
  },
  {
    "@graph": [
      product(1, "いち乳剤", "殺虫剤"),
      product(2, "に水和剤", "殺菌剤"),
      row(1, "group", FLOWER_VEGETABLES, "はなやさい類", "アオムシ", {
        "nrl:usageTime": ja("収穫3日前まで"),
        "nrl:preHarvestDays": 3,
      }),
      row(2, "group", FLOWER_VEGETABLES, "はなやさい類", "べと病", {
        "nrl:usageTime": ja("収穫前日まで"),
        "nrl:preHarvestDays": 1,
      }),
    ],
  },
  {
    "@graph": [
      product(3, "さん粒剤", "除草剤"),
      row(3, "x", VEGETABLES_EXCEPT_BROCCOLI, "野菜類(ブロッコリーを除く)", "一年生雑草"),
    ],
  },
];

test("lists every pesticide with a row that concerns the crop, by registration number", () => {
  const products = readCrop(cropDocument, BROCCOLI, rowDocuments);
  assert.deepEqual(
    products.map((p) => [p.number, p.name, p.use, p.covered, p.foundBy]),
    [
      ["1", "いち乳剤", "殺虫剤", true, "own_name"],
      ["2", "に水和剤", "殺菌剤", true, "group"],
      ["3", "さん粒剤", "除草剤", false, "excluded"],
    ],
  );
});

test("a pesticide registered under both names follows the row of the crop's own name", () => {
  const [first] = readCrop(cropDocument, BROCCOLI, rowDocuments);
  assert.deepEqual(
    first.applying.map((r) => r.registeredCropName),
    ["ブロッコリー"],
  );
  assert.deepEqual(first.usageTimes, ["収穫7日前まで"]);
  assert.deepEqual(first.pests, ["アオムシ"]);
  assert.equal(first.needsCheck, false);
});

test("summary counts what a search by the crop's own name would miss", () => {
  const summary = summarize(readCrop(cropDocument, BROCCOLI, rowDocuments));
  assert.deepEqual(summary, { covered: 2, byOwnName: 1, byGroupNameOnly: 1, needsCheck: 0, notCovered: 1 });
});

test("filters by a word in the pest name and by use, keeping only covered pesticides", () => {
  const products = readCrop(cropDocument, BROCCOLI, rowDocuments);
  assert.deepEqual(
    filterProducts(products, { pest: "べと" }).map((p) => p.number),
    ["2"],
  );
  assert.deepEqual(
    filterProducts(products, { use: "殺虫剤" }).map((p) => p.number),
    ["1"],
  );
  assert.deepEqual(
    filterProducts(products, {}).map((p) => p.number),
    ["1", "2"],
  );
});

test("a pesticide whose only covering row is an undecided name asks for the label", () => {
  const document = {
    "@graph": [
      cropDocument["@graph"][0],
      reach(crop("u"), "uninterpreted", false, 2, true),
    ],
  };
  const rows = [{ "@graph": [product(9, "きゅう剤", "殺虫剤"), row(9, "u", crop("u"), "野菜類(品種を除く)", "アブラムシ類")] }];
  const [only] = readCrop(document, BROCCOLI, rows);
  assert.equal(only.covered, false);
  assert.equal(only.foundBy, "undecided");
  assert.equal(only.needsCheck, true);
});
