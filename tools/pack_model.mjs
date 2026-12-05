// Shrink a trained model for the app: each tensor as int8 with one scale, base64-encoded.
// node tools/pack_model.mjs IN.json OUT.json
import { readFileSync, writeFileSync } from 'node:fs';
const [inp, out] = process.argv.slice(2);
const m = JSON.parse(readFileSync(inp));
const packed = { format: 'int8-v1' };
for (const [k, t] of Object.entries(m)) {
  const max = Math.max(...t.data.map(Math.abs)) || 1;
  const scale = max / 127;
  const q = Int8Array.from(t.data, (v) => Math.round(v / scale));
  packed[k] = { shape: t.shape, scale, b64: Buffer.from(q.buffer).toString('base64') };
}
writeFileSync(out, JSON.stringify(packed));
console.log(inp, '->', out, (JSON.stringify(packed).length / 1024).toFixed(0) + ' KB');
