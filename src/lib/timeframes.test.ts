import { describe, expect, it } from "vitest";
import { initialViewSeconds } from "./timeframes";

describe("initialViewSeconds", () => {
  it("opens on 4 hours at the default timeframe and never less", () => {
    expect(initialViewSeconds(5)).toBe(4 * 3600);
    expect(initialViewSeconds(1)).toBe(4 * 3600);
  });

  it("shows 48 candles at wider timeframes", () => {
    expect(initialViewSeconds(60)).toBe(48 * 3600);
  });
});
