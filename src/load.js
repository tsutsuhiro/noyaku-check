// 1つの作物について、公開されている文書を読み込む。
// read(path) は、データの場所からの相対の場所を受け取り、JSON を返す。
// available は、適用表の行のファイルがある作物名の作物コードの集まり。

const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
const AT_A_TIME = 6;

export function registeredNames(cropDocument, cropUri) {
  const names = new Set();
  for (const node of list(cropDocument["@graph"])) {
    if (list(node["@type"]).includes("nrl:Reach") && node["nrl:targetCrop"]?.["@id"] === cropUri) {
      names.add(node["nrl:registeredAs"]["@id"]);
    }
  }
  return [...names].sort();
}

// 一度に読むファイルの数を抑えて、順番を保ったまま全部読む。
async function readAll(read, paths) {
  const results = new Array(paths.length);
  let next = 0;
  async function worker() {
    while (next < paths.length) {
      const index = next;
      next += 1;
      results[index] = await read(paths[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_A_TIME, paths.length) }, worker));
  return results;
}

export async function loadCrop(read, info, code, available) {
  const cropUri = `${info.base}crop/${code}`;
  const cropDocument = await read(`crop/${code}.jsonld`);
  const codes = registeredNames(cropDocument, cropUri).map((uri) => uri.split("/").pop());
  const paths = codes.filter((name) => available.has(name)).map((name) => `${info.byCrop}${name}.jsonld`);
  return { cropUri, cropDocument, rowDocuments: await readAll(read, paths) };
}
