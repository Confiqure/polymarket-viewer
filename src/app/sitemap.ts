import type { MetadataRoute } from "next";

const SITE_URL = "https://polymarket.dylanwheeler.net";

/**
 * The one page. No `lastModified`: it stamped every build as a change to the page, and
 * a sitemap whose dates are guesses teaches crawlers to ignore them. No `changeFrequency`
 * or `priority` either, since Google ignores both.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/` }];
}
