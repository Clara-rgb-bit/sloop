import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import globalCssRaw from '../styles/global.css?raw';
import virtualOfficeCssRaw from '../styles/virtualOfficeStage.css?raw';

function mockMobileMatchMedia(matches: boolean) {
  const original = window.matchMedia;
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 768px)' ? matches : false,
    media: query,
    onchange: null,
    addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    addListener: (cb: (e: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeListener: (cb: (e: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    dispatchEvent: () => false,
  }));
  return () => {
    window.matchMedia = original;
  };
}

async function renderApp() {
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(<App />);
  });
  return result;
}

describe('Compact mobile header & collapsible telemetry drawer (<= 768px)', () => {
  let restoreMatchMedia: (() => void) | null = null;

  afterEach(() => {
    restoreMatchMedia?.();
    restoreMatchMedia = null;
  });

  it('collapses secondary hero metadata on mobile, toggles telemetry drawer with aria-expanded/aria-controls, and restores focus on Escape', async () => {
    restoreMatchMedia = mockMobileMatchMedia(true);
    const user = userEvent.setup();
    await renderApp();

    // Compact header toggle button is mounted with proper ARIA attributes and collapsed by default
    const toggleBtn = screen.getByTestId('mobile-telemetry-toggle');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(toggleBtn).toHaveAttribute('aria-controls', 'office-mobile-telemetry-drawer');

    const drawer = screen.getByTestId('mobile-telemetry-drawer');
    expect(drawer).toHaveAttribute('id', 'office-mobile-telemetry-drawer');
    expect(drawer).toHaveAttribute('data-open', 'false');
    expect(drawer).toHaveAttribute('hidden');

    // Compact sync dot and active phase badge are present in the compact header
    expect(screen.getByTestId('mobile-sync-dot')).toBeInTheDocument();
    expect(screen.getByTestId('hub-active-badge')).toBeInTheDocument();

    // Expand the collapsible telemetry drawer
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(drawer).toHaveAttribute('data-open', 'true');
    expect(drawer).not.toHaveAttribute('hidden');

    // All required telemetry, sync, commit, patrol, and control hooks are mounted inside the drawer without duplication
    expect(within(drawer).getByTestId('github-data-source-badge')).toBeInTheDocument();
    expect(within(drawer).getByTestId('github-refresh-btn')).toBeInTheDocument();
    expect(within(drawer).getByTestId('workflow-drive-mode')).toBeInTheDocument();
    expect(within(drawer).getByTestId('office-sound-toggle')).toBeInTheDocument();
    expect(within(drawer).getByTestId('office-motion-toggle')).toBeInTheDocument();
    expect(within(drawer).getByTestId('office-roster-toggle')).toBeInTheDocument();
    expect(within(drawer).getByTestId('office-shortcuts-toggle')).toBeInTheDocument();
    expect(within(drawer).getByTestId('office-replay-toggle')).toBeInTheDocument();
    expect(within(drawer).getByTestId('clara-patrol-indicator')).toBeInTheDocument();

    // Focus a control inside the drawer, then press Escape to close and restore focus to toggle button
    const soundBtn = within(drawer).getByTestId('office-sound-toggle');
    soundBtn.focus();
    expect(document.activeElement).toBe(soundBtn);

    await user.keyboard('{Escape}');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(drawer).toHaveAttribute('data-open', 'false');
    expect(drawer).toHaveAttribute('hidden');
    expect(document.activeElement).toBe(toggleBtn);
  });

  it('preserves desktop (> 768px) layout without collapsing hero bar or hiding office-live-bar', async () => {
    restoreMatchMedia = mockMobileMatchMedia(false);
    await renderApp();

    // Desktop renders hero metadata outside the drawer and keeps telemetry drawer unhidden
    expect(screen.getByTestId('github-data-source-badge')).toBeInTheDocument();
    expect(screen.getByTestId('github-refresh-btn')).toBeInTheDocument();
    const drawer = screen.getByTestId('mobile-telemetry-drawer');
    expect(drawer).not.toHaveAttribute('hidden');
    expect(within(drawer).queryByTestId('mobile-drawer-hero-meta')).not.toBeInTheDocument();
  });

  it('enforces @media (max-width: 768px) vertical budget, single top HUD row, expanded stage height, and reduced-motion rules in CSS', () => {
    // global.css collapses hero chips and hub-header secondary badges under @media (max-width: 768px)
    const globalMobileIdx = globalCssRaw.indexOf('@media (max-width: 768px)');
    expect(globalMobileIdx).toBeGreaterThan(-1);
    const globalMobileSlice = globalCssRaw.slice(globalMobileIdx, globalMobileIdx + 2200);
    expect(globalMobileSlice).toContain('.showcase-hero-bar .repo-context-pill');
    expect(globalMobileSlice).toContain('.office-eyebrow-inline');
    expect(globalMobileSlice).toContain('.office-member-pill');
    expect(globalMobileSlice).toContain('.office-latency-pill');
    expect(globalMobileSlice).toContain('.mobile-telemetry-toggle-btn');

    // virtualOfficeStage.css expands mobile 3D stage height to clamp(524px, 64vh, 620px),
    // keeps desktop .office-telemetry-drawer transparent (display: contents),
    // hides second-row .room-handoff-artifact on mobile, and disables animation under reduced motion.
    expect(virtualOfficeCssRaw).toContain('.office-telemetry-drawer {\n  display: contents;\n}');
    const stageMobileIdx = virtualOfficeCssRaw.indexOf('@media (max-width: 768px)');
    expect(stageMobileIdx).toBeGreaterThan(-1);
    const stageMobileSlice = virtualOfficeCssRaw.slice(stageMobileIdx);
    expect(stageMobileSlice).toContain('height: clamp(524px, 64vh, 620px);');
    expect(stageMobileSlice).toContain('min-height: 524px;');
    expect(stageMobileSlice).toMatch(
      /\.virtual-office-stage\.is-webgl-3d\s+\.room-handoff-artifact\s*\{\s*display:\s*none;\s*\}/,
    );
    expect(stageMobileSlice).toContain('@media (prefers-reduced-motion: reduce)');
    expect(stageMobileSlice).toContain('.office-telemetry-drawer.is-open');
  });

  it('renders .ghost-pill-btn alongside title when a character is selected and enforces mobile header wrap and title ellipsis rules', async () => {
    restoreMatchMedia = mockMobileMatchMedia(true);
    const user = userEvent.setup();
    await renderApp();

    // Select Clara from the roster so selectedLoopId !== 'ALL' and .ghost-pill-btn appears
    const claraBtn = screen.getByTestId('hub-roster-item-001');
    await user.click(claraBtn);

    const hubCard = document.getElementById('orchestration-hub');
    expect(hubCard).not.toBeNull();
    const header = hubCard!.querySelector('.office-hub-header');
    expect(header).not.toBeNull();
    expect(header!.querySelector('.bento-title')).not.toBeNull();
    const resetPill = header!.querySelector('.ghost-pill-btn');
    expect(resetPill).not.toBeNull();
    expect(resetPill).toHaveTextContent(/显示全部/);

    // Verify mobile CSS wraps header/actions, clips title overflow, and keeps touch target height
    const globalMobileIdx = globalCssRaw.indexOf('@media (max-width: 768px)');
    expect(globalMobileIdx).toBeGreaterThan(-1);
    const globalMobileSlice = globalCssRaw.slice(globalMobileIdx, globalMobileIdx + 2400);
    expect(globalMobileSlice).toMatch(/\.office-hub-header\s*\{[^}]*flex-wrap:\s*wrap;/);
    expect(globalMobileSlice).toMatch(
      /\.office-hub-header\s+\.bento-title\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*max-width:\s*100%;/,
    );
    expect(globalMobileSlice).toMatch(
      /\.office-hub-header\s+\.bento-header-actions\s*\{[^}]*flex-wrap:\s*wrap;[^}]*max-width:\s*100%;/,
    );
    expect(globalMobileSlice).toMatch(
      /\.office-hub-header\s+\.ghost-pill-btn\s*\{[^}]*min-height:\s*var\(--a11y-target-min\);/,
    );
  });
});
