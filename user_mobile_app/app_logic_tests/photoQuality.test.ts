/**
 * Tests for app_logic/photoQuality.ts. The images are drawn here: a simple X-ray-like picture
 * (dark background, grey soft tissue, bright bones with a brighter outline, film grain), then
 * blurred, given a glare spot, photographed at an angle on a light box, or doubled side by side.
 */
import { describe, expect, test } from '@jest/globals';
import {
  BLUR_LIMIT,
  CHECK_EDGE_PX,
  GLARE_LIMIT,
  checkPhotoQuality,
  glareFraction,
  issueMessage,
  sharpness,
  tiltDegrees,
  toGray,
} from '@/app_logic/photoQuality';

type Img = { gray: Uint8Array; w: number; h: number };

/** Small repeatable random numbers, so the tests never flake. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp(v: number) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Distance from point (px,py) to the segment (ax,ay)-(bx,by). */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return Math.sqrt(x * x + y * y);
}

/** A portrait X-ray-like image: forearm with two bones, wrist bones and finger bones. */
function drawXray(w = 360, h = 512, seed = 1, grain = 10): Img {
  const rand = rng(seed);
  const gray = new Uint8Array(w * h);
  const s = w / 360;
  // [ax, ay, bx, by, radius] in a 360 x 512 frame.
  const bones: number[][] = [
    [140, 512, 150, 300, 22], // radius
    [215, 512, 205, 310, 15], // ulna
    [150, 270, 160, 240, 18],
    [195, 275, 205, 245, 16],
    [130, 230, 110, 120, 9],
    [165, 225, 160, 90, 9],
    [195, 225, 205, 95, 9],
    [225, 235, 250, 120, 8],
    [110, 115, 100, 40, 7],
    [160, 85, 158, 20, 7],
    [205, 90, 210, 25, 7],
    [250, 115, 262, 55, 6],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const fx = x / s;
      const fy = y / s;
      let v = 22;
      // Soft tissue: a wide band around the arm and hand.
      const tissue = Math.min(segDist(fx, fy, 178, 512, 178, 260) - 70, segDist(fx, fy, 180, 250, 180, 70) - 95);
      if (tissue < 0) v = 75;
      else if (tissue < 6) v = 75 - (tissue / 6) * 53;
      for (const [ax, ay, bx, by, r] of bones) {
        const d = segDist(fx, fy, ax, ay, bx, by);
        if (d < r) {
          // Bright cortex near the edge, a little darker inside (marrow).
          const edge = r - d;
          v = Math.max(v, edge < 4 ? 205 : 165);
        } else if (d < r + 1.5) {
          v = Math.max(v, 75 + ((r + 1.5 - d) / 1.5) * 90);
        }
      }
      gray[y * w + x] = clamp(v + (rand() - 0.5) * grain);
    }
  }
  return { gray, w, h };
}

/** Gaussian blur (separable). */
function blur(img: Img, sigma: number): Img {
  const r = Math.ceil(sigma * 3);
  const k: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp((-i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  const kn = k.map((v) => v / sum);
  const { w, h } = img;
  const tmp = new Float32Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) a += kn[i + r] * img.gray[y * w + Math.min(w - 1, Math.max(0, x + i))];
      tmp[y * w + x] = a;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) a += kn[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x];
      out[y * w + x] = clamp(a);
    }
  return { gray: out, w, h };
}

/** Adds a clipped white glare spot with a soft halo. */
function addGlare(img: Img, cx: number, cy: number, radius: number): Img {
  const gray = img.gray.slice();
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const d = Math.hypot(x - cx, y - cy);
      const i = y * img.w + x;
      if (d < radius) gray[i] = 255;
      else if (d < radius * 1.8) gray[i] = clamp(gray[i] + (255 - gray[i]) * (1 - (d - radius) / (radius * 0.8)));
    }
  return { ...img, gray };
}

/**
 * A phone photo of the film on a light box: a bright frame filling the picture, with the film
 * (the X-ray) inside it, rotated by `deg`.
 */
function onLightBox(img: Img, deg: number): Img {
  const w = 400;
  const h = 512;
  const gray = new Uint8Array(w * h);
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const scale = 0.72;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Rotate back into film coordinates.
      const dx = x - w / 2;
      const dy = y - h / 2;
      const fx = (c * dx + s * dy) / scale + img.w / 2;
      const fy = (-s * dx + c * dy) / scale + img.h / 2;
      const inside = fx >= 0 && fy >= 0 && fx < img.w - 1 && fy < img.h - 1;
      if (!inside) {
        gray[y * w + x] = 232;
        continue;
      }
      // Bilinear sampling, like a camera; the film edge itself is blended with the light box.
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const ax = fx - x0;
      const ay = fy - y0;
      const p = (xx: number, yy: number) => img.gray[yy * img.w + xx];
      const v = (1 - ay) * ((1 - ax) * p(x0, y0) + ax * p(x0 + 1, y0)) + ay * ((1 - ax) * p(x0, y0 + 1) + ax * p(x0 + 1, y0 + 1));
      gray[y * w + x] = clamp(v);
    }
  return blur({ gray, w, h }, 1.0);
}

