import { describe, expect, it } from "vitest";
import {
  HISTORY_WINDOWS,
  HistoryPageSchema,
  HistoryWindowSchema,
  historyWindowFor,
  nextCursor,
  toPricePoints,
  withRecentTail,
} from "./history";
import { TIMEFRAME_MINUTES } from "./timeframes";

// A real answer from data-api.polymarket.com/v2/prices-history (interval=1h, bucket_seconds=900),
// captured 2026-12-21: buckets, then the latest tick with resolution_seconds 0.
const PAGE = {
  data: [
    { timestamp: 1797867000, price: 0.0035, resolution_seconds: 900 },
    { timestamp: 1797867900, price: 0.0045, resolution_seconds: 900 },
    { timestamp: 1797868800, price: 0.005, resolution_seconds: 900 },
    { timestamp: 1797869700, price: 0.0045, resolution_seconds: 900 },
    { timestamp: 1797870850, price: 0.0045, resolution_seconds: 0 },
  ],
  pagination: { limit: 10000, offset: 0, has_more: false, next_cursor: null },
};

const SECONDS = { "1d": 86_400, "1w": 7 * 86_400, "1m": 31 * 86_400 } as const;

describe("history windows", () => {
  it("gives every timeframe a window whose bucket divides its candle", () => {
    for (const tf of TIMEFRAME_MINUTES) {
      const { bucketSeconds } = HISTORY_WINDOWS[historyWindowFor(tf)];
      expect((tf * 60) % bucketSeconds, `tf ${tf}`).toBe(0);
    }
  });

  it("keeps each window within one page of the API (10,000 rows)", () => {
    for (const { interval, bucketSeconds } of Object.values(HISTORY_WINDOWS)) {
      expect(SECONDS[interval] / bucketSeconds).toBeLessThan(10_000);
    }
  });

  it("widens the window as the candles widen", () => {
    expect(historyWindowFor(1)).toBe("day");
    expect(historyWindowFor(15)).toBe("week");
    expect(historyWindowFor(60)).toBe("month");
  });

  it("accepts only the windows it defines", () => {
    expect(HistoryWindowSchema.safeParse("week").success).toBe(true);
    expect(HistoryWindowSchema.safeParse("1d").success).toBe(false);
  });
});

describe("history pages", () => {
  it("reads a real page as millisecond chart points, oldest first", () => {
    const page = HistoryPageSchema.parse(PAGE);
    const points = toPricePoints(page);
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual({ t: 1797867000_000, p: 0.0035 });
    expect(points.at(-1)).toEqual({ t: 1797870850_000, p: 0.0045 });
  });

  it("rejects the retired CLOB shape rather than drawing nothing", () => {
    expect(HistoryPageSchema.safeParse({ history: [{ t: 1, p: 0.5 }] }).success).toBe(false);
  });

  it("follows a cursor only while there is more", () => {
    expect(nextCursor(HistoryPageSchema.parse(PAGE))).toBeNull();
    const more = { ...PAGE, pagination: { has_more: true, next_cursor: "abc" } };
    expect(nextCursor(HistoryPageSchema.parse(more))).toBe("abc");
  });
});

describe("withRecentTail", () => {
  it("keeps coarse points only before the fine ones begin", () => {
    const coarse = [
      { t: 0, p: 0.3 },
      { t: 1800, p: 0.32 },
    ];
    const fine = [
      { t: 1200, p: 0.29 },
      { t: 1260, p: 0.28 },
    ];
    expect(withRecentTail(coarse, fine)).toEqual([{ t: 0, p: 0.3 }, ...fine]);
  });

  it("keeps the coarse series when the tail is empty", () => {
    const coarse = [{ t: 0, p: 0.3 }];
    expect(withRecentTail(coarse, [])).toBe(coarse);
  });
});
