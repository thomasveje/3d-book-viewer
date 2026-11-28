// Minimal PDF reader for the one thing pdf.js does not expose: each page's /TrimBox.
// Handles classic xref tables, xref streams, compressed object streams (FlateDecode with PNG
// predictors) and incremental updates. Anything it can't read throws; the caller falls back.

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));

class Ref {
  constructor(num) { this.num = num; }
}

// Tokenising parser for PDF objects. Names become '/Name' strings, PDF strings become
// { str } so they can't be mistaken for names; streams return { dict, start } (data offset).
class Parser {
  constructor(bytes, pos = 0) { this.b = bytes; this.pos = pos; }

  skip() {
    const b = this.b;
    for (;;) {
      while (this.pos < b.length && WS.has(b[this.pos])) this.pos++;
      if (b[this.pos] !== 37) return; // '%' comment
      while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
    }
  }

  word() {
    const start = this.pos;
    while (this.pos < this.b.length && !WS.has(this.b[this.pos]) && !DELIM.has(this.b[this.pos])) this.pos++;
    return String.fromCharCode(...this.b.subarray(start, this.pos));
  }

  peekWord() {
    const save = this.pos;
    this.skip();
    const w = this.word();
    this.pos = save;
    return w;
  }

  value() {
    this.skip();
    const b = this.b, c = b[this.pos];
    if (c === 60 && b[this.pos + 1] === 60) return this.dict();
    if (c === 60) { // hex string
      const end = b.indexOf(62, this.pos);
      this.pos = end + 1;
      return { str: '' };
    }
    if (c === 91) { // [
      this.pos++;
      const arr = [];
      for (;;) {
        this.skip();
        if (b[this.pos] === 93) { this.pos++; return arr; }
        arr.push(this.value());
      }
    }
    if (c === 40) { // literal string, balanced parentheses, backslash escapes
      let depth = 0;
      do {
        if (b[this.pos] === 92) this.pos++;
        else if (b[this.pos] === 40) depth++;
        else if (b[this.pos] === 41) depth--;
        this.pos++;
      } while (depth > 0 && this.pos < b.length);
      return { str: '' };
    }
    if (c === 47) { this.pos++; return '/' + this.word(); }
    const w = this.word();
    if (w === '') throw new Error(`Unexpected byte ${c} at ${this.pos}`);
    if (w === 'true' || w === 'false') return w === 'true';
    if (w === 'null') return null;
    const n = Number(w);
    if (Number.isNaN(n)) return w; // keyword (obj, endobj, stream, R handled below)
    if (Number.isInteger(n)) { // maybe "num gen R"
      const save = this.pos;
      this.skip();
      const gen = this.word();
      if (/^\d+$/.test(gen) && this.peekWord() === 'R') {
        this.skip();
        this.word();
        return new Ref(n);
      }
      this.pos = save;
    }
    return n;
  }

  dict() {
    this.pos += 2;
    const d = {};
    for (;;) {
      this.skip();
      if (this.b[this.pos] === 62) { this.pos += 2; return d; }
      const key = this.value();
      d[key] = this.value();
    }
  }

  // "num gen obj <value> [stream]"
  indirect() {
    this.value(); this.value();
    if (this.value() !== 'obj') throw new Error('Expected obj');
    const v = this.value();
    if (this.peekWord() !== 'stream') return v;
    this.skip();
    this.word();
    if (this.b[this.pos] === 13) this.pos++;
    if (this.b[this.pos] === 10) this.pos++;
    return { dict: v, start: this.pos };
  }
}

