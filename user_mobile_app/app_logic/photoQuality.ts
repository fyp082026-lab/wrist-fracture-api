/**
 * Photo quality check, run on the phone right after an X-ray is chosen and before it is uploaded.
 *
 * It looks for four problems that make the AI less reliable:
 *   - blur:  the photo is out of focus or shaken (edges are soft for their contrast)
 *   - glare: a solid white patch inside the picture, typically light reflecting off film or a screen
 *   - tilt:  a long straight edge (film border, screen bezel) sits at an angle, so the X-ray is skewed
 *   - wide:  the image is wider than tall, which often means two views side by side (issue 13);
 *            the models were trained on one portrait view of the wrist
 *
 * These are warnings, never refusals: the user can still analyse the image. All the maths here is
 * pure TypeScript on a greyscale pixel array, so it runs the same in the app and in jest.
 *
 * FLOW: photoQualityRun.ts shrinks the picked image, decodes it to pixels and calls
 *       checkPhotoQuality(); the scan form (app/(app)/scan/new.tsx) shows the returned issues.
 */

export type PhotoIssueKind = 'blur' | 'glare' | 'tilt' | 'wide';

export interface PhotoIssue {
  kind: PhotoIssueKind;
  /** One plain sentence for the scan form. */
  message: string;
}

export interface PhotoMetrics {
  /** Edge sharpness for the image's contrast; lower is blurrier. */
  sharpness: number;
  /** Largest solid white patch not touching the border, as a fraction of the image. */
  glareFraction: number;
  /** Angle of the strongest long straight edge from the nearest axis, in degrees (null when none). */
  tiltDegrees: number | null;
  /** Width / height of the original image. */
  aspect: number;
}

export interface PhotoQualityResult {
  issues: PhotoIssue[];
  metrics: PhotoMetrics;
}

/** Long edge, in pixels, of the image this check works on. photoQualityRun.ts resizes to it. */
export const CHECK_EDGE_PX = 512;
/**
 * Below this sharpness the photo counts as blurry. Tuned on drawn X-rays at 512 px: a blur of
 * 1.5 px scores about 0.087 (passes), 2 px about 0.066 (flagged). The fracture model looks at
 * 640 px, so blur that only shows at full camera size does not matter and is not flagged.
 */
export const BLUR_LIMIT = 0.075;
/** Grey level treated as clipped white. */
export const GLARE_LEVEL = 248;
/** A clipped white patch larger than this fraction of the image counts as glare. */
export const GLARE_LIMIT = 0.012;
/** A straight edge this many degrees or more off the axis counts as tilt... */
export const TILT_MIN_DEG = 6;
/** ...up to this angle; beyond it the photo is simply turned (near 45 is ambiguous, so stop at 40). */
export const TILT_MAX_DEG = 40;
/** The longer straight edge of a frame must run for this fraction of the image side... */
export const TILT_MIN_LINE = 0.45;
/** ...and a second straight edge at a right angle to it for this fraction (bones are never at right angles). */
export const TILT_PARTNER_LINE = 0.33;
/** Width / height above this is "wide"; wrist X-rays used in training are portrait (height/width 1.0 to 3.2). */
export const WIDE_LIMIT = 1.2;

/** RGBA (or RGB) bytes -> one grey byte per pixel. Result goes to: checkPhotoQuality(). */
export function toGray(data: Uint8Array, width: number, height: number, channels = 4): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += channels) {
    out[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return out;
}

/** Halves the image size (2x2 average). Used to give the tilt check a smaller, less noisy image. */
function halve(gray: Uint8Array, w: number, h: number): { gray: Uint8Array; w: number; h: number } {
  const w2 = w >> 1;
  const h2 = h >> 1;
  const out = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) {
    for (let x = 0; x < w2; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * w2 + x] = (gray[i] + gray[i + 1] + gray[i + w] + gray[i + w + 1] + 2) >> 2;
    }
  }
  return { gray: out, w: w2, h: h2 };
}

/** Value at fraction q (0..1) of a histogram of n counts. */
function histQuantile(hist: Uint32Array, n: number, q: number): number {
  const target = q * n;
  let sum = 0;
  for (let v = 0; v < hist.length; v++) {
    sum += hist[v];
    if (sum >= target) return v;
  }
  return hist.length - 1;
}

