// Production smoke check: walks the live site's own API the way the page does (trending, then
// resolve the top event, then a traded option's price and history) and fails if any step comes
// back empty, broken or stale. Polymarket changes its APIs without notice (the CLOB
// price-history endpoint was retired with a 410), and nothing else would say so. Run daily by
// .github/workflows/smoke.yml.
//
//   node scripts/smoke.mjs [base-url]   (default https://polymarket.dylanwheeler.net)
const BASE = (process.argv[2] ?? "https://polymarket.dylanwheeler.net").replace(/\/$/, "");
// The newest history point must be this recent: the week and month windows end in a 6-hour
// tail of minute buckets precisely so they do not lag (src/lib/history.server.ts).
const FRESH_MS = 2 * 60 * 60 * 1000;
// Options tried in page order before giving up: an untraded option has no price or history.
const MAX_OPTIONS = 3;

async function get(path) {
  const res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(20_000) });
  const body = await res.text();
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${body.slice(0, 300)}`);
  return JSON.parse(body);
}

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const { events } = await get("/api/trending");
check(Array.isArray(events) && events.length > 0, "trending listed no events");
const slug = events[0].slug;

const resolved = await get(`/api/resolve?url=${encodeURIComponent(`https://polymarket.com/event/${slug}`)}`);
const tokens =
  resolved.kind === "event"
    ? (resolved.options ?? []).filter((o) => !o.closed).map((o) => o.yesTokenId)
    : [resolved.market?.yesTokenId];
check(tokens.length > 0 && tokens.every((t) => typeof t === "string" && t), `resolve gave no token for ${slug}`);

// The first option (in page order) that is traded: it has a bid or an ask.
let tokenId = null;
for (const candidate of tokens.slice(0, MAX_OPTIONS)) {
  const price = await get(`/api/price?tokenId=${candidate}`);
  if (Number.isFinite(price.bestBid) || Number.isFinite(price.bestAsk)) {
    tokenId = candidate;
    break;
  }
}
check(tokenId, `price gave no bid or ask for the first ${MAX_OPTIONS} open options of ${slug}`);

for (const window of ["day", "week", "month"]) {
  const { history } = await get(`/api/history?tokenId=${tokenId}&window=${window}`);
  check(Array.isArray(history) && history.length > 0, `history (${window}) was empty for ${slug}`);
  const last = history.at(-1);
  check(Number.isFinite(last.t) && Number.isFinite(last.p), `history (${window}) has a malformed point`);
  const ageMin = Math.round((Date.now() - last.t) / 60_000);
  check(Date.now() - last.t < FRESH_MS, `history (${window}) is stale: its newest point is ${ageMin} minutes old`);
}

console.log(`ok: ${slug} resolves, prices and charts fresh day, week and month history`);
