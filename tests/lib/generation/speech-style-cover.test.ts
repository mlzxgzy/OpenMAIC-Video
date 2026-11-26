import { describe, expect, it } from 'vitest';
import { coverOpeningLine, stripOpeningGreeting } from '@/lib/server/generation/run/speech-style';

const line = (text: string, px: number, top: number) => ({
  type: 'text',
  top,
  content: `<p style="font-size:${px}px;text-align:center">${text}</p>`,
});

describe('coverOpeningLine', () => {
  it('优先带编号的本节标题（同字号也不误选章节行）', () => {
    const text = coverOpeningLine({
      elements: [
        line('Linux 系统管理 · 用户与权限（试点样章）', 18, 180),
        line('第2章 用户、权限与文件访问控制', 28, 230),
        line('2.1 用户与组管理', 28, 306),
      ],
    });
    expect(text).toBe(
      '这一节，我们做用户与组管理。跟着屏幕一步步来，做完你也能在自己的服务器上复现。',
    );
  });

  it('没有编号时取最靠下的一行', () => {
    const text = coverOpeningLine({
      elements: [line('Linux 系统管理', 20, 160), line('任务：搭建 DHCP 服务', 44, 320)],
    });
    expect(text).toContain('搭建 DHCP 服务');
  });

  it('兼容 canvas.elements 结构、没有文字时返回 null', () => {
    expect(
      coverOpeningLine({ canvas: { elements: [line('2.3 sudo 与 PAM', 56, 300)] } }),
    ).toContain('sudo 与 PAM');
    expect(coverOpeningLine({ elements: [] })).toBeNull();
  });
});

describe('stripOpeningGreeting', () => {
  it('去掉「欢迎来到 xxx 课程」式开场', () => {
    expect(stripOpeningGreeting('欢迎来到 Linux 系统管理课程。今天做用户管理。')).toBe(
      '今天做用户管理。',
    );
  });
  it('不误删正常句子', () => {
    const text = '各位好习惯要从第一次登录就养成。';
    expect(stripOpeningGreeting(text)).toBe(text);
  });
});
