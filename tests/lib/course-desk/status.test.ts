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

  it('is queued once production is requested but nothing runs yet', () => {
    expect(
      deriveItemStatus({
        ...ready,
        contentId: null,
        productionRequestedAt: '2026-11-25T00:00:00.000Z',
      }),
    ).toBe('queued');
  });

  it('is producing while the generation run is active', () => {
    expect(deriveItemStatus({ ...ready, contentId: null, runState: 'generating' })).toBe(
      'producing',
    );
    expect(deriveItemStatus({ ...ready, contentId: null, runState: 'outlining' })).toBe(
      'producing',
    );
  });

  it('is failed when the run stopped without producing content', () => {
    expect(deriveItemStatus({ ...ready, contentId: null, runState: 'paused' })).toBe('failed');
    expect(deriveItemStatus({ ...ready, contentId: null, runState: 'ended' })).toBe('failed');
    expect(deriveItemStatus({ ...ready, contentId: null, runState: 'completed' })).toBe('failed');
  });

  it('lets a queued redo outrank stale content', () => {
    expect(
      deriveItemStatus({
        ...ready,
        brief: '安装 IIS 并验证 200',
        productionRequestedAt: '2026-11-25T00:00:00.000Z',
      }),
    ).toBe('queued');
  });

  it('is ready again after the run completed and content was backfilled', () => {
    expect(deriveItemStatus({ ...ready, runState: 'completed', productionRequestedAt: null })).toBe(
      'ready',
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

  it('shows a dispatch failure without a run as failed', () => {
    expect(
      deriveItemStatus({
        contentId: null,
        brief: null,
        briefHash: null,
        latestRecJob: null,
        lastError: '素材不可用',
      }),
    ).toBe('failed');
  });

  it('keeps a queued item queued even when the last dispatch failed', () => {
    expect(
      deriveItemStatus({
        contentId: null,
        brief: null,
        briefHash: null,
        latestRecJob: null,
        productionRequestedAt: '2026-11-25T00:00:00.000Z',
        lastError: '素材不可用',
      }),
    ).toBe('queued');
  });

  it('ignores a stale error once the item has content', () => {
    expect(
      deriveItemStatus({
        contentId: 'content-1',
        brief: '需求',
        briefHash: hashBrief('需求'),
        latestRecJob: null,
        lastError: '旧错误',
      }),
    ).toBe('ready');
  });
});
