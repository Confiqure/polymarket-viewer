import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const TOKEN = "59252515735652674747158950210016502214756531287333895140318848923768750410355";

function req(query: string) {
  return new NextRequest(`http://localhost/api/history?${query}`);
}

function page(rows: Array<[number, number]>, cursor: string | null = null) {
  return {
    data: rows.map(([timestamp, price]) => ({ timestamp, price, resolution_seconds: 60 })),
    pagination: { limit: 10000, offset: 0, has_more: cursor !== null, next_cursor: cursor },
  };
}

// The upstream is stubbed: these tests never reach the network.
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/history", () => {
  it("asks the data API for a day at one-minute buckets, and answers in milliseconds", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        page([
          [100, 0.4],
          [400, 0.5],
        ]),
      ),
    );
    const res = await GET(req(`tokenId=${TOKEN}&window=day`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      history: [
        { t: 100_000, p: 0.4 },
        { t: 400_000, p: 0.5 },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const asked = new URL(String(fetchMock.mock.calls[0][0]));
    expect(asked.origin + asked.pathname).toBe("https://data-api.polymarket.com/v2/prices-history");
    expect(asked.searchParams.get("token_id")).toBe(TOKEN);
    expect(asked.searchParams.get("interval")).toBe("1d");
    expect(asked.searchParams.get("bucket_seconds")).toBe("60");
  });

  it("ends a week with the last six hours at minute resolution, since coarse buckets lag", async () => {
    fetchMock.mockImplementation(async (url: URL) => {
      const interval = new URL(String(url)).searchParams.get("interval");
      if (interval === "1w")
        return Response.json(
          page([
            [0, 0.3],
            [300, 0.31],
            [600, 0.32],
          ]),
        );
      if (interval === "6h")
        return Response.json(
          page([
            [420, 0.29],
            [480, 0.28],
          ]),
        );
      throw new Error(`unexpected interval ${interval}`);
    });
    const res = await GET(req(`tokenId=${TOKEN}&window=week`));
    expect((await res.json()).history).toEqual([
      { t: 0, p: 0.3 },
      { t: 300_000, p: 0.31 },
      { t: 420_000, p: 0.29 },
      { t: 480_000, p: 0.28 },
    ]);
  });

  it("follows the cursor across pages", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(page([[100, 0.4]], "next")))
      .mockResolvedValueOnce(Response.json(page([[200, 0.6]])));
    const res = await GET(req(`tokenId=${TOKEN}`));
    expect((await res.json()).history).toHaveLength(2);
    expect(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get("cursor")).toBe("next");
  });

  it("names the upstream status and logs its body when the API refuses", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "history has been retired" }, { status: 410 }));
    const res = await GET(req(`tokenId=${TOKEN}`));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_410" });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("410 from data-api.polymarket.com"));
  });

  it("refuses an answer in a shape it does not know", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ history: [] }));
    const res = await GET(req(`tokenId=${TOKEN}`));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_shape" });
  });

  it("rejects a missing or malformed token and an unknown window without calling upstream", async () => {
    expect((await GET(req(""))).status).toBe(400);
    expect((await GET(req("tokenId=abc"))).status).toBe(400);
    expect((await GET(req(`tokenId=${TOKEN}&window=year`))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/history, recent tail", () => {
  it("still draws the coarse window when the recent tail fails", async () => {
    fetchMock.mockImplementation(async (url: URL) => {
      const interval = new URL(String(url)).searchParams.get("interval");
      if (interval === "1m")
        return Response.json(
          page([
            [0, 0.3],
            [1800, 0.31],
          ]),
        );
      return Response.json({ error: "busy" }, { status: 503 });
    });
    const res = await GET(req(`tokenId=${TOKEN}&window=month`));
    expect(res.status).toBe(200);
    expect((await res.json()).history).toEqual([
      { t: 0, p: 0.3 },
      { t: 1_800_000, p: 0.31 },
    ]);
    expect(console.warn).toHaveBeenCalledWith("[history] recent tail unavailable:", "upstream_503");
  });
});
