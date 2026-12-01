import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));

const { backupSizeBytes, dataRuleGroups, formatSize } = await import('./dataRules');

describe('how YouDO keeps your data', () => {
  it('states the limits the app enforces', () => {
    const text = JSON.stringify(dataRuleGroups(31 * 1024));
    expect(text).toContain('Last 20'); // DELETED_GOALS_KEEP
    expect(text).toContain('Last 10'); // MAX_VISIT_SNAPSHOTS
    expect(text).toContain('Up to 4.0 MB');
    expect(text).toContain('31 KB used');
    expect(text).toContain('Forever');
    expect(text).not.toMatch(/90 days|trim/i);
  });

  it('writes sizes in everyday units', () => {
    expect(formatSize(300)).toBe('1 KB');
    expect(formatSize(31 * 1024)).toBe('31 KB');
    expect(formatSize(4 * 1024 * 1024)).toBe('4.0 MB');
  });

  it('measures the backup as compact JSON bytes', () => {
    expect(backupSizeBytes({ a: 'é' })).toBe(new TextEncoder().encode('{"a":"é"}').byteLength);
  });
});
