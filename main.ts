import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const name = readdirSync(inDir)[0];
const s = readFileSync(join(inDir, name), "utf8");
const len = s.length;
let pos = 0;

// Hand scanner instead of JSON.parse: numbers and arrays are already
// written the way JSON.stringify would write them (the rules say so),
// so leaf cells are slices of the input. Only strings with escapes
// need decoding, and JSON.parse on that one token does it.
const cols = new Map();
const rows = [];
let row = null;

function skipWs() {
  while (pos < len) {
    const c = s.charCodeAt(pos);
    if (c === 32 || c === 10 || c === 13 || c === 9) pos++;
    else break;
  }
}

function parseString() {
  const start = pos;
  let i = pos + 1;
  for (;;) {
    i = s.indexOf('"', i);
    let bs = 0;
    let j = i - 1;
    while (s.charCodeAt(j) === 92) {
      bs++;
      j--;
    }
    if ((bs & 1) === 0) break;
    i++;
  }
  pos = i + 1;
  const raw = s.slice(start + 1, i);
  return raw.includes("\\") ? JSON.parse(s.slice(start, i + 1)) : raw;
}

function captureArray() {
  const start = pos;
  let i = pos;
  let depth = 0;
  let hasWs = false;
  while (i < len) {
    const c = s.charCodeAt(i);
    if (c === 34) {
      i++;
      for (;;) {
        i = s.indexOf('"', i);
        let bs = 0;
        let j = i - 1;
        while (s.charCodeAt(j) === 92) {
          bs++;
          j--;
        }
        if ((bs & 1) === 0) break;
        i++;
      }
      i++;
      continue;
    }
    if (c === 91 || c === 123) depth++;
    else if (c === 93 || c === 125) {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    } else if (c === 32 || c === 10 || c === 13 || c === 9) hasWs = true;
    i++;
  }
  pos = i;
  if (!hasWs) return s.slice(start, i);
  // drop whitespace outside strings; what's left is the stringify text
  const parts = [];
  let seg = start;
  let k = start;
  while (k < i) {
    const c = s.charCodeAt(k);
    if (c === 34) {
      k++;
      for (;;) {
        k = s.indexOf('"', k);
        let bs = 0;
        let j = k - 1;
        while (s.charCodeAt(j) === 92) {
          bs++;
          j--;
        }
        if ((bs & 1) === 0) break;
        k++;
      }
      k++;
      continue;
    }
    if (c === 32 || c === 10 || c === 13 || c === 9) {
      if (seg < k) parts.push(s.slice(seg, k));
      k++;
      seg = k;
      continue;
    }
    k++;
  }
  if (seg < i) parts.push(s.slice(seg, i));
  return parts.join("");
}

function addCell(key, cell) {
  let idx = cols.get(key);
  if (idx === undefined) {
    idx = cols.size;
    cols.set(key, idx);
  }
  row.push(idx, cell);
}

function parseValue(key) {
  const c = s.charCodeAt(pos);
  if (c === 123) {
    parseObject(key);
  } else if (c === 91) {
    addCell(key, captureArray());
  } else if (c === 34) {
    addCell(key, parseString());
  } else {
    const start = pos;
    while (pos < len) {
      const d = s.charCodeAt(pos);
      if (d === 44 || d === 125 || d === 93 || d === 32 || d === 10 || d === 13 || d === 9) break;
      pos++;
    }
    const tok = s.slice(start, pos);
    addCell(key, tok === "null" ? "" : tok);
  }
}

function parseObject(prefix) {
  pos++; // {
  skipWs();
  if (s.charCodeAt(pos) === 125) {
    pos++;
    return;
  }
  for (;;) {
    const k = parseString();
    skipWs();
    pos++; // :
    skipWs();
    parseValue(prefix ? prefix + "." + k : k);
    skipWs();
    if (s.charCodeAt(pos) === 44) {
      pos++;
      skipWs();
      continue;
    }
    pos++; // }
    return;
  }
}

skipWs();
pos++; // [
skipWs();
if (s.charCodeAt(pos) === 93) {
  pos++;
} else {
  for (;;) {
    row = [];
    rows.push(row);
    parseObject("");
    skipWs();
    if (s.charCodeAt(pos) === 44) {
      pos++;
      skipWs();
      continue;
    }
    break;
  }
}

const names = [...cols.keys()].sort();
const posOf = new Int32Array(names.length);
for (let i = 0; i < names.length; i++) posOf[cols.get(names[i])] = i;

function esc(v) {
  return v.includes(",") || v.includes('"') || v.includes("\n") || v.includes("\r")
    ? '"' + v.replaceAll('"', '""') + '"'
    : v;
}

const parts = [names.map(esc).join(",")];
const C = names.length;
for (const r of rows) {
  const leaves = r.length / 2;
  if (C > leaves * 4 && C > 16) {
    // wide and sparse (the practice test is ~900 columns, ~11 leaves a
    // row): sorting the few cells and repeating commas beats joining a
    // mostly-empty array of C slots, measured about 40% faster there
    const items = [];
    for (let i = 0; i < r.length; i += 2) items.push([posOf[r[i]], esc(r[i + 1])]);
    items.sort((a, b) => a[0] - b[0]);
    let out = "";
    let prev = -1;
    for (const [p, v] of items) {
      out += ",".repeat(prev < 0 ? p : p - prev) + v;
      prev = p;
    }
    out += ",".repeat(prev < 0 ? Math.max(C - 1, 0) : C - 1 - prev);
    parts.push(out);
  } else {
    const cells = new Array(C);
    for (let i = 0; i < r.length; i += 2) cells[posOf[r[i]]] = esc(r[i + 1]);
    parts.push(cells.join(","));
  }
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, name.replace(/\.in$/, ".out")), parts.join("\n") + "\n");
