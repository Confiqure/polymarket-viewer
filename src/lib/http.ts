/**
 * Headers for one of this app's API answers: the CDN may serve it for `sMaxAge` seconds, then a
 * stale copy for `staleWhileRevalidate` more while it fetches a fresh one.
 */
export function cacheHeaders(sMaxAge: number, staleWhileRevalidate: number): HeadersInit {
  return { "Cache-Control": `public, s-maxage=${sMaxAge}, stale-while-revalidate=${staleWhileRevalidate}` };
}
