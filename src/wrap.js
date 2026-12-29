// ページの文に、文節の切れ目でだけ折り返せる印(<wbr>)を入れる。
// あとから書き足された文にも同じ印を入れる。スタイルシートの word-break: keep-all と組み合わせて使う。
import { phraser } from "./phrases.js";

async function loadModel() {
  try {
    const response = await fetch(new URL("./vendor/budoux/ja.json", import.meta.url));
    return response.ok ? await response.json() : {};
  } catch {
    return {};
  }
}

const split = phraser(await loadModel());
const SKIPPED = "script, style, pre, code, textarea, select, datalist, svg";
const done = new WeakSet();

function wrap(node) {
  if (done.has(node) || node.parentElement?.closest(SKIPPED)) return;
  const pieces = split(node.data).flatMap((part, index) => {
    const piece = document.createTextNode(part);
    done.add(piece);
    return index ? [document.createElement("wbr"), piece] : [piece];
  });
  node.replaceWith(...pieces);
}

function wrapAll(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(wrap);
}

wrapAll(document.body);
new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node.nodeType === Node.TEXT_NODE) wrap(node);
      else if (node.nodeType === Node.ELEMENT_NODE) wrapAll(node);
    }
  }
}).observe(document.body, { childList: true, subtree: true });

// 作物名などの名前を渡す。その名前の途中では折り返さない。
export const keepWhole = split.keepWhole;
