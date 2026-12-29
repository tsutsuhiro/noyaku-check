import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { phraser } from "../src/phrases.js";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const model = json("../src/vendor/budoux/ja.json");
// データのサイト(農薬適用作物LOD)が同じ文を分けた結果。
const cases = json("./phrases.cases.json");

test("splits sentences at the same places as the data site", () => {
  const split = phraser(model);
  for (const [sentence, parts] of cases.plain) assert.deepEqual(split(sentence), parts, sentence);
});

test("keeps a registered name whole", () => {
  const split = phraser(model);
  assert.notDeepEqual(split(cases.kept[0][0]), cases.kept[0][1]);
  split.keepWhole(cases.names);
  for (const [sentence, parts] of cases.kept) assert.deepEqual(split(sentence), parts, sentence);
});

test("gives the same characters back", () => {
  const split = phraser(model);
  const sentence = "作物を選ぶと、対象になっている農薬を一覧にします。";
  assert.equal(split(sentence).join(""), sentence);
});

test("a space before a particle at the start of a piece does not break", () => {
  const split = phraser(model);
  assert.deepEqual(split(" です。"), ["\u00a0です。"]);
});
