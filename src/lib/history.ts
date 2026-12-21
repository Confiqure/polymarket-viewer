import { z } from "zod";
import { PricePointSchema, type PricePoint } from "./types";
import type { TF } from "./timeframes";

// What the page and the `/api/history` route share. The fetching itself is server-only and
// lives in history.server.ts, so it never ships to the browser.

/** A window as Polymarket's history API takes it: how far back, and the bucket size. */
export type HistorySpec = { interval: "6h" | "1d" | "1w" | "1m"; bucketSeconds: number };

/**
 * The backfill windows the page asks for. Each stays well under the API's 10,000-row page, and
 * each bucket divides every timeframe that uses it, so a candle is built from whole buckets.
 */
export const HISTORY_WINDOWS = {
  day: { interval: "1d", bucketSeconds: 60 }, // 1,440 rows
  week: { interval: "1w", bucketSeconds: 300 }, // 2,016 rows
  month: { interval: "1m", bucketSeconds: 1800 }, // about 1,440 rows
} as const satisfies Record<string, HistorySpec>;

export type HistoryWindow = keyof typeof HISTORY_WINDOWS;

export const HistoryWindowSchema = z.enum(Object.keys(HISTORY_WINDOWS) as [HistoryWindow, ...HistoryWindow[]]);

/** The window to backfill for a candle timeframe (minutes): enough candles to scroll back through. */
export function historyWindowFor(tf: TF): HistoryWindow {
  if (tf <= 7) return "day";
  if (tf <= 15) return "week";
  return "month";
}

/** One page of Polymarket's answer, as far as this app reads it (zod rejects NaN and Infinity). */
export const HistoryPageSchema = z.object({
  data: z.array(z.object({ timestamp: z.number(), price: z.number() })),
  pagination: z
    .object({
      has_more: z.boolean().optional(),
      next_cursor: z.string().nullable().optional(),
    })
    .optional(),
});

export type HistoryPage = z.infer<typeof HistoryPageSchema>;

/** A page's rows as chart points (timestamps in milliseconds). */
export function toPricePoints(page: HistoryPage): PricePoint[] {
  return page.data.map(({ timestamp, price }) => ({ t: timestamp * 1000, p: price }));
}

/** The cursor for the next page, or null when this was the last. */
export function nextCursor(page: HistoryPage): string | null {
  return page.pagination?.has_more ? (page.pagination.next_cursor ?? null) : null;
}

/** Coarse points up to where the fine ones begin, then the fine ones: one series, oldest first. */
export function withRecentTail(coarse: PricePoint[], fine: PricePoint[]): PricePoint[] {
  if (fine.length === 0) return coarse;
  const start = fine[0].t;
  return [...coarse.filter((pt) => pt.t < start), ...fine];
}

/** What `/api/history` answers: chart points with millisecond timestamps, oldest first. */
export const HistoryResponseSchema = z.object({ history: z.array(PricePointSchema) });
