import type { MouseEvent } from 'react';

/**
 * Updates CSS custom properties (--spotlight-x, --spotlight-y) directly on the
 * hovered element without triggering React re-renders.
 */
export function handleSpotlightMouseMove<T extends HTMLElement>(
  event: MouseEvent<T>,
): void {
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  event.currentTarget.style.setProperty('--spotlight-x', `${x}px`);
  event.currentTarget.style.setProperty('--spotlight-y', `${y}px`);
}
