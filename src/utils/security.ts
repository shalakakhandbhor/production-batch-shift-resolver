const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/g;
const MULTI_SPACE_REGEX = /\s+/g;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const MAX_STORAGE_BYTES = 262_144; // 256 KB guard for localStorage payloads

/**
 * Strips control characters, collapses repeated whitespace, trims, and bounds length.
 */
export function sanitizeSafeText(value: unknown, fallback: string, maxLength = 120): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(CONTROL_CHARS_REGEX, '').replace(MULTI_SPACE_REGEX, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLength);
}

/**
 * Validates that an external URL uses an explicit https: or http: scheme.
 * Returns null for javascript:, data:, relative, or malformed URLs.
 */
export function sanitizeSafeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Recursively detects own prototype-pollution keys (__proto__, constructor, prototype)
 * in parsed JSON structures before hydration.
 */
export function hasUnsafePrototypeKeys(value: unknown, depth = 0): boolean {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafePrototypeKeys(item, depth + 1));
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasUnsafePrototypeKeys(record[key], depth + 1)) return true;
  }
  return false;
}
