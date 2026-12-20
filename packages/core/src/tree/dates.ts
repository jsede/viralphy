/**
 * Decimal date parsing and date extraction utilities for viral phylogenetics.
 * Supports YYYY-MM-DD, YYYY-MM, YYYY, and decimal year representations with exact leap-year math.
 */

const MISSING_TOKENS = new Set(['', 'na', 'n/a', 'nan', 'null', 'none', 'undated', 'unknown', '?', '-']);

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInYear(year: number): number {
  return isLeapYear(year) ? 366 : 365;
}

const DAYS_BEFORE_MONTH_COMMON = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const DAYS_BEFORE_MONTH_LEAP = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
const DAYS_IN_MONTH_COMMON = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAYS_IN_MONTH_LEAP = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Parse an ISO date string (YYYY-MM-DD, YYYY-MM, YYYY) or decimal year string/number
 * into a decimal calendar year. Returns null if missing or unparseable.
 */
export function parseDecimalDate(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 1800 || input > 2200) return null;
    return input;
  }
  const trimmed = input.trim();
  if (MISSING_TOKENS.has(trimmed.toLowerCase())) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const fullMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (fullMatch) {
    const year = Number(fullMatch[1]);
    const month = Number(fullMatch[2]);
    const day = Number(fullMatch[3]);
    if (year < 1800 || year > 2200 || month < 1 || month > 12) return null;
    const leap = isLeapYear(year);
    const dim = (leap ? DAYS_IN_MONTH_LEAP : DAYS_IN_MONTH_COMMON)[month - 1]!;
    if (day < 1 || day > dim) return null;
    const dayOfYear = (leap ? DAYS_BEFORE_MONTH_LEAP : DAYS_BEFORE_MONTH_COMMON)[month - 1]! + (day - 1);
    return year + dayOfYear / (leap ? 366 : 365);
  }

  // YYYY-MM or YYYY/MM -> midpoint of month
  const ymMatch = /^(\d{4})[-/](\d{1,2})$/.exec(trimmed);
  if (ymMatch) {
    const year = Number(ymMatch[1]);
    const month = Number(ymMatch[2]);
    if (year < 1800 || year > 2200 || month < 1 || month > 12) return null;
    const leap = isLeapYear(year);
    const startDay = (leap ? DAYS_BEFORE_MONTH_LEAP : DAYS_BEFORE_MONTH_COMMON)[month - 1]!;
    const dim = (leap ? DAYS_IN_MONTH_LEAP : DAYS_IN_MONTH_COMMON)[month - 1]!;
    return year + (startDay + dim / 2) / (leap ? 366 : 365);
  }

  // Pure YYYY -> midpoint of year
  const yMatch = /^(\d{4})$/.exec(trimmed);
  if (yMatch) {
    const year = Number(yMatch[1]);
    if (year < 1800 || year > 2200) return null;
    return year + 0.5;
  }

  // Decimal year e.g. 2023.452
  const decMatch = /^(\d{4}\.\d+)$/.exec(trimmed);
  if (decMatch) {
    const val = Number(decMatch[1]);
    if (Number.isFinite(val) && val >= 1800 && val <= 2200) return val;
  }

  return null;
}

/**
 * Extract a decimal date from a delimited viral taxon label (e.g. "Virus_1|Human|2023-04-15").
 * Scans tokens from right to left because dates most commonly appear at the end of tip IDs.
 */
export function extractDateFromLabel(label: string): number | null {
  if (!label) return null;
  // First check explicit YYYY-MM-DD anywhere near the end
  const isoMatches = label.match(/(?:^|[|/_;\s,])(\d{4}-\d{2}-\d{2})(?=$|[|/_;\s,])/g);
  if (isoMatches && isoMatches.length > 0) {
    const last = isoMatches[isoMatches.length - 1]!.replace(/^[^0-9]+/, '');
    const parsed = parseDecimalDate(last);
    if (parsed !== null) return parsed;
  }

  // Split by standard phylogenetic delimiters and inspect right-to-left
  const tokens = label.split(/[|;\s,]+/).filter(Boolean);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const tok = tokens[i]!;
    const direct = parseDecimalDate(tok);
    if (direct !== null) return direct;
    // Also check slash/underscore separated sub-tokens at the end
    const sub = tok.split(/[/_]+/).filter(Boolean);
    for (let j = sub.length - 1; j >= 0; j--) {
      const candidate = sub[j]!;
      // Avoid mistaking 4-digit isolate numbers like "0001" or "1200" for years
      const p = parseDecimalDate(candidate);
      if (p !== null && p >= 1900 && p <= 2100) {
        return p;
      }
    }
  }
  return null;
}

/**
 * Format a decimal year into a compact ISO date string YYYY-MM-DD.
 */
export function formatDecimalDateISO(decYear: number): string {
  if (!Number.isFinite(decYear)) return 'NA';
  const year = Math.floor(decYear);
  const leap = isLeapYear(year);
  const diy = leap ? 366 : 365;
  let dayIndex = Math.round((decYear - year) * diy);
  if (dayIndex < 0) dayIndex = 0;
  if (dayIndex >= diy) dayIndex = diy - 1;
  const starts = leap ? DAYS_BEFORE_MONTH_LEAP : DAYS_BEFORE_MONTH_COMMON;
  let month = 1;
  for (let m = 11; m >= 0; m--) {
    if (dayIndex >= starts[m]!) {
      month = m + 1;
      dayIndex = dayIndex - starts[m]!;
      break;
    }
  }
  const day = dayIndex + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
