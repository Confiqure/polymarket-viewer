import {
  HISTORY_WINDOWS,
  HistoryPageSchema,
  nextCursor,
  toPricePoints,
  withRecentTail,
  type HistorySpec,
  type HistoryWindow,
} from "./history";
import type { PricePoint } from "./types";
import { DATA_API, fetchUpstream } from "./upstream";

/**
 * Price history comes from Polymarket's data API, which replaced the CLOB's `/prices-history`
 * (now `410 Gone`). It takes `token_id`, `interval`, `bucket_seconds` and `cursor`, and answers
 * `{ data: [{ timestamp, price, resolution_seconds }], pagination }`: timestamps in seconds,
 * oldest first, the latest tick as the last row.
 */
const HISTORY_URL = `${DATA_API}/v2/prices-history`;

/**
 * The coarse windows' newest buckets lag: on 2026-12-21 the week window's last full bucket was
 * about 15 minutes old and the month window's 75 to 90, while minute buckets were current. So the
 * week and month backfills end with the last six hours at one-minute resolution.
 */
const RECENT_TAIL: HistorySpec = { interval: "6h", bucketSeconds: 60 }; // 360 rows

// Every window fits one page today; the cap only bounds a future answer that pages.
const MAX_PAGES = 3;

/** Why a history could not be read: the upstream's status, or a shape this app does not know. */
export class HistoryError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** One token's history for one spec, following the cursor. Throws HistoryError or a fetch error. */
async function fetchHistorySeries(tokenId: string, spec: HistorySpec): Promise<PricePoint[]> {
  const points: PricePoint[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(HISTORY_URL);
    url.searchParams.set("token_id", tokenId);
    url.searchParams.set("interval", spec.interval);
    url.searchParams.set("bucket_seconds", String(spec.bucketSeconds));
    if (cursor) url.searchParams.set("cursor", cursor);

    const res = await fetchUpstream(url, { cache: "no-store" });
    if (!res.ok) throw new HistoryError(`upstream_${res.status}`);
    const parsed = HistoryPageSchema.safeParse(await res.json());
    if (!parsed.success) {
      console.warn("[history] unexpected upstream shape:", parsed.error.issues.slice(0, 3));
      throw new HistoryError("upstream_shape");
    }
    points.push(...toPricePoints(parsed.data));
    cursor = nextCursor(parsed.data);
    if (!cursor) return points;
  }
  console.warn(`[history] stopped after ${MAX_PAGES} pages for ${spec.interval}; the rest is left out`);
  return points;
}

/** The chart's backfill for a window: the window itself, ending in the recent tail unless it is a day. */
export async function fetchBackfill(tokenId: string, historyWindow: HistoryWindow): Promise<PricePoint[]> {
  if (historyWindow === "day") return fetchHistorySeries(tokenId, HISTORY_WINDOWS.day);
  const [coarse, fine] = await Promise.all([
    fetchHistorySeries(tokenId, HISTORY_WINDOWS[historyWindow]),
    // The tail only sharpens the newest candles: without it the coarse window still draws.
    fetchHistorySeries(tokenId, RECENT_TAIL).catch((e: unknown) => {
      console.warn("[history] recent tail unavailable:", e instanceof Error ? e.message : e);
      return [];
    }),
  ]);
  return withRecentTail(coarse, fine);
}
