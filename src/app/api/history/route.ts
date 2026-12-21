import { NextRequest, NextResponse } from "next/server";
import { HistoryWindowSchema } from "@/lib/history";
import { HistoryError, fetchBackfill } from "@/lib/history.server";
import { cacheHeaders } from "@/lib/http";
import { TokenIdSchema } from "@/lib/types";

/** `GET /api/history?tokenId=<token>&window=day|week|month` → `{ history: [{ t (ms), p }] }`. */
export async function GET(req: NextRequest) {
  const tokenId = TokenIdSchema.safeParse(req.nextUrl.searchParams.get("tokenId"));
  if (!tokenId.success) return NextResponse.json({ error: "tokenId required" }, { status: 400 });
  const historyWindow = HistoryWindowSchema.safeParse(req.nextUrl.searchParams.get("window") ?? "day");
  if (!historyWindow.success) return NextResponse.json({ error: "unknown window" }, { status: 400 });

  try {
    const history = await fetchBackfill(tokenId.data, historyWindow.data);
    return NextResponse.json({ history }, { headers: cacheHeaders(60, 300) });
  } catch (e) {
    if (e instanceof HistoryError) return NextResponse.json({ error: e.code }, { status: 502 });
    console.warn("[history] upstream failed:", e instanceof Error ? e.message : "unknown error");
    return NextResponse.json({ error: "upstream_unavailable" }, { status: 502 });
  }
}
