// A small convolutional network that names what stands on a diagram square (13 classes).
// Forward pass in plain JavaScript; weights are trained by tools/train/train.py.
import { CLASSES } from './diagram.js';

function conv3(input, C, H, W, weight, bias, outC) {
  // 3x3 convolution, padding 1, then ReLU
  const out = new Float32Array(outC * H * W);
  for (let o = 0; o < outC; o++) {
    const b = bias[o];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let s = b;
        for (let c = 0; c < C; c++) {
          const wb = ((o * C + c) * 3) * 3;
          const ib = c * H * W;
          for (let ky = 0; ky < 3; ky++) {
            const yy = y + ky - 1;
            if (yy < 0 || yy >= H) continue;
            for (let kx = 0; kx < 3; kx++) {
              const xx = x + kx - 1;
              if (xx < 0 || xx >= W) continue;
              s += weight[wb + ky * 3 + kx] * input[ib + yy * W + xx];
            }
          }
        }
        out[(o * H + y) * W + x] = s > 0 ? s : 0;
      }
    }
  }
  return out;
}
function pool2(input, C, H, W) {
  const h = H >> 1, w = W >> 1;
  const out = new Float32Array(C * h * w);
  for (let c = 0; c < C; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = c * H * W + 2 * y * W + 2 * x;
    out[(c * h + y) * w + x] = Math.max(input[i], input[i + 1], input[i + W], input[i + W + 1]);
  }
  return out;
}
function dense(input, weight, bias, outN, relu) {
  const n = input.length;
  const out = new Float32Array(outN);
  for (let o = 0; o < outN; o++) {
    let s = bias[o];
    const wb = o * n;
    for (let i = 0; i < n; i++) s += weight[wb + i] * input[i];
    out[o] = relu && s < 0 ? 0 : s;
  }
  return out;
}

export class SquareNet {
  constructor(weights) {
    // weights: { name: { shape, data } } or the packed form { name: { shape, scale, b64 } } (int8)
    const W = (t) => {
      if (t.data) return Float32Array.from(t.data);
      const bin = typeof atob === 'function' ? atob(t.b64) : Buffer.from(t.b64, 'base64').toString('binary');
      const out = new Float32Array(bin.length);
      for (let i = 0; i < bin.length; i++) { const b = bin.charCodeAt(i); out[i] = (b > 127 ? b - 256 : b) * t.scale; }
      return out;
    };
    this.w = {};
    for (const k of Object.keys(weights)) if (weights[k] && weights[k].shape) this.w[k] = W(weights[k]);
    this.c1 = weights['c1.weight'].shape[0];
    this.c2 = weights['c2.weight'].shape[0];
    this.c3 = weights['c3.weight'].shape[0];
    this.f1 = weights['f1.weight'].shape[0];
  }
  /** img: Float32Array(32*32), 0 = black .. 1 = white. Returns { label, p, probs }. */
  classify(img) {
    const w = this.w;
    let x = conv3(img, 1, 32, 32, w['c1.weight'], w['c1.bias'], this.c1);
    x = pool2(x, this.c1, 32, 32);
    x = conv3(x, this.c1, 16, 16, w['c2.weight'], w['c2.bias'], this.c2);
    x = pool2(x, this.c2, 16, 16);
    x = conv3(x, this.c2, 8, 8, w['c3.weight'], w['c3.bias'], this.c3);
    x = pool2(x, this.c3, 8, 8);
    x = dense(x, w['f1.weight'], w['f1.bias'], this.f1, true);
    const logits = dense(x, w['f2.weight'], w['f2.bias'], CLASSES.length, false);
    const m = Math.max(...logits);
    const e = logits.map((v) => Math.exp(v - m));
    const sum = e.reduce((a, b) => a + b, 0);
    const probs = Array.from(e, (v) => v / sum);
    let best = 0;
    for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
    return { label: CLASSES[best], p: probs[best], probs };
  }
}
