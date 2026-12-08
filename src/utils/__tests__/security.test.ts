import { describe, expect, it } from 'vitest';
import { hasUnsafePrototypeKeys, sanitizeSafeText, sanitizeSafeUrl } from '../security';

describe('security utilities', () => {
  it('allows only https/http URLs and rejects unsafe schemes', () => {
    expect(sanitizeSafeUrl('https://github.com/shalakakhandbhor/production-batch-shift-resolver')).toBe(
      'https://github.com/shalakakhandbhor/production-batch-shift-resolver'
    );
    expect(sanitizeSafeUrl('http://localhost:5173/')).toBe('http://localhost:5173/');
    expect(sanitizeSafeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeSafeUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeSafeUrl('/relative/path')).toBeNull();
    expect(sanitizeSafeUrl('   ')).toBeNull();
  });

  it('strips control characters, collapses whitespace, and caps string length', () => {
    expect(sanitizeSafeText('  WO-2401\u0000\u0007\n  Rush  ', 'DEFAULT', 20)).toBe('WO-2401 Rush');
    expect(sanitizeSafeText('x'.repeat(200), 'DEFAULT', 16)).toBe('x'.repeat(16));
    expect(sanitizeSafeText(12345, 'FALLBACK')).toBe('FALLBACK');
    expect(sanitizeSafeText('   \u0000  ', 'FALLBACK')).toBe('FALLBACK');
  });

  it('detects prototype-pollution keys in parsed JSON objects', () => {
    const clean = JSON.parse('{"dataset":{"orders":[]},"scenario":{}}');
    expect(hasUnsafePrototypeKeys(clean)).toBe(false);

    const polluted = JSON.parse('{"__proto__":{"admin":true},"dataset":{}}');
    expect(hasUnsafePrototypeKeys(polluted)).toBe(true);

    const nestedPolluted = JSON.parse('{"dataset":{"orders":[{"constructor":{"prototype":{}}}]}}');
    expect(hasUnsafePrototypeKeys(nestedPolluted)).toBe(true);
  });
});
