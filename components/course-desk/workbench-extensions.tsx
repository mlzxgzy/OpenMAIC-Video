'use client';

import { LayoutList } from 'lucide-react';
import type { ReactNode } from 'react';

import { WorkbenchShellExtensionsProvider } from '@/lib/workbench/shell-extensions';

/**
 * 课程台的入口：把 `/courses` 注册成工作台左侧导航里的一项。
 *
 * 工作台外壳本身不认识课程台：它只认 `navItems` 这个扩展点。这里只加一条
 * 链接项（`href`），不改动外壳的其它行为，也不影响没有工作台的部署。
 */
export function CourseDeskWorkbenchExtensions({ children }: { children: ReactNode }) {
  return (
    <WorkbenchShellExtensionsProvider
      value={{
        navItems: [{ id: 'course-desk', label: '课程台', icon: LayoutList, href: '/courses' }],
      }}
    >
      {children}
    </WorkbenchShellExtensionsProvider>
  );
}
