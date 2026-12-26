/**
 * Saves or shares the PDF report of one scan, in one tap from the result screen.
 *
 * FLOW: shareScanReport(record) -> the X-ray is loaded at a printable size as JPEG bytes
 *   -> report.ts buildReportPdf() draws the PDF -> the bytes are written to
 *   PediaFracture_<patient code>_<date>.pdf in the app's cache -> the file is checked
 *   -> the phone's share sheet opens, where the user can save it to Files / Drive or send it.
 * On the web the PDF is downloaded instead.
 */
import { Platform } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { buildReportPdf, reportFileName } from './report';
import type { ScanRecord } from './records';

/** Long edge of the X-ray in the report: sharp on paper, small enough to keep the PDF light. */
const REPORT_IMAGE_EDGE_PX = 1400;
/** A real one-page report is tens of kilobytes even without the X-ray; less means something broke. */
const MIN_PDF_BYTES = 2000;

/** Error with a message that is safe to show on the result screen. */
export class ReportError extends Error {}

function release(ref: unknown) {
  try {
    (ref as { release?: () => void } | null)?.release?.();
  } catch {
    /* already released */
  }
}

/** base64 -> bytes (the image manipulator hands the JPEG back as base64). */
function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Loads the X-ray from its temporary link at report size and returns JPEG bytes,
 * or null when there is no image or it cannot be loaded (the report then says so).
 */
async function xrayJpeg(url: string | null): Promise<Uint8Array | null> {
  if (!url) return null;
  let ref: unknown = null;
  let context: unknown = null;
  let rendered: unknown = null;
  try {
    const loaded = await ExpoImage.loadAsync(url, { maxWidth: REPORT_IMAGE_EDGE_PX, maxHeight: REPORT_IMAGE_EDGE_PX });
    ref = loaded;
    const ctx = ImageManipulator.manipulate(loaded as any);
    context = ctx;
    const image = await ctx.renderAsync();
    rendered = image;
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
    return saved.base64 ? base64ToBytes(saved.base64) : null;
  } catch (err) {
    console.warn(`[report] X-ray could not be loaded for the report: ${(err as Error)?.message ?? err}`);
    return null;
  } finally {
    release(rendered);
    release(context);
    release(ref);
  }
}

/**
 * Makes the PDF report of a finished scan and opens the share sheet (web: downloads it).
 * Throws ReportError with a readable message when the PDF cannot be made or saved.
 */
export async function shareScanReport(record: ScanRecord): Promise<void> {
  let bytes: Uint8Array;
  try {
    bytes = await buildReportPdf(record, await xrayJpeg(record.imageUrl));
  } catch (err) {
    console.warn(`[report] PDF failed: ${(err as Error)?.message ?? err}`);
    throw new ReportError('The PDF report could not be made. Please try again.');
  }
  const name = reportFileName(record);

  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }

  const file = new File(Paths.cache, name);
  try {
    if (file.exists) file.delete();
    file.create();
    file.write(bytes);
  } catch (err) {
    console.warn(`[report] saving the PDF failed: ${(err as Error)?.message ?? err}`);
    throw new ReportError('The PDF report could not be saved on this phone. Please try again.');
  }
  // Never hand an empty file to the share sheet (the Dec 26 bug): check what was written.
  if ((file.size ?? 0) < MIN_PDF_BYTES) {
    throw new ReportError('The PDF report came out empty. Please try again.');
  }

  if (!(await Sharing.isAvailableAsync())) {
    throw new ReportError('Sharing is not available on this device, so the report could not be saved.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: 'Save or share the scan report',
  });
}
