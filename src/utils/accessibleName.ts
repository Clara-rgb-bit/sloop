/**
 * Shared accessible-naming helpers following WCAG 2.2 SC 2.5.3 (Label in Name)
 * and Sufficient Technique G208 (including exact visible label text at the start
 * of the accessible name).
 */

export function normalizeAccessibleText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Formats an accessible name that leads with the exact visible label text,
 * optionally followed by supplemental context. Prefer omitting `aria-label`
 * and using `aria-describedby` when visible DOM text is already sufficient.
 */
export function formatLabelInName(
  visibleLabel: string | Array<string | number | null | undefined | false>,
  extraContext?: string,
): string {
  const visible = Array.isArray(visibleLabel)
    ? normalizeAccessibleText(
        visibleLabel
          .filter(
            (part): part is string | number =>
              part !== null && part !== undefined && part !== false && String(part).trim().length > 0,
          )
          .map((part) => String(part))
          .join(' '),
      )
    : normalizeAccessibleText(visibleLabel);

  const extra = extraContext ? normalizeAccessibleText(extraContext) : '';
  if (!visible) return extra;
  if (!extra) return visible;
  return `${visible}，${extra}`;
}

/**
 * Checks WCAG 2.2 SC 2.5.3 Label in Name conformance:
 * the normalized accessible name must contain the normalized visible text
 * (case-insensitive, contiguous substring).
 */
export function matchesLabelInName(
  visibleText: string,
  accessibleName: string,
): boolean {
  const normVisible = normalizeAccessibleText(visibleText).toLowerCase();
  const normName = normalizeAccessibleText(accessibleName).toLowerCase();
  if (!normVisible) return normName.length > 0;
  return normName.includes(normVisible);
}
