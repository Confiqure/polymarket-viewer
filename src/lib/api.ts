import type { z } from "zod";

// How long the browser waits on this app's own API (a caller's own `signal` can end it sooner).
const API_TIMEOUT_MS = 10_000;

/**
 * Call this app's own API from the browser and parse the answer with `schema`: the client-side
 * twin of `fetchUpstream`. A refusal throws with the route's own `error` text when it gave one,
 * and an answer in a shape the page does not expect throws too, so a caller never draws from it.
 */
export async function fetchApi<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
  const timeout = AbortSignal.timeout(API_TIMEOUT_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const res = await fetch(path, { ...init, signal });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (body as { error?: unknown } | null)?.error;
    throw new Error(typeof error === "string" && error.trim() ? error : `Request failed (${res.status})`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new Error(`Received an unexpected response from ${path.split("?")[0]}`);
  return parsed.data;
}