/**
 * Sharpness = strong second-derivative response (99.5th percentile of |Laplacian|) divided by the
 * picture's grey range (99th minus 1st percentile). Blur spreads each edge, so the Laplacian peak
 * drops while the grey range stays; dividing by the range keeps dim or low-contrast X-rays fair.
 * Flat areas (background) are ignored because only the strongest responses count.
 */
export function sharpness(gray: Uint8Array, w: number, h: number): number {
  const greyHist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) greyHist[gray[i]]++;
  const range = histQuantile(greyHist, gray.length, 0.99) - histQuantile(greyHist, gray.length, 0.01);
  if (range < 8) return 0;
  const lapHist = new Uint32Array(1021);
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = Math.abs(4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w]);
      lapHist[lap]++;
      n++;
    }
  }
  if (n === 0) return 0;
  return histQuantile(lapHist, n, 0.995) / range;
}

/**
 * Largest connected patch of clipped white (grey >= GLARE_LEVEL) that does not touch the image
 * border, as a fraction of the image. A border-touching patch is left out: inverted X-rays and
 * light boxes have white surroundings that are not glare.
 */
export function glareFraction(gray: Uint8Array, w: number, h: number): number {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let best = 0;
  for (let start = 0; start < gray.length; start++) {
    if (seen[start] || gray[start] < GLARE_LEVEL) continue;
    let top = 0;
    let size = 0;
    let touchesBorder = false;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const i = stack[--top];
      size++;
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesBorder = true;
      if (x > 0 && !seen[i - 1] && gray[i - 1] >= GLARE_LEVEL) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < w - 1 && !seen[i + 1] && gray[i + 1] >= GLARE_LEVEL) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && !seen[i - w] && gray[i - w] >= GLARE_LEVEL) { seen[i - w] = 1; stack[top++] = i - w; }
      if (y < h - 1 && !seen[i + w] && gray[i + w] >= GLARE_LEVEL) { seen[i + w] = 1; stack[top++] = i + w; }
    }
    if (!touchesBorder && size > best) best = size;
  }
  return best / (w * h);
}

/**
 * Finds the strongest long straight edge with a Hough transform and returns its angle from the
 * nearest axis (0..45 degrees), or null when there is no frame-like edge.
 *
 * Only a film border, light box or screen edge should count, never a bone. Bones of the hand can
 * line up into one long straight line, so a single edge is not enough: a frame needs an edge of
 * TILT_MIN_LINE of the image with a second straight edge at a right angle to it, of
 * TILT_PARTNER_LINE (a frame corner; bones lie side by side, not at right angles). Edges are thinned first (non-maximum suppression) so each edge pixel votes once
 * per angle.
 */
export function tiltDegrees(grayFull: Uint8Array, wFull: number, hFull: number): number | null {
  return frameLine(grayFull, wFull, hFull).tilt;
}

