import type { AriaRole } from 'react';

export const ACCESSIBLE_SCROLL_REGION_CLASS = 'accessible-scroll-region';

export interface ScrollRegionPropsOptions {
  /** Base className(s) on the scrollable container. */
  className?: string;
  /** Concise accessible name for the scrollable container. */
  ariaLabel?: string;
  /**
   * Optional explicit ARIA role.
   * Omit on native list elements (`<ol>`, `<ul>`) so native list semantics
   * and screen-reader item counts are preserved.
   */
  role?: AriaRole;
}

export interface ScrollRegionProps {
  tabIndex: 0;
  className: string;
  role?: AriaRole;
  'aria-label'?: string;
}

/**
 * Standardizes keyboard-scrollable overflow containers per WCAG 2.2 SC 2.1.1
 * (Technique G202) and SC 2.4.7 (Technique G195 / C15).
 *
 * Supplies deterministic `tabIndex={0}`, the shared `.accessible-scroll-region`
 * `:focus-visible` ring class, and optional `role`/`aria-label` without
 * overwriting native list or live-region semantics.
 */
export function getScrollRegionProps({
  className,
  ariaLabel,
  role,
}: ScrollRegionPropsOptions = {}): ScrollRegionProps {
  const mergedClassName = className
    ? `${className} ${ACCESSIBLE_SCROLL_REGION_CLASS}`
    : ACCESSIBLE_SCROLL_REGION_CLASS;

  return {
    tabIndex: 0,
    className: mergedClassName,
    ...(role ? { role } : {}),
    ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
  };
}
