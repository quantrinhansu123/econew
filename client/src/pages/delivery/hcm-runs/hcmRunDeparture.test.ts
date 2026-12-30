import { describe, expect, it } from 'vitest';
import { formatRunTimestamp } from './hcmRunDeparture';

describe('HCM run timestamps', () => {
  it('shows creation time in Vietnam independently of scheduled departure', () => {
    expect(formatRunTimestamp('2026-12-30T03:27:14.428Z')).toContain('10:27:14');
    expect(formatRunTimestamp('2026-12-30T18:00:00Z')).toContain('31/12/2026');
  });

  it('leaves a missing or invalid edit time unknown', () => {
    expect(formatRunTimestamp(null)).toBe('—');
    expect(formatRunTimestamp('invalid')).toBe('—');
  });
});