async function decompress(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(data) {
  for (let end = data.length; ; end--) {
    try {
      return await decompress(data.subarray(0, end));
    } catch (e) {
      // Some producers count the EOL before `endstream` in /Length, and the decoder rejects
      // trailing bytes: drop up to two trailing whitespace bytes and retry.
      if (end <= data.length - 2 || !WS.has(data[end - 1])) throw e;
    }
  }
}

// PNG predictors (10–15): every row starts with a filter-type byte.
function unpredict(data, columns) {
  const rowLen = columns + 1, rows = Math.floor(data.length / rowLen);
  const out = new Uint8Array(rows * columns);
  for (let r = 0; r < rows; r++) {
    const type = data[r * rowLen];
    for (let i = 0; i < columns; i++) {
      const x = data[r * rowLen + 1 + i];
      const up = r ? out[(r - 1) * columns + i] : 0;
      // Bytes per pixel is 1 for xref streams, so "left" is the previous byte.
      const left = i ? out[r * columns + i - 1] : 0;
      const upLeft = r && i ? out[(r - 1) * columns + i - 1] : 0;
      let v;
      if (type === 0) v = x;
      else if (type === 1) v = x + left;
      else if (type === 2) v = x + up;
      else if (type === 3) v = x + ((left + up) >> 1);
      else if (type === 4) {
        const p = left + up - upLeft, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        v = x + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
      } else throw new Error(`Bad PNG filter ${type}`);
      out[r * columns + i] = v & 255;
    }
  }
  return out;
}

class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.xref = new Map(); // num -> { offset } | { stream, index }
    this.cache = new Map();
    this.objStms = new Map();
  }

  async streamData(s) {
    let len = await this.resolve(s.dict['/Length']);
    let data = this.b.subarray(s.start, s.start + len);
    const filter = [s.dict['/Filter']].flat().filter(Boolean);
    if (filter.length > 1 || (filter[0] && filter[0] !== '/FlateDecode')) throw new Error(`Unsupported filter ${filter}`);
    if (filter[0]) data = await inflate(data);
    const parms = [s.dict['/DecodeParms']].flat()[0];
    if (parms?.['/Predictor'] >= 10) data = unpredict(data, parms['/Columns'] ?? 1);
    return data;
  }

  // Read the xref section at `offset` and everything it chains to. Newer entries win.
  async readXref(offset, seen = new Set()) {
    if (seen.has(offset)) return null;
    seen.add(offset);
    const p = new Parser(this.b, offset);
    let trailer;
    if (p.peekWord() === 'xref') {
      p.skip(); p.word();
      for (;;) {
        const w = p.peekWord();
        if (w === 'trailer') { p.skip(); p.word(); break; }
        const first = p.value(), count = p.value();
        for (let i = 0; i < count; i++) {
          const off = p.value();
          p.value(); // generation
          const type = p.value();
          if (type === 'n' && !this.xref.has(first + i)) this.xref.set(first + i, { offset: off });
        }
      }
      trailer = p.value();
      if (trailer['/XRefStm'] !== undefined) await this.readXref(trailer['/XRefStm'], seen);
    } else {
      const s = p.indirect();
      trailer = s.dict;
      const data = await this.streamData(s);
      const [w0, w1, w2] = trailer['/W'];
      const index = trailer['/Index'] ?? [0, trailer['/Size']];
      const field = (pos, w, dflt) => {
        if (!w) return dflt;
        let v = 0;
        for (let i = 0; i < w; i++) v = v * 256 + data[pos + i];
        return v;
      };
      let pos = 0;
      for (let k = 0; k < index.length; k += 2) {
        for (let i = 0; i < index[k + 1]; i++, pos += w0 + w1 + w2) {
          const num = index[k] + i, type = field(pos, w0, 1);
          const a = field(pos + w0, w1, 0), c = field(pos + w0 + w1, w2, 0);
          if (this.xref.has(num)) continue;
          if (type === 1) this.xref.set(num, { offset: a });
          else if (type === 2) this.xref.set(num, { stream: a, index: c });
        }
      }
    }
    if (trailer['/Prev'] !== undefined) await this.readXref(trailer['/Prev'], seen);
    return trailer;
  }

  async objStm(num) {
    if (!this.objStms.has(num)) {
      const s = await this.get(num);
      const data = await this.streamData(s);
      const p = new Parser(data);
      const offsets = new Map();
      for (let i = 0; i < s.dict['/N']; i++) {
        const n = p.value(), off = p.value();
        offsets.set(i, { n, off: s.dict['/First'] + off });
      }
      this.objStms.set(num, { data, offsets });
    }
    return this.objStms.get(num);
  }

  async get(num) {
    if (this.cache.has(num)) return this.cache.get(num);
    const e = this.xref.get(num);
    let v = null;
    if (e?.offset !== undefined) v = new Parser(this.b, e.offset).indirect();
    else if (e) {
      const { data, offsets } = await this.objStm(e.stream);
      v = new Parser(data, offsets.get(e.index).off).value();
    }
    this.cache.set(num, v);
    return v;
  }

  async resolve(v) {
    return v instanceof Ref ? this.get(v.num) : v;
  }
}

function lastStartxref(bytes) {
  const tail = String.fromCharCode(...bytes.subarray(Math.max(0, bytes.length - 1024)));
  const m = [...tail.matchAll(/startxref\s+(\d+)/g)].at(-1); // the last one is the newest update
  if (!m) throw new Error('No startxref');
  return Number(m[1]);
}

// Returns one entry per page, in page order: the TrimBox as [x0, y0, x1, y1] in points, or null.
export async function readTrimBoxes(bytes) {
  const r = new Reader(bytes);
  const trailer = await r.readXref(lastStartxref(bytes));
  if (trailer['/Encrypt']) throw new Error('Encrypted PDF');
  const root = await r.resolve(trailer['/Root']);
  const boxes = [];
  const walk = async (node, depth) => {
    if (depth > 64) throw new Error('Page tree too deep');
    node = await r.resolve(node);
    if (node['/Type'] === '/Pages' || node['/Kids']) {
      for (const kid of await r.resolve(node['/Kids'])) await walk(kid, depth + 1);
      return;
    }
    const box = await r.resolve(node['/TrimBox']);
    boxes.push(box ? await Promise.all(box.map((x) => r.resolve(x))) : null);
  };
  await walk(root['/Pages'], 0);
  return boxes;
}
