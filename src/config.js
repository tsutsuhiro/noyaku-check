// 読みに行くデータの場所。手元で確かめるときだけ、?data= で別の場所を指せる。
const PUBLISHED = "https://tsutsuhiro.github.io/noyaku-rules-lod/";
const local = ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname ?? "");
const override = local ? new URLSearchParams(globalThis.location.search).get("data") : null;

export const DATA = override ?? PUBLISHED;
