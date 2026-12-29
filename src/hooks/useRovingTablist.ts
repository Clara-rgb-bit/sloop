import { useCallback, useRef, type KeyboardEvent } from 'react';

export interface UseRovingTablistOptions<T extends string> {
  /** Ordered list of tab IDs in the tablist. */
  tabIds: readonly T[];
  /** Currently active tab ID. */
  activeTabId: T | undefined;
  /** Callback invoked when arrow/Home/End navigation selects a tab. */
  onSelectTab: (tabId: T) => void;
}

export interface UseRovingTablistResult<T extends string> {
  /** Ref callback to attach to each `role="tab"` button. */
  registerTabRef: (tabId: T) => (el: HTMLButtonElement | null) => void;
  /** Returns `0` for the active tab (or first tab if none matches) and `-1` otherwise. */
  getTabIndex: (tabId: T) => 0 | -1;
  /** Keydown handler implementing APG horizontal roving-tabindex navigation. */
  handleTabKeyDown: (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => void;
}

/**
 * Shared WAI-ARIA Authoring Practices Guide (APG) roving-tabindex hook for
 * horizontal `role="tablist"` widgets (WCAG 2.2 SC 2.1.1, Techniques G202 & G90).
 *
 * Supports `ArrowRight`, `ArrowLeft`, `Home`, and `End` with automatic
 * activation and focus movement, while `Tab` exits the tablist in one stop.
 */
export function useRovingTablist<T extends string>({
  tabIds,
  activeTabId,
  onSelectTab,
}: UseRovingTablistOptions<T>): UseRovingTablistResult<T> {
  const tabRefs = useRef<Map<T, HTMLButtonElement>>(new Map());

  const registerTabRef = useCallback(
    (tabId: T) => (el: HTMLButtonElement | null) => {
      if (el) {
        tabRefs.current.set(tabId, el);
      } else {
        tabRefs.current.delete(tabId);
      }
    },
    [],
  );

  const getTabIndex = useCallback(
    (tabId: T): 0 | -1 => {
      if (activeTabId !== undefined) {
        return tabId === activeTabId ? 0 : -1;
      }
      return tabIds[0] === tabId ? 0 : -1;
    },
    [activeTabId, tabIds],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (tabIds.length <= 1) return;
      let nextIndex = currentIndex;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % tabIds.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + tabIds.length) % tabIds.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = tabIds.length - 1;
      } else {
        return;
      }
      event.preventDefault();
      const nextId = tabIds[nextIndex];
      if (nextId === undefined) return;
      onSelectTab(nextId);
      tabRefs.current.get(nextId)?.focus();
    },
    [tabIds, onSelectTab],
  );

  return {
    registerTabRef,
    getTabIndex,
    handleTabKeyDown,
  };
}