/** Two views side by side, like the image in issue 13. */
function sideBySide(img: Img): Img {
  const w = img.w * 2;
  const gray = new Uint8Array(w * img.h);
  for (let y = 0; y < img.h; y++) {
    gray.set(img.gray.subarray(y * img.w, (y + 1) * img.w), y * w);
    gray.set(img.gray.subarray(y * img.w, (y + 1) * img.w), y * w + img.w);
  }
  return { gray, w, h: img.h };
}

const kinds = (img: Img, ow = img.w, oh = img.h) => checkPhotoQuality(img.gray, img.w, img.h, ow, oh).issues.map((i) => i.kind);

describe('photo quality check', () => {
  const sharp = blur(drawXray(), 0.7); // a real X-ray is never perfectly crisp

  test('a clean, upright X-ray has no issues', () => {
    const r = checkPhotoQuality(sharp.gray, sharp.w, sharp.h);
    expect(r.issues).toEqual([]);
    expect(r.metrics.sharpness).toBeGreaterThan(BLUR_LIMIT * 1.5);
    expect(r.metrics.glareFraction).toBe(0);
  });

  test('blur: a shaken or out-of-focus photo is flagged, a slightly soft one is not', () => {
    expect(kinds(blur(drawXray(), 1.2))).not.toContain('blur');
    expect(kinds(blur(drawXray(), 3))).toContain('blur');
    expect(kinds(blur(drawXray(), 5))).toContain('blur');
    expect(sharpness(blur(drawXray(), 3).gray, 360, 512)).toBeLessThan(sharpness(sharp.gray, 360, 512));
    // A whole photo of film on a light box, out of focus.
    expect(kinds(onLightBox(sharp, 0))).not.toContain('blur');
    expect(kinds(blur(onLightBox(sharp, 0), 3))).toContain('blur');
  });

  test('blur: a dim, low-contrast or grainy X-ray is not called blurry', () => {
    const dim = { ...sharp, gray: sharp.gray.map((v) => Math.round(v * 0.45)) };
    expect(kinds(dim)).not.toContain('blur');
    expect(kinds(blur(drawXray(360, 512, 2, 0), 0.7))).not.toContain('blur');
    expect(kinds(blur(drawXray(360, 512, 3, 20), 0.7))).not.toContain('blur');
    // Grain does not hide real blur.
    expect(kinds(blur(drawXray(360, 512, 4, 20), 3))).toContain('blur');
  });

  test('glare: a white spot inside the image is flagged; small bright markers are not', () => {
    expect(kinds(addGlare(sharp, 260, 330, 32))).toContain('glare');
    expect(kinds(addGlare(sharp, 300, 60, 4))).not.toContain('glare');
    expect(glareFraction(addGlare(sharp, 260, 330, 32).gray, 360, 512)).toBeGreaterThan(GLARE_LIMIT);
  });

  test('glare: a white surround touching the border (inverted X-ray, light box) is not glare', () => {
    const inverted = { ...sharp, gray: sharp.gray.map((v) => (v < 30 ? 255 : 255 - v)) };
    expect(kinds(inverted)).not.toContain('glare');
    expect(kinds(onLightBox(sharp, 0))).not.toContain('glare');
  });

  test('tilt: film photographed at an angle is flagged with its angle; a straight one is not', () => {
    expect(kinds(onLightBox(sharp, 0))).not.toContain('tilt');
    expect(kinds(onLightBox(sharp, 2))).not.toContain('tilt');
    for (const deg of [10, 15, -20, 30]) {
      const img = onLightBox(sharp, deg);
      const t = tiltDegrees(img.gray, img.w, img.h);
      expect(t).not.toBeNull();
      expect(Math.abs((t as number) - Math.abs(deg))).toBeLessThanOrEqual(2);
      expect(kinds(img)).toContain('tilt');
    }
  });

  test('tilt: bones alone (no frame corner) never count as tilt', () => {
    expect(tiltDegrees(sharp.gray, sharp.w, sharp.h)).toBeNull();
  });

  test('wide: two views side by side are flagged by their shape', () => {
    const two = sideBySide(sharp);
    expect(kinds(two)).toContain('wide');
    expect(kinds(sharp)).not.toContain('wide');
    // The shape comes from the original size, not the shrunk copy.
    expect(kinds(sharp, 2000, 1200)).toContain('wide');
    expect(kinds(sharp, 1200, 2000)).not.toContain('wide');
  });

  test('toGray uses the usual weights and reads RGB or RGBA', () => {
    const rgba = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
    expect(Array.from(toGray(rgba, 3, 1))).toEqual([255, 0, 76]);
    const rgb = new Uint8Array([255, 255, 255, 10, 10, 10]);
    expect(Array.from(toGray(rgb, 2, 1, 3))).toEqual([255, 10]);
  });

  test('messages are plain and the tilt message gives the angle', () => {
    expect(issueMessage('tilt', 14.6)).toContain('15°');
    for (const k of ['blur', 'glare', 'tilt', 'wide'] as const) expect(issueMessage(k, 10)).not.toMatch(/clinician|doctor/i);
    expect(CHECK_EDGE_PX).toBe(512);
  });
});
