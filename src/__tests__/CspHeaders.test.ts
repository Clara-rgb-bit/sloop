import { describe, expect, it } from 'vitest';
import headersRaw from '../../public/_headers?raw';
import indexHtmlRaw from '../../index.html?raw';

/**
 * Parses Cloudflare Pages `public/_headers` into a map of path pattern -> lowercase header name -> value.
 */
function parseHeadersByPath(rawHeaders: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>();
  let currentPath: string | null = null;

  for (const line of rawHeaders.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (!/^\s/.test(line)) {
      currentPath = trimmed;
      if (!blocks.has(currentPath)) {
        blocks.set(currentPath, new Map<string, string>());
      }
      continue;
    }

    if (currentPath) {
      const colonIndex = trimmed.indexOf(':');
      if (colonIndex > 0) {
        const name = trimmed.slice(0, colonIndex).trim().toLowerCase();
        const value = trimmed.slice(colonIndex + 1).trim();
        blocks.get(currentPath)!.set(name, value);
      }
    }
  }

  return blocks;
}

/**
 * Extracts the Content-Security-Policy header value from the `/*` rule in Cloudflare Pages' `public/_headers`
 * and parses it into a map of directive name -> whitespace-separated source tokens.
 */
function parseRootCspDirectives(rawHeaders: string): Map<string, Set<string>> {
  const blocks = parseHeadersByPath(rawHeaders);
  const cspValue = blocks.get('/*')?.get('content-security-policy') ?? null;

  expect(
    cspValue,
    'Expected a Content-Security-Policy header under /* in public/_headers',
  ).toBeTruthy();

  const directives = new Map<string, Set<string>>();
  for (const segment of cspValue!.split(';')) {
    const parts = segment.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) continue;
    const [directive, ...tokens] = parts;
    directives.set(directive.toLowerCase(), new Set(tokens));
  }
  return directives;
}

describe('Cloudflare Pages public/_headers CSP & caching regression checks', () => {
  const blocks = parseHeadersByPath(headersRaw);
  const directives = parseRootCspDirectives(headersRaw);

  it('allows blob: and data: in connect-src so THREE.ImageBitmapLoader can decode embedded GLB textures', () => {
    const connectSrc = directives.get('connect-src');
    expect(connectSrc).toBeDefined();
    expect(connectSrc).toContain("'self'");
    expect(connectSrc).toContain('https://api.github.com');
    expect(connectSrc).toContain('blob:');
    expect(connectSrc).toContain('data:');
  });

  it('allows browser-local BYOK HTTPS and localhost endpoints in connect-src while keeping other CSP directives strict', () => {
    const connectSrc = directives.get('connect-src');
    expect(connectSrc).toBeDefined();
    expect(connectSrc).toContain('https:');
    expect(connectSrc).toContain('http://localhost:*');
    expect(connectSrc).toContain('http://127.0.0.1:*');
    expect(connectSrc).not.toContain('*');

    expect(directives.get('default-src')).toEqual(new Set(["'self'"]));
    expect(directives.get('frame-ancestors')).toEqual(new Set(["'none'"]));
    expect(directives.get('base-uri')).toEqual(new Set(["'self'"]));
    expect(directives.get('form-action')).toEqual(new Set(["'self'"]));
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

  it('sets immutable 1-year Cache-Control on /assets/* and omits Cache-Control on /* so index.html revalidates', () => {
    const assetsHeaders = blocks.get('/assets/*');
    expect(assetsHeaders).toBeDefined();
    expect(assetsHeaders?.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );

    const rootHeaders = blocks.get('/*');
    expect(rootHeaders).toBeDefined();
    expect(rootHeaders?.has('cache-control')).toBe(false);
  });

  it('sets immutable 1-year Cache-Control on content-hashed /models/* and revalidating headers on /workflow-state.json', () => {
    const modelsHeaders = blocks.get('/models/*');
    expect(modelsHeaders).toBeDefined();
    expect(modelsHeaders?.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );

    const workflowHeaders = blocks.get('/workflow-state.json');
    expect(workflowHeaders).toBeDefined();
    expect(workflowHeaders?.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate',
    );
  });

  it('removes the obsolete unhashed /draco/* cache block', () => {
    expect(blocks.has('/draco/*')).toBe(false);
  });

  it('self-hosts fonts without Google Fonts origins in CSP or render-blocking links in index.html', () => {
    const styleSrc = directives.get('style-src');
    const fontSrc = directives.get('font-src');
    expect(styleSrc).toBeDefined();
    expect(fontSrc).toBeDefined();
    expect(styleSrc).not.toContain('https://fonts.googleapis.com');
    expect(fontSrc).not.toContain('https://fonts.gstatic.com');
    expect(fontSrc).toContain("'self'");

    expect(indexHtmlRaw).not.toContain('fonts.googleapis.com');
    expect(indexHtmlRaw).not.toContain('fonts.gstatic.com');
    expect(indexHtmlRaw).not.toMatch(/\bonload\s*=/i);
  });
});
