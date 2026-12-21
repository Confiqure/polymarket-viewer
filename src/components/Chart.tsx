"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  createChart,
  CrosshairMode,
  CandlestickSeries,
  type ISeriesApi,
  type IPriceLine,
  type CandlestickData,
  type UTCTimestamp,
  type IChartApi,
  TickMarkType,
} from "lightweight-charts";
import type { Candle as CandleType } from "@/lib/types";
import { wallClockOffsetSec } from "@/lib/format";

// Bar times are the viewer's wall clock written as UTC (see wallClockOffsetSec), so labels are
// formatted in UTC to read that wall clock back.
const WALL = { timeZone: "UTC" } as const;

export function Chart({
  candles,
  viewKey,
  initialViewSec,
  height = 320,
  tvMode = false,
  showMidpoint = true,
  historyLoading = false,
  historyError = null,
  onRetryHistory,
}: {
  candles: Array<CandleType>;
  /** What is charted (market, side and timeframe). A new key opens a fresh view and forgets the zoom. */
  viewKey: string;
  /** How much time the chart shows when it draws a series afresh (seconds). */
  initialViewSec: number;
  height?: number;
  tvMode?: boolean;
  showMidpoint?: boolean;
  historyLoading?: boolean;
  historyError?: string | null;
  onRetryHistory?: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<{
    chart: IChartApi;
    series: ISeriesApi<"Candlestick">;
  } | null>(null);
  // Bumped each time a chart is created, so the data effect draws into a new one.
  const [chartEpoch, setChartEpoch] = useState(0);
  const midpointLineRef = useRef<IPriceLine | null>(null);
  const [chartErr, setChartErr] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const targetHeight = tvMode ? containerHeight : height;
  const canDraw = containerWidth > 0 && targetHeight > 0;
  // Set by the person's own input on the chart (wheel, drag, pinch) and kept until the view
  // changes (viewKey) or Reset zoom. Never inferred from range changes: the chart reports every
  // change to its visible range, our data loads and resizes included.
  const userZoomedRef = useRef(false);
  const viewKeyRef = useRef<string | null>(null);
  const offsetRef = useRef<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const prevSeriesStartRef = useRef<number | null>(null);
  const totalFromSecRef = useRef<number | null>(null);
  const totalToSecRef = useRef<number | null>(null);
  // Tail-tracking for incremental updates: avoid re-ingesting the full dataset every tick.
  const lastBarTimeRef = useRef<number | null>(null);
  const prevLenRef = useRef(0);

  // Recompute whether we're in a fully zoomed-out (fit) state
  const recomputeZoomState = useCallback(() => {
    try {
      const c = chartRef.current?.chart;
      if (!c) return;
      const vr = c.timeScale().getVisibleRange();
      if (!vr) return;
      const firstSec = totalFromSecRef.current;
      const lastSec = totalToSecRef.current;
      if (firstSec == null || lastSec == null) return;
      const extent = Math.max(1, lastSec - firstSec);
      const tol = Math.max(60, Math.floor(extent * 0.01)); // 1% or >= 60s
      const from = (vr.from as number) ?? firstSec;
      const to = (vr.to as number) ?? lastSec;
      const isFit = from <= firstSec + tol && to >= lastSec - tol;
      setZoomed(!isFit);
    } catch {}
  }, []);

  // Observe container width to avoid initializing chart at 0px width
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      const w = Math.floor((cr?.width ?? el.clientWidth) || 0);
      const h = Math.floor((cr?.height ?? el.clientHeight) || 0);
      setContainerWidth(w);
      setContainerHeight(h);
    });
    ro.observe(el);
    // Seed initial size
    const initialW = Math.floor(el.clientWidth || 0);
    const initialH = Math.floor(el.clientHeight || 0);
    if (initialW) setContainerWidth(initialW);
    if (initialH) setContainerHeight(initialH);
    return () => ro.disconnect();
  }, []);

  // Create the chart once there is room for it, and remove it on unmount. A resize never
  // recreates it (the effect below resizes it in place), so the view and zoom survive resizes.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !canDraw) return;
    setChartErr(null);
    let chart: IChartApi;
    let series: ISeriesApi<"Candlestick">;
    try {
      chart = createChart(el, {
        layout: { textColor: "#cbd5e1", background: { color: "transparent" } },
        rightPriceScale: { borderVisible: false },
        timeScale: {
          borderVisible: false,
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 5, // so the last candle isn't flush with the edge
          tickMarkFormatter: (time: number, tickMarkType: TickMarkType, locale: string) => {
            const date = new Date(time * 1000);
            switch (tickMarkType) {
              case TickMarkType.Year:
                return date.getUTCFullYear().toString();
              case TickMarkType.Month:
                return date.toLocaleDateString(locale, { ...WALL, month: "short" });
              case TickMarkType.DayOfMonth:
                return date.toLocaleDateString(locale, { ...WALL, month: "short", day: "numeric" });
              case TickMarkType.Time:
                return date.toLocaleTimeString(locale, { ...WALL, hour: "numeric", minute: "numeric" });
              case TickMarkType.TimeWithSeconds:
                return date.toLocaleTimeString(locale, {
                  ...WALL,
                  hour: "numeric",
                  minute: "numeric",
                  second: "numeric",
                });
              default:
                return "";
            }
          },
        },
        localization: { timeFormatter: (t: number) => new Date(t * 1000).toLocaleString(undefined, WALL) },
        crosshair: { mode: CrosshairMode.Magnet },
        grid: { horzLines: { color: "#1f2937" }, vertLines: { color: "#1f2937" } },
      });
      // Official v5 API: supply series definition constant first argument
      type ChartWithAdd = IChartApi & {
        addSeries: <T extends "Candlestick" | "Line">(def: unknown, opts?: unknown) => ISeriesApi<T>;
      };
      const cwa = chart as ChartWithAdd;
      if (typeof cwa.addSeries !== "function") {
        chart.remove();
        throw new Error("lightweight-charts addSeries API unavailable");
      }
      series = cwa.addSeries(CandlestickSeries, {
        upColor: "#10b981",
        downColor: "#ef4444",
        wickUpColor: "#10b981",
        wickDownColor: "#ef4444",
        borderVisible: false,
      }) as ISeriesApi<"Candlestick">;
    } catch (e) {
      console.error("[Chart] init error", e);
      setChartErr(e instanceof Error ? e.message : "Chart init failed");
      return;
    }

    const ts = chart.timeScale();
    const handleVisibleLogicalRangeChange = () => requestAnimationFrame(() => recomputeZoomState());
    ts.subscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange);
    const markUserZoom = () => {
      userZoomedRef.current = true;
    };
    const interactions = ["wheel", "pointerdown", "touchstart"] as const;
    for (const type of interactions) el.addEventListener(type, markUserZoom, { passive: true });

    chartRef.current = { chart, series };
    setChartEpoch((n) => n + 1);
    return () => {
      ts.unsubscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange);
      for (const type of interactions) el.removeEventListener(type, markUserZoom);
      chart.remove();
      chartRef.current = null;
      midpointLineRef.current = null;
      lastBarTimeRef.current = null;
      prevLenRef.current = 0;
      userZoomedRef.current = false; // the zoom went with the old chart; the new one opens afresh
    };
  }, [canDraw, recomputeZoomState]);

  // Keep the chart the size of its container.
  useLayoutEffect(() => {
    if (!chartRef.current || !canDraw) return;
    chartRef.current.chart.applyOptions({ width: containerWidth, height: targetHeight });
    requestAnimationFrame(() => recomputeZoomState());
  }, [canDraw, containerWidth, targetHeight, chartEpoch, recomputeZoomState]);

  // Set data on changes. The candle array is rebuilt every ticker tick (~1 Hz), but on a live
  // market only the last bar (and occasionally a freshly-opened bar) changes. So we feed the
  // charting engine incrementally with series.update() for the tail and only fall back to a
  // full setData() when the view or the series itself changed, the series shrank (a longer
  // delay), the UTC offset changed, or on first paint. This avoids re-ingesting and repainting
  // the entire history every second.
  useEffect(() => {
    if (!chartRef.current) return;
    try {
      const { series, chart } = chartRef.current;

      // Midpoint is a single horizontal price line — no per-candle data, no per-tick updates.
      if (showMidpoint && !midpointLineRef.current) {
        midpointLineRef.current = series.createPriceLine({
          price: 0.5,
          color: "#64748b", // slate-500
          lineWidth: 1,
          lineStyle: 2, // Dashed
          axisLabelVisible: false,
        });
      } else if (!showMidpoint && midpointLineRef.current) {
        series.removePriceLine(midpointLineRef.current);
        midpointLineRef.current = null;
      }

      if (candles.length === 0) return;

      // A new market, side or timeframe: a fresh opening view, and the person's zoom is forgotten.
      const viewChanged = viewKey !== viewKeyRef.current;
      if (viewChanged) {
        viewKeyRef.current = viewKey;
        userZoomedRef.current = false;
      }

      // One UTC offset for the whole series (the newest bar's), so bar times never run backwards
      // when the clocks go back; a change of offset while the page is open redraws everything.
      const offset = wallClockOffsetSec(candles[candles.length - 1].t);
      const offsetChanged = offset !== offsetRef.current;
      offsetRef.current = offset;
      const toBar = (c: CandleType): CandlestickData<UTCTimestamp> => ({
        time: (Math.floor(c.t / 1000) + offset) as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      });

      const firstTs = candles[0].t;
      const seriesChanged = firstTs !== prevSeriesStartRef.current;
      prevSeriesStartRef.current = firstTs;
      const needFullReset =
        viewChanged ||
        seriesChanged ||
        offsetChanged ||
        lastBarTimeRef.current === null ||
        candles.length < prevLenRef.current;
      prevLenRef.current = candles.length;

      if (needFullReset) {
        const data: CandlestickData<UTCTimestamp>[] = [];
        let lastTime: number | null = null;
        for (const c of candles) {
          const bar = toBar(c);
          const t = bar.time as number;
          if (lastTime !== null && t <= lastTime) continue;
          data.push(bar);
          lastTime = t;
        }
        if (data.length === 0) return;
        series.setData(data);
        totalFromSecRef.current = data[0].time as number;
        lastBarTimeRef.current = data[data.length - 1].time as number;
        totalToSecRef.current = lastBarTimeRef.current;
        // Drawn afresh: open on the latest `initialViewSec`, unless the person zoomed this view.
        if (!userZoomedRef.current) {
          const lastSec = lastBarTimeRef.current;
          chart
            .timeScale()
            .setVisibleRange({ from: (lastSec - initialViewSec) as UTCTimestamp, to: lastSec as UTCTimestamp });
        }
      } else {
        // Incremental: update the (possibly-changed) last bar and append any new bars.
        const prevLast = lastBarTimeRef.current as number;
        let newLast = prevLast;
        for (const c of candles) {
          const bar = toBar(c);
          const t = bar.time as number;
          if (t < prevLast) continue; // unchanged history — skip
          series.update(bar); // same time → updates last bar; newer → appends
          newLast = t;
        }
        lastBarTimeRef.current = newLast;
        totalToSecRef.current = newLast;
      }
      requestAnimationFrame(() => recomputeZoomState());
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Chart data error";
      console.error("[Chart] data error", e);
      setChartErr(msg);
    }
  }, [candles, viewKey, initialViewSec, showMidpoint, chartEpoch, recomputeZoomState]);

  const hasData = candles.length > 0;
  return (
    <div
      ref={ref}
      className={`relative w-full overflow-hidden rounded-xl bg-neutral-950/40 ring-1 ring-neutral-800 ${tvMode ? "h-full" : ""}`}
      style={!tvMode ? { height } : undefined}
    >
      {!hasData && historyError && (
        <div role="alert" className="absolute inset-0 flex items-center justify-center">
          <div className="flex flex-col items-center gap-2 rounded-md bg-black/60 px-4 py-3 text-sm text-red-200 ring-1 ring-red-800">
            <span>Couldn&apos;t load price history</span>
            {onRetryHistory && (
              <button
                type="button"
                onClick={onRetryHistory}
                className="rounded-md bg-red-950 px-3 py-1 text-xs text-red-200 ring-1 ring-red-700 hover:bg-red-900"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      )}
      {!hasData && !historyError && historyLoading && (
        <div
          role="status"
          aria-label="Loading price history"
          className="pointer-events-none absolute inset-0 animate-pulse overflow-hidden p-4"
        >
          {/* faint horizontal gridlines */}
          <div className="absolute inset-4 flex flex-col justify-between">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-px w-full bg-neutral-700/50" />
            ))}
          </div>
          {/* candlestick-shaped placeholder bars */}
          <div className="relative flex h-full items-end gap-1 sm:gap-1.5">
            {Array.from({ length: 28 }).map((_, i) => (
              <div
                key={i}
                className="flex-1 rounded-sm bg-neutral-800"
                style={{ height: `${30 + ((i * 13 + 7) % 50)}%` }}
              />
            ))}
          </div>
        </div>
      )}
      {!hasData && !historyError && !historyLoading && (
        <div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-md bg-black/60 px-3 py-2 text-sm text-neutral-400 ring-1 ring-neutral-800">
            No candles yet for this delay/timeframe
          </div>
        </div>
      )}
      {chartErr && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-md bg-red-950/70 px-3 py-2 text-sm text-red-200 ring-1 ring-red-800">
            Chart error: {chartErr}
          </div>
        </div>
      )}
      {hasData && zoomed && !chartErr && !tvMode && (
        <div className="absolute top-2 left-2 z-10">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md bg-neutral-900/80 px-2 py-1 text-xs text-neutral-200 ring-1 ring-neutral-700 hover:bg-neutral-800"
            onClick={() => {
              const c = chartRef.current?.chart;
              if (!c) return;
              userZoomedRef.current = false;
              setZoomed(false);
              c.timeScale().fitContent();
            }}
          >
            Reset zoom
          </button>
        </div>
      )}
    </div>
  );
}

export default Chart;
