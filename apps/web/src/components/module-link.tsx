'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { useModuleVisibility } from '@/lib/modules';

type Props = Omit<ComponentProps<typeof Link>, 'href'> & {
  href: string;
  block?: boolean;
  staticClassName?: string;
};

/** Keep record labels readable when their destination is absent from the menu.
 * Standalone calls to action should be omitted instead of using this fallback. */
export function ModuleLink({ href, block, staticClassName, children, ...props }: Props) {
  const { canNavigate } = useModuleVisibility();
  if (canNavigate(href)) return <Link href={href} {...props}>{children}</Link>;
  const Tag = block ? 'div' : 'span';
  return <Tag className={staticClassName} style={props.style}>{children}</Tag>;
}
