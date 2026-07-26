#!/usr/bin/env node
// Verify decos.js renders each object identically to the vault's objlib.py.
// Needs the vault; skips cleanly when it is not present.
//   node tools/check-decos.js [--guide <スライドデザインガイドのパス>]
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const gi = process.argv.indexOf('--guide');
const GUIDE = gi > 0 ? process.argv[gi + 1] : path.join(os.homedir(), 'claude/context/gj-context-vault/スライドデザインガイド');
const GEN = path.join(GUIDE, 'カタログ生成');
if (!fs.existsSync(path.join(GEN, 'objlib.py'))) {
  console.log('SKIP: objlib.py not found under ' + GEN);
  process.exit(0);
}

const D = require('../decos.js');
const CASES = [[24, '#2f9fde', '#f5b800'], [33, '#e63946', '#1ba87c'], [46, '#0A0E27', '#FFFFFF']];

const py = `
import sys, json
sys.path.insert(0, ${JSON.stringify(GEN)})
import objlib
out = {}
for name, fn in objlib.FN.items():
    out[name] = [fn(s, c1, c2, "#111") for s, c1, c2 in ${JSON.stringify(CASES)}]
print(json.dumps(out, ensure_ascii=False))
`;
const ref = JSON.parse(execFileSync('/usr/bin/python3', ['-c', py], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));

// star5 / burst build point lists from floats; python and JS format them
// differently, so those two are compared structurally (tags + colours) instead.
const FLOATY = new Set(['star5', 'burst']);
const shape = (s) => s.replace(/[\d.]+/g, '#').replace(/\s+/g, ' ');
// python prints "17.0px" where JS prints "17px" — same CSS, so normalise before diffing
const norm = (s) => s.replace(/(\d+)\.0+(?=px)/g, '$1');

let bad = 0, checked = 0;
const missing = Object.keys(ref).filter((n) => !D.OBJ[n]);
const extra = Object.keys(D.OBJ).filter((n) => !ref[n]);
if (missing.length) { console.log('MISSING in decos.js: ' + missing.join(', ')); bad++; }
if (extra.length) { console.log('EXTRA in decos.js: ' + extra.join(', ')); bad++; }

for (const name of Object.keys(ref)) {
  if (!D.OBJ[name]) continue;
  CASES.forEach(([s, c1, c2], i) => {
    checked++;
    const got = D.OBJ[name](s, c1, c2, '#111');
    const want = ref[name][i];
    const ok = FLOATY.has(name) ? shape(got) === shape(want) : norm(got) === norm(want);
    if (!ok) {
      bad++;
      console.log('DIFF ' + name + ' [s=' + s + ']\n  py: ' + want + '\n  js: ' + got);
    }
  });
}
console.log((bad ? 'FAILED: ' + bad + ' mismatch(es)' : 'OK') + ' — ' + Object.keys(ref).length + ' objects, ' + checked + ' renders compared' +
  (bad ? '' : ' (star5/burst compared structurally)'));
process.exit(bad ? 1 : 0);
