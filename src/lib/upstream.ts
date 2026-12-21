/**
 * Polymarket's public APIs, and the one way this app's server calls them. Server-only: imported
 * by the API routes and `*.server.ts` modules, never by client components.
 */
export const GAMMA_API = "https://gamma-api.polymarket.com";
export const CLOB_API = "https://clob.polymarket.com";
export const DATA_API = "https://data-api.polymarket.com";

const UPSTREAM_TIMEOUT_MS = 8000;

/**
 * Fetch one of Polymarket's APIs with a timeout (combined with any `signal` the caller passes).
 * A non-2xx answer is logged with its status and the start of its body before it is returned, so
 * a retired or changed endpoint shows up in the server logs as itself. (The old CLOB
 * price-history endpoint answered `410` "retired" with a pointer to its replacement while the app
 * reported only "upstream_unavailable".) Network errors and timeouts are thrown, as with `fetch`.
 */
export async function fetchUpstream(url: string | URL, init: RequestInit = {}): Promise<Response> {
  const timeout = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const res = await fetch(url, { ...init, signal });
  if (!res.ok) {
    const body = await res
      .clone()
      .text()
      .catch(() => "");
    const { host, pathname } = new URL(url);
    console.warn(`[upstream] ${res.status} from ${host}${pathname}: ${body.slice(0, 300)}`);
  }
  return res;
}
