import assert from "node:assert/strict";
import { test } from "node:test";

import { loadCrop } from "../src/load.js";

const BASE = "https://example.org/n/";
const info = { base: BASE, byCrop: "data/by-crop/" };
const reach = (target, registered) => ({
  "@id": `${BASE}crop/${target}#reach-${registered}`,
  "@type": "nrl:Reach",
  "nrl:targetCrop": { "@id": `${BASE}crop/${target}` },
  "nrl:registeredAs": { "@id": `${BASE}crop/${registered}` },
});

test("reads the crop document, then only the row files that exist for its names", async () => {
  const asked = [];
  const read = async (path) => {
    asked.push(path);
    if (path === "crop/b.jsonld") return { "@graph": [reach("b", "b"), reach("b", "f"), reach("b", "none"), reach("other", "x")] };
    return { "@graph": [], path };
  };
  const loaded = await loadCrop(read, info, "b", new Set(["b", "f", "x"]));
  assert.equal(loaded.cropUri, BASE + "crop/b");
  assert.deepEqual(asked.sort(), ["crop/b.jsonld", "data/by-crop/b.jsonld", "data/by-crop/f.jsonld"]);
  assert.deepEqual(loaded.rowDocuments.map((d) => d.path), ["data/by-crop/b.jsonld", "data/by-crop/f.jsonld"]);
});

test("reads a few files at a time", async () => {
  let running = 0;
  let most = 0;
  const names = Array.from({ length: 30 }, (_, i) => `n${i}`);
  const read = async (path) => {
    if (path === "crop/b.jsonld") return { "@graph": names.map((name) => reach("b", name)) };
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running -= 1;
    return { "@graph": [] };
  };
  const loaded = await loadCrop(read, info, "b", new Set(names));
  assert.equal(loaded.rowDocuments.length, 30);
  assert.ok(most <= 6, `同時に ${most} 件読んだ`);
});
