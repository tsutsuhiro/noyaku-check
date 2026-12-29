// 日本語の文を、文節の切れ目でだけ折り返せるように分ける。
// 文節は BudouX(Apache License 2.0)のモデルで分ける。モデルは src/vendor/budoux/ja.json。

const NO_BREAK_SPACE = "\u00a0";
const JOINER = "\u2060";
const JAPANESE = /[ぁ-ゖァ-ヺ一-鿿]/;
const HIRAGANA = /[ぁ-ゖ]/;
const NUMBER_AND_COUNTER = /(?<=[0-9]) (?=[ぁ-ゖァ-ヺ一-鿿])/g;
const PLAIN_NAME = /^[ぁ-ゖァ-ヺー一-鿿々]{2,12}$/;
const NO_BREAK_BEFORE = new Set(")」』】〕)］]、。・,.");
const NO_BREAK_AFTER = new Set("(「『【〔(［[");
const CLOSING = new Set(")」』】〕)］]〜～");

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// モデルの重みから、文字の間ごとに切れ目かどうかを決める。
function boundaries(model, text) {
  const base = -0.5 * Object.values(model).reduce(
    (sum, group) => sum + Object.values(group).reduce((a, b) => a + b, 0),
    0,
  );
  const weight = (group, key) => model[group]?.[key] ?? 0;
  const found = [];
  for (let i = 1; i < text.length; i++) {
    let score = base;
    if (i > 2) score += weight("UW1", text[i - 3]) + weight("TW1", text.slice(i - 3, i));
    if (i > 1) {
      score += weight("UW2", text[i - 2]) + weight("BW1", text.slice(i - 2, i));
      score += weight("TW2", text.slice(i - 2, i + 1));
    }
    score += weight("UW3", text[i - 1]) + weight("UW4", text[i]) + weight("BW2", text.slice(i - 1, i + 1));
    if (i + 1 < text.length) {
      score += weight("UW5", text[i + 1]) + weight("BW3", text.slice(i, i + 2));
      score += weight("TW3", text.slice(i - 1, i + 2));
    }
    if (i + 2 < text.length) score += weight("UW6", text[i + 2]) + weight("TW4", text.slice(i, i + 3));
    if (score > 0) found.push(i);
  }
  return found;
}

// model は BudouX のモデル。返す関数は、文を「折り返してよい切れ目」で分けた配列にする。
export function phraser(model) {
  let whole = null;

  function breakPositions(text) {
    const edges = [0, ...boundaries(model, text), text.length];
    const positions = [];
    for (let k = 1; k < edges.length - 1; k++) {
      const end = edges[k];
      const short = end - edges[k - 1] === 1 || edges[k + 1] - end === 1;
      if (!short && !NO_BREAK_BEFORE.has(text[end]) && !NO_BREAK_AFTER.has(text[end - 1])) positions.push(end);
    }
    if (!whole) return positions;
    const inside = [...text.matchAll(whole)].map((m) => [m.index, m.index + m[0].length]);
    return positions.filter((p) => !inside.some(([start, end]) => start < p && p < end));
  }

  function split(source) {
    const text = source.replace(NUMBER_AND_COUNTER, NO_BREAK_SPACE);
    if (!JAPANESE.test(text)) return [text];
    const breaks = new Set(breakPositions(text));
    const parts = [""];
    for (let index = 0; index < text.length; index++) {
      const char = text[index];
      const after = index + 1;
      const inside = after < text.length && !breaks.has(after);
      const beside = inside && ((index > 0 && JAPANESE.test(text[index - 1])) || JAPANESE.test(text[after]));
      if (char === " " && beside && !breaks.has(index)) parts[parts.length - 1] += NO_BREAK_SPACE;
      else if (CLOSING.has(char) && inside && HIRAGANA.test(text[after])) parts[parts.length - 1] += char + JOINER;
      else parts[parts.length - 1] += char;
      if (breaks.has(after)) parts.push("");
    }
    return parts;
  }

  // 作物名などの名前を渡す。その名前の途中では折り返さない。
  split.keepWhole = (names) => {
    const plain = [...new Set(names)].filter((name) => PLAIN_NAME.test(name));
    plain.sort((a, b) => b.length - a.length);
    whole = plain.length ? new RegExp(plain.map(escape).join("|"), "g") : null;
  };
  return split;
}
