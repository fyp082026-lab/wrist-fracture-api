/**
 * Saves or shares the PDF report of one scan, in one tap from the result screen.
 *
 * FLOW: shareScanReport(record) -> the X-ray is loaded at a printable size and turned into
 *   a data URI -> report.ts buildReportHtml() -> expo-print makes the PDF -> the file is
 *   renamed (PediaFracture_<patient code>_<date>.pdf) -> the phone's share sheet opens,
 *   where the user can save it to Files / Drive or send it.
 * On the web there is no share sheet, so the browser's print dialog opens instead
 * (it offers "Save as PDF").
 */
import { Platform } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { buildReportHtml, reportFileName } from './report';
import type { ScanRecord } from './records';

/** Long edge of the X-ray in the report: sharp on paper, small enough to keep the PDF light. */
const REPORT_IMAGE_EDGE_PX = 1400;
/** A4 in PostScript points (expo-print's unit). */
const A4 = { width: 595, height: 842 };

/** Error with a message that is safe to show on the result screen. */
export class ReportError extends Error {}

function release(ref: unknown) {
  try {
    (ref as { release?: () => void } | null)?.release?.();
  } catch {
    /* already released */
  }
}

/**
 * Loads the X-ray from its temporary link at report size and returns it as a JPEG data URI,
 * or null when there is no image or it cannot be loaded (the report then says so).
 */
async function xrayDataUri(url: string | null): Promise<string | null> {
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
    return saved.base64 ? `data:image/jpeg;base64,${saved.base64}` : null;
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
 * Makes the PDF report of a finished scan and opens the share sheet.
 * Returns 'shared' when the share sheet (or print dialog) was shown.
 * Throws ReportError with a readable message when the PDF cannot be made.
 */
export async function shareScanReport(record: ScanRecord): Promise<'shared'> {
  const html = buildReportHtml({
    record,
    imageDataUri: await xrayDataUri(record.imageUrl),
    generatedAt: new Date(),
  });

  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return 'shared';
  }

  let pdfUri: string;
  try {
    ({ uri: pdfUri } = await Print.printToFileAsync({ html, ...A4 }));
  } catch (err) {
    console.warn(`[report] PDF failed: ${(err as Error)?.message ?? err}`);
    throw new ReportError('The PDF report could not be made. Please try again.');
  }

  // Give the file a readable name; keep the printed one if renaming fails.
  let shareUri = pdfUri;
  try {
    const named = new File(Paths.cache, reportFileName(record));
    await new File(pdfUri).move(named, { overwrite: true });
    shareUri = named.uri;
  } catch (err) {
    console.warn(`[report] rename failed, sharing as printed: ${(err as Error)?.message ?? err}`);
  }

  if (!(await Sharing.isAvailableAsync())) {
    throw new ReportError('Sharing is not available on this device, so the report could not be saved.');
  }
  await Sharing.shareAsync(shareUri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: 'Save or share the scan report',
  });
  return 'shared';
}
