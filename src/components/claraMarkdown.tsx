import { Fragment, type ReactNode } from 'react';
import { getScrollRegionProps } from '../utils/accessibleScrollRegion';

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g;

/**
 * Renders inline Markdown tokens (**bold**, *italic*, `code`) into pure React nodes
 * without any raw HTML parsing or dangerouslySetInnerHTML.
 */
function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE);
  const nodes: ReactNode[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    const key = `${keyPrefix}-i-${i}`;

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      nodes.push(<strong key={key}>{part.slice(2, -2)}</strong>);
    } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      nodes.push(
        <code key={key} className="clara-md-inline-code">
          {part.slice(1, -1)}
        </code>,
      );
    } else if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      nodes.push(<em key={key}>{part.slice(1, -1)}</em>);
    } else {
      nodes.push(<Fragment key={key}>{part}</Fragment>);
    }
  }

  return nodes;
}

function renderLinesWithBreaks(lines: string[], keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0) {
      out.push(<br key={`${keyPrefix}-br-${i}`} />);
    }
    out.push(
      <Fragment key={`${keyPrefix}-ln-${i}`}>
        {renderInlineMarkdown(lines[i], `${keyPrefix}-ln-${i}`)}
      </Fragment>,
    );
  }
  return out;
}

const UNORDERED_ITEM_RE = /^\s*(?:[-*•])\s+(.+)$/;
const ORDERED_ITEM_RE = /^\s*(\d+)\.\s+(.+)$/;
const HEADING_RE = /^\s*(#{1,3})\s+(.+)$/;

/**
 * Lightweight, XSS-safe Markdown renderer for Clara's chat replies.
 * Supports paragraphs, line breaks, bold, italic, inline code, bullet lists,
 * numbered lists, headings, and fenced code blocks using pure React elements.
 */
export function renderClaraMarkdown(content: string): ReactNode {
  if (!content) return null;

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let idx = 0;
  let blockSeq = 0;

  while (idx < lines.length) {
    const line = lines[idx];

    // Skip blank lines between blocks
    if (!line.trim()) {
      idx += 1;
      continue;
    }

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      idx += 1;
      while (idx < lines.length && !lines[idx].trim().startsWith('```')) {
        codeLines.push(lines[idx]);
        idx += 1;
      }
      if (idx < lines.length && lines[idx].trim().startsWith('```')) {
        idx += 1;
      }
      blocks.push(
        <pre
          key={`b-${blockSeq}`}
          {...getScrollRegionProps({
            className: 'clara-md-code-block',
            role: 'region',
            ariaLabel: '代码块',
          })}
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      blockSeq += 1;
      continue;
    }

    // Semantic heading (# -> h4, ## -> h5, ### -> h6 inside Clara's drawer)
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingContent = renderInlineMarkdown(
        headingMatch[2].trim(),
        `h-${blockSeq}`,
      );
      if (level === 1) {
        blocks.push(
          <h4 key={`b-${blockSeq}`} className="clara-md-heading">
            {headingContent}
          </h4>,
        );
      } else if (level === 2) {
        blocks.push(
          <h5 key={`b-${blockSeq}`} className="clara-md-heading">
            {headingContent}
          </h5>,
        );
      } else {
        blocks.push(
          <h6 key={`b-${blockSeq}`} className="clara-md-heading">
            {headingContent}
          </h6>,
        );
      }
      blockSeq += 1;
      idx += 1;
      continue;
    }

    // Unordered bullet list
    if (UNORDERED_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (idx < lines.length) {
        const match = lines[idx].match(UNORDERED_ITEM_RE);
        if (!match) break;
        items.push(match[1]);
        idx += 1;
      }
      blocks.push(
        <ul key={`b-${blockSeq}`} className="clara-md-list">
          {items.map((item, itemIdx) => (
            <li key={`ul-${blockSeq}-${itemIdx}`}>
              {renderInlineMarkdown(item, `ul-${blockSeq}-${itemIdx}`)}
            </li>
          ))}
        </ul>,
      );
      blockSeq += 1;
      continue;
    }

    // Ordered numbered list
    if (ORDERED_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (idx < lines.length) {
        const match = lines[idx].match(ORDERED_ITEM_RE);
        if (!match) break;
        items.push(match[2]);
        idx += 1;
      }
      blocks.push(
        <ol key={`b-${blockSeq}`} className="clara-md-list is-ordered">
          {items.map((item, itemIdx) => (
            <li key={`ol-${blockSeq}-${itemIdx}`}>
              {renderInlineMarkdown(item, `ol-${blockSeq}-${itemIdx}`)}
            </li>
          ))}
        </ol>,
      );
      blockSeq += 1;
      continue;
    }

    // Paragraph (contiguous non-empty lines that are not list/code/heading starts)
    const paraLines: string[] = [];
    while (idx < lines.length) {
      const cur = lines[idx];
      if (
        !cur.trim() ||
        cur.trim().startsWith('```') ||
        UNORDERED_ITEM_RE.test(cur) ||
        ORDERED_ITEM_RE.test(cur) ||
        HEADING_RE.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      idx += 1;
    }

    blocks.push(
      <p key={`b-${blockSeq}`} className="clara-md-p">
        {renderLinesWithBreaks(paraLines, `p-${blockSeq}`)}
      </p>,
    );
    blockSeq += 1;
  }

  return blocks;
}
