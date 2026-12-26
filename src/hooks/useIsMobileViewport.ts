import { useEffect, useState } from 'react';

export const MOBILE_VIEWPORT_MEDIA_QUERY = '(max-width: 768px)';

function getInitialMobileMatch(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_VIEWPORT_MEDIA_QUERY).matches;
}

/**
 * Tracks whether the viewport matches the mobile breakpoint (`<= 768px`).
 * Safely defaults to `false` in SSR and non-matching jsdom test environments.
 */
export function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(getInitialMobileMatch);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(MOBILE_VIEWPORT_MEDIA_QUERY);
    setIsMobile(mql.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(onChange);
      return () => mql.removeListener(onChange);
    }
    return undefined;
  }, []);

  return isMobile;
}
