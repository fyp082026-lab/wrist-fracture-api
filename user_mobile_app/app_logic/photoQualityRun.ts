/**
 * Runs the photo quality check (photoQuality.ts) on a picked image, on the phone, before upload.
 *
 * FLOW: the scan form calls checkPickedPhoto() right after an image is chosen. The image is
 *       decoded already shrunk (expo-image asks the platform decoder for about 512 px, so a large
 *       camera photo is never held at full size), saved as a small JPEG, decoded to pixels with
 *       jpeg-js (pure JavaScript), turned grey and checked. The returned issues are shown on the form.
 *       Any failure here returns null and the form simply shows no warnings: the upload step
 *       still checks that the file can be read.
 */
import { Image as ExpoImage } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'jpeg-js';
import { base64ToArrayBuffer } from './imageIntake';
import { CHECK_EDGE_PX, checkPhotoQuality, toGray, type PhotoQualityResult } from './photoQuality';

function release(ref: unknown) {
  try {
    (ref as { release?: () => void })?.release?.();
  } catch {
    // Already released.
  }
}

/**
 * Checks the image at `uri`. originalWidth/Height are the picker's size of the image (used for the
 * shape check); when missing, the shrunk image's shape is used.
 * Result goes to: the scan form (app/(app)/scan/new.tsx), which lists result.issues.
 */
export async function checkPickedPhoto(
  uri: string,
  originalWidth?: number | null,
  originalHeight?: number | null
): Promise<PhotoQualityResult | null> {
  let loaded: unknown;
  let context: unknown;
  let rendered: { width: number; height: number; saveAsync: (o: object) => Promise<{ base64?: string }> } | undefined;
  try {
    loaded = await ExpoImage.loadAsync(uri, { maxWidth: CHECK_EDGE_PX, maxHeight: CHECK_EDGE_PX });
    const ctx = ImageManipulator.manipulate(loaded as any);
    context = ctx;
    let r = await ctx.renderAsync();
    if (Math.max(r.width, r.height) > CHECK_EDGE_PX) {
      const resize = r.width >= r.height ? { width: CHECK_EDGE_PX, height: null } : { width: null, height: CHECK_EDGE_PX };
      const smaller = await ctx.resize(resize).renderAsync();
      release(r);
      r = smaller;
    }
    rendered = r as unknown as typeof rendered;
    const saved = await rendered!.saveAsync({ format: SaveFormat.JPEG, compress: 0.95, base64: true });
    if (!saved.base64) return null;
    const pixels = decode(new Uint8Array(base64ToArrayBuffer(saved.base64)), { useTArray: true, formatAsRGBA: true });
    const gray = toGray(pixels.data as Uint8Array, pixels.width, pixels.height, 4);
    return checkPhotoQuality(
      gray,
      pixels.width,
      pixels.height,
      originalWidth || pixels.width,
      originalHeight || pixels.height
    );
  } catch (err) {
    if (__DEV__) console.warn(`[photoQuality] check skipped: ${String((err as Error)?.message ?? err).slice(0, 160)}`);
    return null;
  } finally {
    release(rendered);
    release(context);
    release(loaded);
  }
}
