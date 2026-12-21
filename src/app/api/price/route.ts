import { NextRequest, NextResponse } from "next/server";
import { toNum } from "@/lib/data";
import { cacheHeaders } from "@/lib/http";
import { TokenIdSchema, type PriceQuote } from "@/lib/types";
import { CLOB_API, fetchUpstream } from "@/lib/upstream";

async function fetchSide(tokenId: string, side: "BUY" | "SELL"): Promise<number | null> {
  const url = `${CLOB_API}/price?token_id=${encodeURIComponent(tokenId)}&side=${side}`;
  const res = await fetchUpstream(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  const data = (await res.json()) as { price?: unknown };
  return toNum(data.price) ?? null;
}

/** `GET /api/price?tokenId=<token>` → `{ bestBid, bestAsk }` (PriceQuote), each null when unavailable. */
export async function GET(req: NextRequest) {
  const tokenId = TokenIdSchema.safeParse(req.nextUrl.searchParams.get("tokenId"));
  if (!tokenId.success) return NextResponse.json({ error: "tokenId required" }, { status: 400 });

  const [buy, sell] = await Promise.allSettled([fetchSide(tokenId.data, "BUY"), fetchSide(tokenId.data, "SELL")]);
  const quote: PriceQuote = {
    bestBid: buy.status === "fulfilled" ? buy.value : null,
    bestAsk: sell.status === "fulfilled" ? sell.value : null,
  };
  return NextResponse.json(quote, { headers: cacheHeaders(2, 10) });
}
