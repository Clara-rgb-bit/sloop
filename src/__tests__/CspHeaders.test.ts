import { describe, expect, it } from 'vitest';
import headersRaw from '../../public/_headers?raw';

/**
 * Extracts the Content-Security-Policy header value from the `/*` rule in Cloudflare Pages' `public/_headers`
 * and parses it into a map of directive name -> whitespace-separated source tokens.
 */
function parseRootCspDirectives(rawHeaders: string): Map<string, Set<string>> {
  const lines = rawHeaders.split(/\r?\n/);
  let inRootBlock = false;
  let cspValue: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // A non-indented line starts a new path block (e.g. `/*`, `/models/*`)
    if (!/^\s/.test(line)) {
      inRootBlock = trimmed === '/*';
      continue;
    }

    if (inRootBlock) {
      const match = /^Content-Security-Policy\s*:\s*(.+)$/i.exec(trimmed);
      if (match) {
        cspValue = match[1].trim();
        break;
      }
    }
  }

  expect(cspValue, 'Expected a Content-Security-Policy header under /* in public/_headers').toBeTruthy();

  const directives = new Map<string, Set<string>>();
  for (const segment of cspValue!.split(';')) {
    const parts = segment.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) continue;
    const [directive, ...tokens] = parts;
    directives.set(directive.toLowerCase(), new Set(tokens));
  }
  return directives;
}

describe('Cloudflare Pages public/_headers CSP regression checks', () => {
  const directives = parseRootCspDirectives(headersRaw);

  it('allows blob: and data: in connect-src so THREE.ImageBitmapLoader can decode embedded VRM/GLB textures', () => {
    const connectSrc = directives.get('connect-src');
    expect(connectSrc).toBeDefined();
    expect(connectSrc).toContain("'self'");
    expect(connectSrc).toContain('https://api.github.com');
    expect(connectSrc).toContain('blob:');
    expect(connectSrc).toContain('data:');
  });

  it('allows data: and blob: in img-src for embedded textures and data-URI fallbacks', () => {
    const imgSrc = directives.get('img-src');
    expect(imgSrc).toBeDefined();
    expect(imgSrc).toContain("'self'");
    expect(imgSrc).toContain('data:');
    expect(imgSrc).toContain('blob:');
  });

  it('allows self and blob: in worker-src for Draco WASM decoder workers', () => {
    const workerSrc = directives.get('worker-src');
    expect(workerSrc).toBeDefined();
    expect(workerSrc).toContain("'self'");
    expect(workerSrc).toContain('blob:');
  });

  it("allows 'wasm-unsafe-eval' in script-src for Draco WASM compilation", () => {
    const scriptSrc = directives.get('script-src');
    expect(scriptSrc).toBeDefined();
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).toContain("'wasm-unsafe-eval'");
  });
});
