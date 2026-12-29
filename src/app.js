import { DATA } from "./config.js";
import { DAYS_OUTSIDE, STATUS_APPLIES, STATUS_OVERRIDDEN, compareDays, daysBetween } from "./judge.js";
import { loadCrop } from "./load.js";
import { FOUND_BY_LABELS, filterProducts, readCrop, summarize } from "./reading.js";
import { keepWhole } from "./wrap.js";

const element = (id) => document.getElementById(id);
const normalize = (value) => value.normalize("NFKC").trim();
const text = (value) => (value && typeof value === "object" ? value["@value"] : value) ?? "";

// 通信が途中で切れたときは、少し待ってもう一度だけ読む。
async function read(path, again = true) {
  let response;
  try {
    response = await fetch(new URL(path, DATA));
  } catch (error) {
    if (!again) throw error;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return read(path, false);
  }
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

const [info, crops, rowFiles] = await Promise.all([
  read("index/site.json"),
  read("index/crops.json"),
  read("index/row_files.json"),
]);
keepWhole(crops.map(([, name]) => name));
const available = new Set(rowFiles);
const cropByName = new Map(crops.map(([code, name]) => [normalize(name), code]));
element("crops").append(...crops.map(([, name]) => new Option(name)));
const snapshot = /(\d{4}-\d{2}-\d{2})/.exec(info.rdf)?.[1];
if (snapshot) element("snapshot").textContent = `(${snapshot} 時点)`;

// データのサイトのページの場所。URI の # より前に .html を付ける。
const page = (uri) => {
  const [documentUri, fragment] = uri.split("#");
  return `${documentUri}.html${fragment ? "#" + fragment : ""}`;
};

function cell(row, content, link) {
  const td = row.insertCell();
  if (link) {
    const anchor = document.createElement("a");
    anchor.href = link;
    anchor.textContent = content;
    td.append(anchor);
  } else {
    td.textContent = content;
  }
  return td;
}

function header(table, titles) {
  const row = table.createTHead().insertRow();
  for (const title of titles) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = title;
    row.append(th);
  }
}

const some = (values, limit) =>
  values.length <= limit ? values.join("、") : `${values.slice(0, limit).join("、")} ほか ${values.length - limit} 件`;

// 1つの農薬の、行ごとの判定の表。
function detail(product, days) {
  const table = document.createElement("table");
  table.className = "rows";
  header(table, [
    "適用表の作物名",
    "病害虫・雑草",
    "根拠",
    "作物名の広さ",
    "適用表全体で比べた場合",
    "病害虫・雑草ごとに比べた場合",
    "使用時期",
    ...(days === null ? [] : ["入力した日付との比較"]),
    "本剤の使用回数",
    "希釈倍数・使用量",
    "使用方法",
  ]);
  const body = table.createTBody();
  for (const row of product.rows) {
    const tr = body.insertRow();
    const agree = row.strict === row.perPest;
    tr.className = !agree
      ? "unsure"
      : row.strict === STATUS_APPLIES
        ? "applies"
        : row.strict === STATUS_OVERRIDDEN
          ? "overridden"
          : "other";
    cell(tr, normalize(row.registeredCropName), page(row.id));
    cell(tr, row.pestName);
    cell(tr, info.basis[row.basis] ?? row.basis, page(row.reachId));
    cell(tr, String(row.level));
    cell(tr, row.strict);
    cell(tr, row.perPest);
    cell(tr, text(row.application["nrl:usageTime"]));
    if (days !== null) {
      const applies = row.strict === STATUS_APPLIES || row.perPest === STATUS_APPLIES;
      const result = applies ? compareDays(row.application, days) : "";
      const td = cell(tr, result);
      if (result === DAYS_OUTSIDE) td.className = "outside";
    }
    cell(tr, text(row.application["nrl:useCount"]));
    cell(tr, text(row.application["nrl:dilution"]));
    cell(tr, text(row.application["nrl:method"]));
  }
  const wrap = document.createElement("div");
  wrap.className = "scroll";
  wrap.append(table);
  const note = document.createElement("p");
  note.className = "count";
  note.textContent =
    "作物名の広さは、0 がその作物そのもの、数が大きいほど広い作物群です。" +
    "適用表全体で比べるか、同じ病害虫・雑草の行どうしで比べるかは通知の Q&A から決まらないため、両方の結果を表示します。";
  const holder = document.createElement("div");
  holder.append(wrap, note);
  return holder;
}

function listProducts(table, products, columns, days, open) {
  table.replaceChildren();
  if (products.length === 0) return;
  header(table, [...columns.map(([title]) => title), ""]);
  const body = table.createTBody();
  for (const product of products) {
    const tr = body.insertRow();
    if (product.needsCheck) tr.className = "unsure";
    for (const [, render] of columns) render(tr, product);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "plain";
    button.textContent = "行を見る";
    button.setAttribute("aria-expanded", "false");
    tr.insertCell().append(button);
    let shown = null;
    const toggle = () => {
      if (shown) {
        shown.remove();
        shown = null;
      } else {
        shown = body.insertRow(tr.sectionRowIndex + 1);
        shown.className = "detail";
        const td = shown.insertCell();
        td.colSpan = columns.length + 1;
        td.append(detail(product, days));
      }
      button.setAttribute("aria-expanded", String(shown !== null));
      button.textContent = shown ? "閉じる" : "行を見る";
    };
    button.addEventListener("click", toggle);
    if (product.number === open) {
      toggle();
      queueMicrotask(() => tr.scrollIntoView({ block: "start" }));
    }
  }
}

