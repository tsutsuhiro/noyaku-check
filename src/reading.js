// 公開されている JSON-LD から、1つの作物に関係する農薬を一覧にする。
//
// 読むのは、作物の文書(その作物についての判定)と、作物名ごとのファイル(その作物名の
// 適用表の行と、行が属する農薬)だけ。行ごとの判定は judge.js に任せる。

import { STATUS_APPLIES, conclusion, judge } from "./judge.js";

export const FOUND_BY_LABELS = {
  own_name: "作物の名前の行がある",
  group: "作物群の名前の行だけ",
  group_with_exclusion: "一部の作物を除いた作物群の行だけ",
  group_with_condition: "条件の付いた作物群の行だけ",
  old_group: "廃止された作物群などの行だけ",
  undecided: "判断できない作物名の行だけ",
  excluded: "この作物を除いた作物群の行だけ",
  other_name: "品種名・別名の行だけ",
};

const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
const text = (value) => (value && typeof value === "object" ? value["@value"] : value) ?? "";
const isA = (node, type) => list(node["@type"]).includes(type);

// 行の判定から、その農薬がどの作物名の行で見つかるかを決める。
function foundBy(rows) {
  const covering = rows.filter((row) => row.covers);
  const bases = new Set(covering.map((row) => row.basis));
  if (covering.some((row) => row.level === 0)) return "own_name";
  if (bases.has("basis-group")) return "group";
  if (bases.has("basis-group-with-exclusion")) return "group_with_exclusion";
  if (bases.has("basis-group-with-condition")) return "group_with_condition";
  if (covering.length > 0) return "old_group";
  const all = new Set(rows.map((row) => row.basis));
  if (all.has("basis-uninterpreted")) return "undecided";
  return all.has("basis-excluded") ? "excluded" : "other_name";
}

const unique = (values) => [...new Set(values.filter((value) => value !== ""))];

// 作物の文書と、作物名ごとのファイルから、その作物に関係する農薬を登録番号の順に返す。
export function readCrop(cropDocument, cropUri, rowDocuments) {
  const products = new Map();
  const applications = new Map();
  for (const document of rowDocuments) {
    for (const node of list(document["@graph"])) {
      if (isA(node, "nrl:Product")) products.set(node["@id"], node);
      if (isA(node, "nrl:Application")) applications.set(node["@id"], node);
    }
  }
  const byProduct = new Map();
  for (const application of applications.values()) {
    const product = application["nrl:product"]["@id"];
    if (!byProduct.has(product)) byProduct.set(product, []);
    byProduct.get(product).push(application);
  }
  const found = [];
  for (const [uri, rowsOfProduct] of byProduct) {
    const rows = judge({ "@graph": rowsOfProduct }, cropDocument, cropUri);
    if (rows.length === 0) continue;
    rows.sort((a, b) => a.level - b.level || a.pestName.localeCompare(b.pestName, "ja"));
    const applying = rows.filter((row) => row.strict === STATUS_APPLIES || row.perPest === STATUS_APPLIES);
    const node = products.get(uri) ?? {};
    const kind = foundBy(rows);
    found.push({
      uri,
      number: text(node["nrl:registrationNumber"]) || uri.split("/").pop(),
      name: text(node["skos:prefLabel"]),
      use: text(node["nrl:use"]),
      type: text(node["nrl:productType"]),
      rows,
      applying,
      covered: rows.some((row) => row.covers),
      foundBy: kind,
      needsCheck: conclusion(rows).includes("ラベルで確認"),
      pests: unique(applying.map((row) => row.pestName)),
      usageTimes: unique(applying.map((row) => text(row.application["nrl:usageTime"]))),
    });
  }
  return found.sort((a, b) => Number(a.number) - Number(b.number));
}

// 一覧の上に出す数。作物の名前で調べるだけでは見つからない農薬の数を含む。
export function summarize(products) {
  const covered = products.filter((product) => product.covered);
  const byOwnName = covered.filter((product) => product.foundBy === "own_name").length;
  return {
    covered: covered.length,
    byOwnName,
    byGroupNameOnly: covered.length - byOwnName,
    needsCheck: covered.filter((product) => product.needsCheck).length,
    notCovered: products.length - covered.length,
  };
}

const normalize = (value) => value.normalize("NFKC").trim().toLowerCase();

// 対象になる農薬を、病害虫・雑草の名前に含まれる語と、用途で絞る。
export function filterProducts(products, { pest = "", use = "" }) {
  const word = normalize(pest);
  return products.filter(
    (product) =>
      product.covered &&
      (use === "" || product.use === use) &&
      (word === "" || product.pests.some((name) => normalize(name).includes(word))),
  );
}
