import { describe, expect, it } from 'vitest';

import { computeCourseStats, deriveItemStatus, hashBrief } from '@/lib/course-desk/status';

describe('hashBrief', () => {
  it('fingerprints the trimmed brief', () => {
    expect(hashBrief('  安装 IIS  ')).toBe(hashBrief('安装 IIS'));
    expect(hashBrief('安装 IIS')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('returns null for a missing or blank brief', () => {
    expect(hashBrief(null)).toBeNull();
    expect(hashBrief('   ')).toBeNull();
  });
});

describe('deriveItemStatus', () => {
  const ready = {
    contentId: 'content-1',
    brief: '安装 IIS',
    briefHash: hashBrief('安装 IIS'),
    latestRecJob: null,
  };

  it('is planned while the item has no content', () => {
    expect(deriveItemStatus({ ...ready, contentId: null })).toBe('planned');
  });

  it('is ready when content exists and the brief still matches', () => {
    expect(deriveItemStatus(ready)).toBe('ready');
  });

  it('is stale when the brief changed after the content was produced', () => {
    expect(deriveItemStatus({ ...ready, brief: '安装 IIS 并验证 200' })).toBe('stale');
  });

  it('does not treat a missing brief as stale', () => {
    expect(deriveItemStatus({ ...ready, brief: null, briefHash: null })).toBe('ready');
  });

  it('lets recording state win over content state', () => {
    expect(deriveItemStatus({ ...ready, latestRecJob: { take: 1, phase: 'drive' } })).toBe(
      'producing',
    );
    expect(deriveItemStatus({ ...ready, latestRecJob: { take: 1, phase: 'failed' } })).toBe(
      'failed',
    );
    expect(deriveItemStatus({ ...ready, latestRecJob: { take: 2, phase: 'needs_takeover' } })).toBe(
      'needs_takeover',
    );
  });

  it('keeps a failed take visible even after a newer take finished', () => {
    expect(deriveItemStatus({ ...ready, latestRecJob: { take: 2, phase: 'done' } })).toBe('ready');
    expect(deriveItemStatus({ ...ready, latestRecJob: { take: 1, phase: 'failed' } })).toBe(
      'failed',
    );
  });
});

describe('computeCourseStats', () => {
  it('counts ready items and their duration, and flags attention items', () => {
    const stats = computeCourseStats([
      { status: 'ready', durationSeconds: 120 },
      { status: 'ready', durationSeconds: null },
      { status: 'needs_takeover', durationSeconds: null },
      { status: 'stale', durationSeconds: null },
      { status: 'planned', durationSeconds: null },
      { status: 'producing', durationSeconds: null },
    ]);

    expect(stats).toEqual({
      total: 6,
      ready: 2,
      attention: 2,
      totalDurationSeconds: 120,
      percent: 33,
    });
  });

  it('reports an empty course as 0%', () => {
    expect(computeCourseStats([])).toEqual({
      total: 0,
      ready: 0,
      attention: 0,
      totalDurationSeconds: 0,
      percent: 0,
    });
  });
});
