import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  );
  return candidates.filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('tabindex') === '-1' || el.tabIndex < 0) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest('[inert]')) return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    return true;
  });
}

export interface UseOverlayFocusOptions {
  isOpen: boolean;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  mode: 'modal' | 'non-modal';
  onClose?: () => void;
  fallbackFocusSelector?: string;
}

/**
 * Shared zero-dependency focus management hook for modal dialogs and non-modal
 * drawers/popovers (WCAG 2.2 SC 2.4.3, 2.4.11, 2.1.2).
 *
 * - Modal mode: records prior focus on open, focuses initial target or first
 *   focusable descendant, traps Tab/Shift+Tab dynamically across focusable
 *   descendants, closes on Escape, and restores focus on close (with safe fallback).
 * - Non-modal mode: records prior focus on open, focuses initial target (e.g.
 *   panel close button), and restores focus on close without trapping background.
 */
export function useOverlayFocus({
  isOpen,
  containerRef,
  initialFocusRef,
  mode,
  onClose,
  fallbackFocusSelector = '#main-content',
}: UseOverlayFocusOptions): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus entry on open & focus restoration on close
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) {
        previousFocusRef.current = active;
      } else {
        previousFocusRef.current = null;
      }

      const container = containerRef.current;
      const target = initialFocusRef?.current;
      if (target && target.isConnected) {
        target.focus();
      } else if (container) {
        const focusables = getFocusableElements(container);
        if (focusables.length > 0) {
          focusables[0].focus();
        } else {
          container.focus();
        }
      }
    } else if (!isOpen && wasOpenRef.current) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;

      // Do not steal focus if another modal dialog is now open
      const anotherModalOpen = Boolean(
        document.querySelector('[role="dialog"][aria-modal="true"]'),
      );
      if (!anotherModalOpen) {
        if (prev && prev.isConnected && !prev.closest('[inert]')) {
          prev.focus();
        } else {
          const fallback = document.querySelector<HTMLElement>(
            fallbackFocusSelector,
          );
          fallback?.focus();
        }
      }
    }

    wasOpenRef.current = isOpen;
  }, [isOpen, containerRef, initialFocusRef, fallbackFocusSelector]);

  // Restore focus if the component unmounts while still open
  useEffect(() => {
    return () => {
      if (!wasOpenRef.current) return;
      wasOpenRef.current = false;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      const anotherModalOpen = Boolean(
        document.querySelector('[role="dialog"][aria-modal="true"]'),
      );
      if (anotherModalOpen) return;
      if (prev && prev.isConnected && !prev.closest('[inert]')) {
        prev.focus();
      } else {
        const fallback = document.querySelector<HTMLElement>(
          fallbackFocusSelector,
        );
        fallback?.focus();
      }
    };
  }, [fallbackFocusSelector]);

  // Modal keyboard trap (Tab / Shift+Tab) & Escape dismissal
  useEffect(() => {
    if (!isOpen || mode !== 'modal') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (onCloseRef.current) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab') return;

      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const activeIndex =
        active instanceof HTMLElement ? focusables.indexOf(active) : -1;

      if (activeIndex === -1) {
        if (!active || !container.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
          return;
        }

        if (event.shiftKey) {
          const precedesFirst =
            active === container ||
            Boolean(
              active.compareDocumentPosition(first) &
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
          if (precedesFirst) {
            event.preventDefault();
            last.focus();
          }
        } else {
          const followsLast = Boolean(
            last.compareDocumentPosition(active) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          );
          if (followsLast) {
            event.preventDefault();
            first.focus();
          }
        }
        return;
      }

      if (event.shiftKey) {
        if (active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, mode, containerRef]);
}
