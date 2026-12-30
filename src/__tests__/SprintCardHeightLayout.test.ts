import { describe, expect, it } from 'vitest';
import globalCssRaw from '../styles/global.css?raw';

describe('Active Sprint & Live PR Bento card height caps', () => {
  it('caps .sprint-task-list with a responsive desktop/tablet max-height and internal scrolling', () => {
    const sprintListRule = globalCssRaw.match(
      /(?:^|\n)\.sprint-task-list\s*\{([^}]*)\}/,
    );
    expect(sprintListRule, 'Expected base .sprint-task-list rule').not.toBeNull();
    const body = sprintListRule![1];
    expect(body).toContain('max-height: clamp(320px, 44vh, 420px);');
    expect(body).toContain('overflow-y: auto;');
    expect(body).toContain('min-height: 0;');
  });

  it('caps side-by-side desktop .bento-cell-pr and .bento-cell-sprint cleanly without stretching', () => {
    const desktopMediaBlock = globalCssRaw.match(
      /@media\s*\(min-width:\s*1121px\)\s*\{([\s\S]*?)\n\}/,
    );
    expect(
      desktopMediaBlock,
      'Expected @media (min-width: 1121px) block coordinating side-by-side Bento card heights',
    ).not.toBeNull();
    const block = desktopMediaBlock![1];
    expect(block).toMatch(
      /\.bento-cell-pr,\s*\.bento-cell-sprint\s*\{[^}]*max-height:\s*clamp\(680px,\s*78vh,\s*760px\);/,
    );
    expect(block).toContain('.bento-cell-sprint .sprint-task-list');
    expect(block).toContain('.bento-cell-pr .terminal-diff-body');
    expect(block).toContain('overflow-y: auto;');
  });

  it('tightens mobile (@media max-width: 720px) .sprint-task-list max-height to 320px', () => {
    const mobileBlockIndex = globalCssRaw.indexOf('@media (max-width: 720px)');
    expect(mobileBlockIndex).toBeGreaterThan(-1);
    const mobileSlice = globalCssRaw.slice(mobileBlockIndex, mobileBlockIndex + 2500);
    expect(mobileSlice).toMatch(/\.sprint-task-list\s*\{\s*max-height:\s*320px;\s*\}/);
    expect(mobileSlice).not.toMatch(/\.sprint-task-list\s*\{\s*max-height:\s*440px;\s*\}/);
  });

  it('aligns wrapped .sprint-toolbar-right controls flush left instead of justify-content: flex-end', () => {
    const toolbarRightRule = globalCssRaw.match(
      /(?:^|\n)\.sprint-toolbar-right\s*\{([^}]*)\}/,
    );
    expect(toolbarRightRule, 'Expected base .sprint-toolbar-right rule').not.toBeNull();
    const body = toolbarRightRule![1];
    expect(body).not.toContain('justify-content: flex-end');
    expect(body).toMatch(/justify-content:\s*(?:space-between|flex-start);/);
  });
});
