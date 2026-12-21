export const TIMEFRAME_MINUTES = [1, 2, 3, 4, 5, 7, 10, 15, 30, 60] as const;
export type TF = (typeof TIMEFRAME_MINUTES)[number];
export const TIMEFRAME_SET: ReadonlySet<number> = new Set<number>(TIMEFRAME_MINUTES);
export const tfToMs = (tf: TF): number => tf * 60_000;

const FOUR_HOURS_SEC = 4 * 60 * 60;
// Candles the chart opens on: 4 hours at the default 5-minute timeframe.
const INITIAL_CANDLES = 48;

/** How much the chart shows when it first draws (seconds): 48 candles, and never under 4 hours. */
export const initialViewSeconds = (tf: TF): number => Math.max(FOUR_HOURS_SEC, INITIAL_CANDLES * tf * 60);
