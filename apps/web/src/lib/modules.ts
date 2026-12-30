'use client';

import { createContext, useContext } from 'react';
import type { Area } from '@lupa/core';

export type NavKey = Exclude<Area, 'documents'> | 'modules';

/** All in-app shortcuts follow the same role and visibility filter as the sidebar. */
export function moduleVisibility(items: { key: NavKey; href: string }[]) {
  const keys = new Set(items.map((item) => item.key));
  const paths = new Set(items.map((item) => item.href));
  return {
    isVisible: (key: NavKey) => keys.has(key),
    canNavigate: (href: string) => {
      const path = href.split(/[?#]/, 1)[0];
      return paths.has(path) || items.some((item) => item.href !== '/' && path.startsWith(item.href + '/'));
    },
  };
}

export const ModuleVisibilityContext = createContext(moduleVisibility([]));
export const useModuleVisibility = () => useContext(ModuleVisibilityContext);