/** tiltDegrees() with the scores behind it (exported for tests and tuning). */
export function frameLine(grayFull: Uint8Array, wFull: number, hFull: number): { tilt: number | null; score: number; partner: number } {
  const none = { tilt: null, score: 0, partner: 0 };
  // Work at half size: enough for long edges, and less noise from film grain.
  const { gray, w, h } = halve(grayFull, wFull, hFull);
  if (w < 16 || h < 16) return none;
  const mags = new Float32Array(w * h);
  const gxs = new Float32Array(w * h);
  const gys = new Float32Array(w * h);
  const magHist = new Uint32Array(1024);
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1];
      const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1];
      const m = Math.sqrt(gx * gx + gy * gy);
      mags[i] = m;
      gxs[i] = gx;
      gys[i] = gy;
      magHist[Math.min(1023, Math.round(m))]++;
      count++;
    }
  }
  // Edge pixels: the strongest 8%, clearly above noise, and a local peak across the edge.
  const cut = Math.max(60, histQuantile(magHist, count, 0.92));
  const diag = Math.ceil(Math.sqrt(w * w + h * h));
  const thetas = 180;
  const rhos = 2 * diag + 1;
  const acc = new Uint16Array(thetas * rhos);
  const cosT = new Float32Array(thetas);
  const sinT = new Float32Array(thetas);
  for (let t = 0; t < thetas; t++) {
    cosT[t] = Math.cos((t * Math.PI) / 180);
    sinT[t] = Math.sin((t * Math.PI) / 180);
  }
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const m = mags[i];
      if (m < cut) continue;
      const ux = gxs[i] / m;
      const uy = gys[i] / m;
      const ax = Math.round(ux);
      const ay = Math.round(uy);
      if (mags[i + ay * w + ax] > m || mags[i - ay * w - ax] >= m) continue; // not the crest of the edge
      // Every angle gets a vote (a classic Hough transform): gradient directions on a photographed
      // edge wobble by a few degrees, so voting only near the gradient loses most of the votes.
      for (let t = 0; t < thetas; t++) {
        acc[t * rhos + Math.round(x * cosT[t] + y * sinT[t]) + diag]++;
      }
    }
  }
  // Best line per angle, scored as votes (summed over 3 neighbouring rho bins) per pixel of the
  // image side it runs along.
  const best = new Float32Array(thetas);
  for (let t = 0; t < thetas; t++) {
    // theta near 0/180: normal horizontal, so the line is vertical and runs along the height.
    const along = Math.abs(cosT[t]) >= Math.abs(sinT[t]) ? h / Math.abs(cosT[t]) : w / Math.abs(sinT[t]);
    const span = Math.min(along, diag);
    const row = t * rhos;
    for (let r = 1; r < rhos - 1; r++) {
      const v = acc[row + r - 1] + acc[row + r] + acc[row + r + 1];
      if (v > best[t] * span) best[t] = v / span;
    }
  }
  // A frame shows as two straight edges at right angles: pick the angle where the longest edge
  // plus its right-angle partner is strongest.
  let bestTheta = 0;
  let bestPair = -1;
  let score = 0;
  let partner = 0;
  for (let t = 0; t < 90; t++) {
    let other = 0;
    for (let d = -2; d <= 2; d++) other = Math.max(other, best[(t + 90 + d + 180) % 180]);
    if (best[t] + other > bestPair) {
      bestPair = best[t] + other;
      bestTheta = t;
      score = Math.max(best[t], other);
      partner = Math.min(best[t], other);
    }
  }
  const frameLike = score >= TILT_MIN_LINE && partner >= TILT_PARTNER_LINE;
  if (!frameLike) return { tilt: null, score, partner };
  const off = bestTheta % 90;
  return { tilt: Math.min(off, 90 - off), score, partner };
}

/** Plain wording for each issue. Result goes to: the scan form. */
export function issueMessage(kind: PhotoIssueKind, tilt?: number | null): string {
  switch (kind) {
    case 'blur':
      return 'The photo looks blurry. Hold the phone steady and retake it, or choose a sharper image.';
    case 'glare':
      return 'There is a bright white patch that looks like glare. Retake it so the light does not reflect on the X-ray.';
    case 'tilt':
      return `The X-ray looks tilted by about ${Math.round(tilt ?? 0)}°. Hold the phone straight above it and retake.`;
    case 'wide':
      return 'This image is wider than it is tall, so it may show two views side by side. The AI works best on one view of the wrist, so crop to one view if you can.';
  }
}

/**
 * Runs every check on a greyscale image (already shrunk so the long edge is about CHECK_EDGE_PX).
 * originalWidth/Height are the picked image's own size, used for the shape check.
 * Result goes to: photoQualityRun.ts, then the scan form.
 */
export function checkPhotoQuality(
  gray: Uint8Array,
  width: number,
  height: number,
  originalWidth = width,
  originalHeight = height
): PhotoQualityResult {
  const metrics: PhotoMetrics = {
    sharpness: sharpness(gray, width, height),
    glareFraction: glareFraction(gray, width, height),
    tiltDegrees: tiltDegrees(gray, width, height),
    aspect: originalHeight > 0 ? originalWidth / originalHeight : 1,
  };
  const issues: PhotoIssue[] = [];
  if (metrics.sharpness < BLUR_LIMIT) issues.push({ kind: 'blur', message: issueMessage('blur') });
  if (metrics.glareFraction > GLARE_LIMIT) issues.push({ kind: 'glare', message: issueMessage('glare') });
  if (metrics.tiltDegrees != null && metrics.tiltDegrees >= TILT_MIN_DEG && metrics.tiltDegrees <= TILT_MAX_DEG) {
    issues.push({ kind: 'tilt', message: issueMessage('tilt', metrics.tiltDegrees) });
  }
  if (metrics.aspect > WIDE_LIMIT) issues.push({ kind: 'wide', message: issueMessage('wide') });
  return { issues, metrics };
}
