import { describe, expect, it } from 'vitest';
import { stripOpeningGreeting } from '@/lib/server/generation/run/speech-style';

describe('stripOpeningGreeting', () => {
  it('drops a leading 各位同学好', () => {
    expect(stripOpeningGreeting('各位同学好，今天我们在 Debian 12 上建账号。')).toBe(
      '今天我们在 Debian 12 上建账号。',
    );
  });

  it('drops 大家好 with a full stop', () => {
    expect(stripOpeningGreeting('大家好。先看这一行报错。')).toBe('先看这一行报错。');
  });

  it('drops a greeting followed by a self introduction', () => {
    expect(
      stripOpeningGreeting('各位同学好，我是李老师。今天我们在 Debian 12 上建一个受限账号。'),
    ).toBe('今天我们在 Debian 12 上建一个受限账号。');
  });

  it('drops a self introduction on its own', () => {
    expect(stripOpeningGreeting('我是李老师。这一行报错来自 UID 冲突。')).toBe(
      '这一行报错来自 UID 冲突。',
    );
  });

  it('keeps text that only looks similar', () => {
    const text = '各位好习惯要从现在改起。';
    expect(stripOpeningGreeting(text)).toBe(text);
  });

  it('keeps a greeting-only line instead of returning an empty string', () => {
    expect(stripOpeningGreeting('各位好')).toBe('各位好');
  });
});
