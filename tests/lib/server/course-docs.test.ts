import { describe, expect, it } from 'vitest';

import {
  docMimeType,
  isInlineDoc,
  isSafeDocFileName,
  sanitizeDocFileName,
} from '@/lib/server/course-docs';

describe('sanitizeDocFileName', () => {
  it('保留中文名并规范扩展名', () => {
    expect(sanitizeDocFileName('2-用户权限与文件访问控制-培训手册.pdf')).toBe(
      '2-用户权限与文件访问控制-培训手册.pdf',
    );
  });

  it('去掉路径与非法字符', () => {
    expect(sanitizeDocFileName('../../etc/passwd.docx')).toBe('passwd.docx');
    expect(sanitizeDocFileName('a<b>:c.xlsx')).toBe('a-b--c.xlsx');
  });

  it('拒绝白名单之外的扩展名与空名', () => {
    expect(sanitizeDocFileName('run.exe')).toBeNull();
    expect(sanitizeDocFileName('.pdf')).toBeNull();
    expect(sanitizeDocFileName('')).toBeNull();
  });
});

describe('isSafeDocFileName', () => {
  it('只接受清洗后原样返回的名字', () => {
    expect(isSafeDocFileName('任务书.docx')).toBe(true);
    expect(isSafeDocFileName('../任务书.docx')).toBe(false);
    expect(isSafeDocFileName('任务书.exe')).toBe(false);
  });
});

describe('docMimeType / isInlineDoc', () => {
  it('按扩展名给出类型与预览策略', () => {
    expect(docMimeType('手册.pdf')).toBe('application/pdf');
    expect(docMimeType('题库.xlsx')).toContain('spreadsheetml');
    expect(isInlineDoc('手册.pdf')).toBe(true);
    expect(isInlineDoc('手册.docx')).toBe(false);
  });
});
