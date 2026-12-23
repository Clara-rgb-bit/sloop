export interface ApiMiddlewareContext {
  request: Request;
  next(): Promise<Response>;
}

export const API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

export function applyApiSecurityHeaders(response: Response): Response {
  const wrapped = new Response(response.body, response);
  for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
    if (!wrapped.headers.has(name)) {
      wrapped.headers.set(name, value);
    }
  }
  return wrapped;
}

export async function onRequest(
  context: ApiMiddlewareContext,
): Promise<Response> {
  const response = await context.next();
  return applyApiSecurityHeaders(response);
}
