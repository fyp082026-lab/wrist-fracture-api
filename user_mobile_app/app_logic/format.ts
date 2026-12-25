/** Display formatting for timestamps. "Now" is always the real clock. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Full label for record headers: "Oct 14, 2026 · 10:42 AM".
 * Result goes to: the result screen header. */
export function formatFullScanDate(timestamp: number): string {
  const date = new Date(timestamp);
  const hours24 = date.getHours();
  const hours12 = hours24 % 12 || 12;
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const ampm = hours24 >= 12 ? 'PM' : 'AM';
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} · ${hours12}:${minutes} ${ampm}`;
}

/** Short label for list rows, as in the design: "23 Dec · 9:20 AM".
 * Result goes to: each Home / History row (ui_components/ScanRow.tsx). */
export function formatShortScanDate(timestamp: number): string {
  const date = new Date(timestamp);
  const hours24 = date.getHours();
  const hours12 = hours24 % 12 || 12;
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const ampm = hours24 >= 12 ? 'PM' : 'AM';
  return `${date.getDate()} ${MONTHS[date.getMonth()]} · ${hours12}:${minutes} ${ampm}`;
}

/** "Dr. Sarah Lin, MD" → "SL". Falls back to "?" for empty names.
 * Result goes to: the avatar circle on the Home and Profile screens. */
export function initialsFromName(name: string | null | undefined): string {
  const words = (name ?? '')
    .replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, '')
    .replace(/,.*$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
}