const NAME = ["農薬(登録番号)", (tr, p) => cell(tr, `${p.name}(${p.number})`, page(p.uri))];
const USE = ["用途", (tr, p) => cell(tr, p.use)];
const FOUND = ["見つかる行", (tr, p) => cell(tr, FOUND_BY_LABELS[p.foundBy])];
const COLUMNS = [
  NAME,
  USE,
  FOUND,
  ["従う行の作物名", (tr, p) => cell(tr, some([...new Set(p.applying.map((r) => normalize(r.registeredCropName)))], 2))],
  ["病害虫・雑草", (tr, p) => cell(tr, some(p.pests, 3))],
  ["使用時期", (tr, p) => cell(tr, some(p.usageTimes, 2))],
  ["ラベルで確認", (tr, p) => cell(tr, p.needsCheck ? "必要" : "")],
];

let loaded = null; // { code, name, products, files }

async function show(input) {
  element("result").hidden = true;
  const code = cropByName.get(normalize(input.crop));
  if (!code) {
    element("message").textContent = "候補にある作物の名前を選んでください。";
    return;
  }
  if (loaded?.code !== code) {
    element("message").textContent = "読み込んでいます。";
    const { cropUri, cropDocument, rowDocuments } = await loadCrop(read, info, code, available);
    const name = crops.find(([c]) => c === code)[1];
    loaded = {
      code,
      name,
      uri: cropUri,
      products: readCrop(cropDocument, cropUri, rowDocuments),
      files: rowDocuments.length,
    };
    const uses = [...new Set(loaded.products.filter((p) => p.covered).map((p) => p.use))].sort();
    element("use").replaceChildren(new Option("すべて", ""), ...uses.map((use) => new Option(use)));
    element("use").value = uses.includes(input.use) ? input.use : "";
  }
  const { name, products } = loaded;
  const use = element("use").value;
  const summary = summarize(products);
  const days = daysBetween(input.useDate, input.harvestDate);
  element("heading").textContent = `${name}が対象になる農薬`;
  const share = summary.covered === 0 ? 0 : Math.round((summary.byGroupNameOnly / summary.covered) * 100);
  element("summary").textContent =
    summary.covered === 0
      ? `${name}が対象になる農薬は 0 件です。`
      : `${name}が対象になる農薬は ${summary.covered.toLocaleString()} 件です。` +
        `このうち ${summary.byGroupNameOnly.toLocaleString()} 件(${share}%)は、適用表に作物群の名前だけで書かれています。` +
        "作物の名前で調べるだけでは見落とす農薬です。";
  element("check").textContent =
    summary.needsCheck === 0
      ? ""
      : `${summary.needsCheck.toLocaleString()} 件は、条件の付いた作物名や、一部の作物を除いた作物名の行に従うなどの理由で、` +
        "農薬のラベルでの確認が必要です(色の付いた行)。";
  const filtered = filterProducts(products, { pest: input.pest, use });
  const narrowed = input.pest !== "" || use !== "";
  element("shown").textContent =
    (narrowed ? `絞り込んだ結果は ${filtered.length.toLocaleString()} 件です。` : "") +
    (days === null
      ? ""
      : `入力した日付では、使用は収穫の ${days} 日前です。「行を見る」で、従う行の収穫前日数と比べた結果を表示します。`);
  listProducts(element("list"), filtered, COLUMNS, days, input.product);
  const others = products.filter((p) => !p.covered);
  element("others").hidden = others.length === 0;
  element("othersTitle").textContent = `対象になる行がない農薬(${others.length.toLocaleString()} 件)`;
  listProducts(element("otherList"), others, [NAME, USE, FOUND], days, input.product);
  if (others.some((p) => p.number === input.product)) element("others").open = true;
  element("read").replaceChildren(
    `読んだ文書: `,
    Object.assign(document.createElement("a"), { href: page(loaded.uri), textContent: `${name}の文書` }),
    ` 1 件と、作物名ごとの適用表の行のファイル ${loaded.files} 件。`,
  );
  element("message").textContent = "";
  element("result").hidden = false;
}

function input() {
  return {
    crop: element("crop").value,
    pest: element("pest").value.trim(),
    use: element("use").value,
    useDate: element("useDate").value,
    harvestDate: element("harvestDate").value,
    product: new URLSearchParams(location.search).get("product") ?? "",
  };
}

function run() {
  const values = input();
  const parameters = new URLSearchParams({ crop: values.crop });
  if (values.pest) parameters.set("pest", values.pest);
  if (element("use").value) parameters.set("kind", element("use").value);
  if (values.useDate) parameters.set("use", values.useDate);
  if (values.harvestDate) parameters.set("harvest", values.harvestDate);
  if (values.product) parameters.set("product", values.product);
  history.replaceState(null, "", `?${parameters}`);
  show(values).catch((error) => {
    element("message").textContent = `読み込みに失敗しました(${error.message})。`;
  });
}

element("form").addEventListener("submit", (event) => {
  event.preventDefault();
  run();
});
element("use").addEventListener("change", () => {
  if (loaded) run();
});

const query = new URLSearchParams(location.search);
if (query.get("crop")) {
  element("crop").value = query.get("crop");
  element("pest").value = query.get("pest") ?? "";
  element("useDate").value = query.get("use") ?? "";
  element("harvestDate").value = query.get("harvest") ?? "";
  const kind = query.get("kind") ?? "";
  show({ ...input(), use: kind }).catch((error) => {
    element("message").textContent = `読み込みに失敗しました(${error.message})。`;
  });
}
