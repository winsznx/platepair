/**
 * Comparison form for identifiers: NFKC, outer whitespace trimmed, uppercase.
 * Internal punctuation, spacing and leading zeros are preserved. O/0 and I/1 are never folded.
 */
export function normalizeIdentifier(raw: string): string {
  return raw.normalize('NFKC').trim().toUpperCase();
}

export function identifiersEqual(a: string, b: string): boolean {
  const na = normalizeIdentifier(a);
  return na.length > 0 && na === normalizeIdentifier(b);
}

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diagonal = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = prev[j]!;
      prev[j] = Math.min(above + 1, prev[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return prev[b.length]!;
}

/** One-character difference between normalized identifiers of meaningful length: a review suggestion only. */
export function identifiersNear(a: string, b: string): boolean {
  const na = normalizeIdentifier(a);
  const nb = normalizeIdentifier(b);
  if (na.length < 6 || nb.length < 6 || na === nb) return false;
  return editDistance(na, nb) === 1;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return (
    date.getUTCFullYear() === Number(y) &&
    date.getUTCMonth() === Number(m) - 1 &&
    date.getUTCDate() === Number(d)
  );
}

/** Calendar arithmetic on date-only values, independent of the device timezone. */
export function addDays(date: string, days: number): string {
  const match = DATE_PATTERN.exec(date);
  if (!match || !isValidCalendarDate(date)) throw new Error(`Invalid calendar date: ${date}`);
  const [, y, m, d] = match;
  const result = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + days));
  return result.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const toUtc = (v: string): number => {
    const [y, m, d] = v.split('-').map(Number);
    return Date.UTC(y!, m! - 1, d!);
  };
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** Strip control characters and cap length. Used before persisting user or model text. */
export function cleanText(value: string, maxLength: number): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}
