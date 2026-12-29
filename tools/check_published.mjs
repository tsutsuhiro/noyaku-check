// アプリケーションの読み方が、公開されている表(crop_pesticides.csv)と同じ結果になるかを調べる。
//
//   node tools/check_published.mjs <データの場所(URL かフォルダ)> [作物の数。省くと全部]
//
// 表は、データを作る側の実装が書き出したもの。アプリケーションは JSON-LD だけを読んで同じ区分を出す。
// 作物と農薬の組ごとに、対象になる行があるか、見つかり方、関係する行の数、
// 2つの比べ方それぞれで従う行の数を比べる。

import { readFile } from "node:fs/promises";
import path from "node:path";

import { loadCrop } from "../src/load.js";
import { STATUS_APPLIES } from "../src/judge.js";
import { readCrop } from "../src/reading.js";

const [place, limit] = process.argv.slice(2);
if (!place) {
  console.error("使い方: node tools/check_published.mjs <データの場所> [作物の数]");
  process.exit(2);
}
const remote = /^https?:/.test(place);

// 通信が途中で切れたときに備えて、3回まで読み直す。
async function request(url, tries = 3) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.status < 500 || attempt === tries) return response;
    } catch (error) {
      if (attempt === tries) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
}

async function readText(relative, optional = false) {
  if (remote) {
    const response = await request(new URL(relative, place));
    if (response.status === 404 && optional) return null;
    if (!response.ok) throw new Error(`${relative}: ${response.status}`);
    return response.text();
  }
  try {
    return await readFile(path.join(place, relative), "utf8");
  } catch (error) {
    if (optional && error.code === "ENOENT") return null;
    throw error;
  }
}

async function read(relative, optional = false) {
  const text = await readText(relative, optional);
  return text === null ? null : JSON.parse(text);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  const [head, ...body] = rows;
  return body.map((values) => Object.fromEntries(head.map((name, index) => [name, values[index]])));
}

const info = await read("index/site.json");
const crops = await read("index/crops.json");
const available = new Set(await read("index/row_files.json"));
const table = parseCsv(await readText(info.rdf.replace("/rdf/", "/csv/") + "crop_pesticides.csv"));
const expected = new Map();
for (const row of table) {
  if (!expected.has(row.crop_code)) expected.set(row.crop_code, new Map());
  expected
    .get(row.crop_code)
    .set(
      row.registration_number,
      [row.covered, row.found_by, row.rows, row.rows_followed, row.rows_followed_per_pest].join(" "),
    );
}

const chosen = limit ? crops.slice(0, Number(limit)) : crops;
let pairs = 0;
const different = [];
for (const [code, name] of chosen) {
  const { cropUri, cropDocument, rowDocuments } = await loadCrop(read, info, code, available);
  const products = readCrop(cropDocument, cropUri, rowDocuments);
  const wanted = expected.get(code) ?? new Map();
  const followed = (rows, reading) => rows.filter((row) => row[reading] === STATUS_APPLIES).length;
  const got = new Map(
    products.map((p) => [
      p.number,
      [p.covered, p.foundBy, p.rows.length, followed(p.rows, "strict"), followed(p.rows, "perPest")].join(" "),
    ]),
  );
  for (const number of new Set([...wanted.keys(), ...got.keys()])) {
    pairs += 1;
    if (wanted.get(number) !== got.get(number)) {
      different.push(`${name} ${number}: 表 ${wanted.get(number)} / アプリケーション ${got.get(number)}`);
    }
  }
}
console.log(`作物 ${chosen.length} 件、作物と農薬の組 ${pairs} 組を比べました。違い ${different.length} 件。`);
for (const line of different.slice(0, 20)) console.log(line);
process.exit(different.length === 0 ? 0 : 1);
