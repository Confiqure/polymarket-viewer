"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchApi } from "@/lib/api";
import { HistoryResponseSchema, type HistoryWindow } from "@/lib/history";
import type { MarketRef, PricePoint } from "@/lib/types";

// A history older than this is refetched when the tab becomes visible again.
const STALE_AFTER_MS = 60_000;

async function fetchHistory(tokenId: string, historyWindow: HistoryWindow): Promise<PricePoint[]> {
  const params = new URLSearchParams({ tokenId, window: historyWindow });
  return (await fetchApi(`/api/history?${params}`, HistoryResponseSchema)).history;
}

/**
 * Backfill for the chart: each side's price history over `historyWindow` (see
 * `historyWindowFor`). Keyed on the token pair and the window, NOT the `market` object: event
 * pages rebuild a fresh MarketRef on every 30s snapshot poll with the same tokens, and keying on
 * the object would wipe and refetch the chart each time (a visible flicker).
 */
export function useMarketHistory(market: MarketRef | null, historyWindow: HistoryWindow) {
  const [backfillYes, setBackfillYes] = useState<PricePoint[]>([]);
  const [backfillNo, setBackfillNo] = useState<PricePoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastFetchRef = useRef<number>(0);
  // Each request takes the next number; only the newest may apply its result, so a request
  // overtaken by a token or window change, or by a Retry, never draws over a newer one.
  const requestSeqRef = useRef(0);

  const yesTokenId = market?.yesTokenId;
  const noTokenId = market?.noTokenId;

  const fetchHistoryData = useCallback(
    async (isRefresh = false) => {
      // Taken before the token check, so a request still in flight when the market goes away
      // never applies its result.
      const seq = ++requestSeqRef.current;
      if (!yesTokenId || !noTokenId) return;

      if (!isRefresh) {
        setBackfillYes([]);
        setBackfillNo([]);
      }
      setLoading(true);
      setError(null);
      const [yesRes, noRes] = await Promise.allSettled([
        fetchHistory(yesTokenId, historyWindow),
        fetchHistory(noTokenId, historyWindow),
      ]);
      if (seq !== requestSeqRef.current) return;

      // A refresh that fails keeps what is already drawn.
      if (yesRes.status === "fulfilled") setBackfillYes(yesRes.value);
      else if (!isRefresh) setBackfillYes([]);
      if (noRes.status === "fulfilled") setBackfillNo(noRes.value);
      else if (!isRefresh) setBackfillNo([]);

      if (yesRes.status === "rejected" && noRes.status === "rejected") setError("Couldn't load price history");
      lastFetchRef.current = Date.now();
      setLoading(false);
    },
    [yesTokenId, noTokenId, historyWindow],
  );

  useEffect(() => {
    fetchHistoryData(false);
  }, [fetchHistoryData]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && Date.now() - lastFetchRef.current > STALE_AFTER_MS) {
        fetchHistoryData(true);
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [fetchHistoryData]);

  const refetch = useCallback(() => fetchHistoryData(true), [fetchHistoryData]);

  return { backfillYes, backfillNo, loading, error, refetch } as const;
}

export default useMarketHistory;
