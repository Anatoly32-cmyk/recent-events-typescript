import Parser from "rss-parser";
import * as cheerio from "cheerio";
import type { EventItem, SourceConfig, AppSettings } from "./types.js";

const rssParser = new Parser();

function validDate(value: unknown): Date | null {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function absoluteUrl(raw: string, base: string): string | null {
  try {
    const u = new URL(raw, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

async function fetchText(url: string, settings: AppSettings): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.request_timeout_ms);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": settings.user_agent }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function readRss(source: SourceConfig, settings: AppSettings): Promise<EventItem[]> {
  const xml = await fetchText(source.url, settings);
  if (!/<(?:\w+:)?(?:rss|feed)\b/i.test(xml)) {
    const preview = xml.replace(/\s+/g, " ").slice(0, 180);
    throw new Error(`The URL did not return an RSS/Atom feed: ${source.url}. Response begins: ${preview}`);
  }
  const feed = await rssParser.parseString(xml);
  const results: EventItem[] = [];

  for (const item of feed.items) {
    const publishedAt = validDate(item.isoDate ?? item.pubDate);
    const link = item.link ? absoluteUrl(item.link, source.url) : null;
    const title = (item.title ?? "").trim();
    if (!publishedAt || !link || !title) continue;

    results.push({
      sourceName: source.name,
      title,
      url: link,
      description: String(item.contentSnippet ?? item.content ?? item.summary ?? ""),
      publishedAt
    });
  }
  return results;
}


/**
 * Resolve a YouTube channel handle or channel URL to its official uploads feed.
 * YouTube's RSS endpoint requires a channel ID, not an @handle.
 */
async function resolveYouTubeFeedUrl(sourceUrl: string, settings: AppSettings): Promise<string> {
  const url = new URL(sourceUrl);
  if (!["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname)) {
    throw new Error(`YouTube source must use a youtube.com URL: ${sourceUrl}`);
  }

  if (url.pathname === "/feeds/videos.xml") {
    const channelId = url.searchParams.get("channel_id");
    if (!channelId || !/^UC[\w-]{22}$/.test(channelId)) {
      throw new Error("YouTube RSS URL must contain a valid 24-character channel_id beginning with UC.");
    }
    return url.toString();
  }

  const channelMatch = url.pathname.match(/^\/channel\/(UC[\w-]{22})\/?$/);
  if (channelMatch) {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelMatch[1]}`;
  }

  // Resolve handle URLs such as https://www.youtube.com/@DavidSharp-eu1on
  const pageUrl = url.toString().replace(/\/$/, "");
  const html = await fetchText(pageUrl, settings);
  const $ = cheerio.load(html);
  const candidates = [
    $('meta[itemprop="channelId"]').attr("content"),
    $('meta[property="og:url"]').attr("content"),
    $('link[rel="canonical"]').attr("href")
  ].filter((value): value is string => Boolean(value));

  let channelId: string | undefined;
  for (const candidate of candidates) {
    const match = candidate.match(/(?:channel\/)?(UC[\w-]{22})/);
    if (match) {
      channelId = match[1];
      break;
    }
  }

  if (!channelId) {
    for (const pattern of [
      /"channelId"\s*:\s*"(UC[\w-]{22})"/,
      /"externalId"\s*:\s*"(UC[\w-]{22})"/,
      /\/channel\/(UC[\w-]{22})/
    ]) {
      const match = html.match(pattern);
      if (match) {
        channelId = match[1];
        break;
      }
    }
  }

  if (!channelId) {
    throw new Error(`Could not find a YouTube channel ID on ${pageUrl}. YouTube may have blocked the page request; use a /channel/UC... URL or the official RSS feed URL instead.`);
  }

  return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
}

const RELATIVE_UNIT_MS: Record<string, number> = {
  s: 1000,
  sec: 1000,
  second: 1000,
  seconds: 1000,
  m: 60 * 1000,
  min: 60 * 1000,
  minute: 60 * 1000,
  minutes: 60 * 1000,
  h: 60 * 60 * 1000,
  hr: 60 * 60 * 1000,
  hour: 60 * 60 * 1000,
  hours: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
  days: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
  wk: 7 * 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  weeks: 7 * 24 * 60 * 60 * 1000,
  mo: 30 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
  months: 30 * 24 * 60 * 60 * 1000,
  y: 365 * 24 * 60 * 60 * 1000,
  yr: 365 * 24 * 60 * 60 * 1000,
  year: 365 * 24 * 60 * 60 * 1000,
  years: 365 * 24 * 60 * 60 * 1000
};

export function parseRelativeYouTubeTime(text: string, now: Date = new Date()): Date | null {
  const match = text.match(/(\d+)\s*(mo|seconds?|minutes?|hours?|days?|weeks?|months?|years?|sec|min|hr|wk|yr|s|m|h|d|w|y)\s+ago/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unitMs = RELATIVE_UNIT_MS[match[2].toLowerCase()];
  if (!Number.isFinite(amount) || !unitMs) return null;
  return new Date(now.getTime() - amount * unitMs);
}

/**
 * Parse video items from a YouTube channel /videos or /streams tab page.
 * Skips upcoming/scheduled livestreams and premieres based on tab metadata.
 */
export function parseYouTubeChannelTabHtml(
  html: string,
  sourceName: string,
  now: Date = new Date()
): EventItem[] {
  const dataStr = html.match(/var ytInitialData = (\{.+?\});<\/script>/)?.[1];
  if (!dataStr) return [];

  let data: any;
  try {
    data = JSON.parse(dataStr);
  } catch {
    return [];
  }

  const tabs: any[] = data?.contents?.twoColumnBrowseResultsRenderer?.tabs ?? [];
  const selectedTab = tabs.find(t => t?.tabRenderer?.selected) ?? tabs.find(t => t?.tabRenderer?.content?.richGridRenderer);
  const contents: any[] = selectedTab?.tabRenderer?.content?.richGridRenderer?.contents ?? [];
  const results: EventItem[] = [];

  for (const entry of contents) {
    const content = entry?.richItemRenderer?.content;
    if (!content) continue;

    const lvm = content.lockupViewModel;
    if (lvm) {
      const id = String(lvm.contentId ?? "").trim();
      const title = String(lvm.metadata?.lockupMetadataViewModel?.title?.content ?? "").trim();
      if (!id || !title) continue;

      const badges: string[] = (lvm.contentImage?.thumbnailViewModel?.overlays ?? [])
        .flatMap((o: any) => o?.thumbnailBottomOverlayViewModel?.badges ?? [])
        .map((b: any) => String(b?.thumbnailBadgeViewModel?.text ?? ""))
        .filter(Boolean);
      const parts: string[] = (lvm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows ?? [])
        .flatMap((r: any) => r?.metadataParts ?? [])
        .map((p: any) => String(p?.text?.content ?? ""))
        .filter(Boolean);

      const isUpcoming = badges.some(t => /\bupcoming\b/i.test(t))
        || parts.some(t => /^scheduled for\b/i.test(t) || /\bwaiting\b/i.test(t));
      if (isUpcoming) continue;

      const isLiveNow = badges.some(t => /^\s*live\s*$/i.test(t))
        || parts.some(t => /\bwatching\b/i.test(t));
      let publishedAt: Date | null = isLiveNow ? new Date(now) : null;
      if (!publishedAt) {
        for (const part of parts) {
          const parsed = parseRelativeYouTubeTime(part, now);
          if (parsed) {
            publishedAt = parsed;
            break;
          }
        }
      }
      if (!publishedAt) continue;

      results.push({
        sourceName,
        title,
        url: `https://www.youtube.com/watch?v=${id}`,
        description: "",
        publishedAt,
        upcomingChecked: true
      });
      continue;
    }

    const vr = content.videoRenderer;
    if (vr) {
      const id = String(vr.videoId ?? "").trim();
      const title = String(
        vr.title?.runs?.map((r: any) => r?.text ?? "").join("") ?? vr.title?.simpleText ?? ""
      ).trim();
      if (!id || !title) continue;

      const overlayStyles: string[] = (vr.thumbnailOverlays ?? [])
        .map((o: any) => String(o?.thumbnailOverlayTimeStatusRenderer?.style ?? ""))
        .filter(Boolean);
      if (vr.upcomingEventData || overlayStyles.some(s => s === "UPCOMING")) continue;

      const timeText = String(vr.publishedTimeText?.simpleText ?? "");
      const isLiveNow = overlayStyles.some(s => s === "LIVE")
        || /\bwatching\b/i.test(String(vr.viewCountText?.runs?.map((r: any) => r?.text ?? "").join("") ?? ""));
      const publishedAt = isLiveNow ? new Date(now) : parseRelativeYouTubeTime(timeText, now);
      if (!publishedAt) continue;

      results.push({
        sourceName,
        title,
        url: `https://www.youtube.com/watch?v=${id}`,
        description: String(vr.descriptionSnippet?.runs?.map((r: any) => r?.text ?? "").join("") ?? ""),
        publishedAt,
        upcomingChecked: true
      });
    }
  }

  return results;
}

async function readYouTubeChannelFallback(
  source: SourceConfig,
  feedUrl: string,
  settings: AppSettings,
  now: Date = new Date()
): Promise<EventItem[]> {
  const channelId = new URL(feedUrl).searchParams.get("channel_id");
  if (!channelId) {
    throw new Error(`Cannot derive YouTube channel ID from ${feedUrl}`);
  }
  const baseUrl = `https://www.youtube.com/channel/${channelId}`;
  const seen = new Map<string, EventItem>();
  let succeededTabs = 0;
  let lastError: unknown;

  for (const tab of ["videos", "streams"]) {
    try {
      const html = await fetchText(`${baseUrl}/${tab}`, settings);
      const tabItems = parseYouTubeChannelTabHtml(html, source.name, now);
      succeededTabs++;
      for (const item of tabItems) {
        if (!seen.has(item.url)) seen.set(item.url, item);
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (succeededTabs === 0) {
    throw lastError instanceof Error ? lastError : new Error(`Could not read YouTube channel pages for ${source.name}`);
  }

  return [...seen.values()];
}

export async function readYouTube(
  source: SourceConfig,
  settings: AppSettings,
  now: Date = new Date()
): Promise<EventItem[]> {
  const feedUrl = await resolveYouTubeFeedUrl(source.url, settings);
  try {
    return await readRss({ ...source, url: feedUrl }, settings);
  } catch (error) {
    console.warn(`YouTube RSS failed for ${source.name} (${(error as Error).message}); falling back to channel pages.`);
    return await readYouTubeChannelFallback(source, feedUrl, settings, now);
  }
}

function extractMetaContent(html: string, itemprop: string): string | undefined {
  const tagRegex = new RegExp(`<meta\\b[^>]*itemprop=["']${itemprop}["'][^>]*>`, "i");
  const tag = html.match(tagRegex)?.[0];
  return tag?.match(/content=["']([^"']+)["']/i)?.[1];
}

function extractPlayerResponseSlice(html: string): string {
  const match = html.match(/(?:var\s+ytInitialPlayerResponse|window\[["']ytInitialPlayerResponse["']\])\s*=\s*/);
  if (!match || match.index === undefined) return "";
  const start = match.index;
  const scriptEnd = html.indexOf("</script>", start);
  const dataStart = html.indexOf("var ytInitialData = ", start);
  const candidates = [scriptEnd, dataStart].filter(idx => idx !== -1);
  const end = candidates.length ? Math.min(...candidates) : html.length;
  return html.slice(start, end);
}

/**
 * Detect whether a YouTube watch page represents a scheduled/upcoming
 * livestream or premiere that has not started yet.
 */
export function isUpcomingYouTubeHtml(html: string, now: Date = new Date()): boolean {
  const player = extractPlayerResponseSlice(html);

  if (player && /"isUpcoming"\s*:\s*true\b/.test(player)) {
    return true;
  }

  const liveDetailsMatch = player.match(/"liveBroadcastDetails"\s*:\s*\{[^}]*\}/);
  const startTimestamp = liveDetailsMatch?.[0].match(/"startTimestamp"\s*:\s*"([^"]+)"/)?.[1];
  if (startTimestamp) {
    const startDate = validDate(startTimestamp);
    if (startDate && startDate > now) return true;
  }

  const metaStart = extractMetaContent(html, "startDate");
  if (metaStart) {
    const startDate = validDate(metaStart);
    if (startDate && startDate > now) return true;
  }

  if (player && /"playabilityStatus"\s*:\s*\{\s*"status"\s*:\s*"LIVE_STREAM_OFFLINE"/.test(player)) {
    const metaEnd = extractMetaContent(html, "endDate");
    if (!metaEnd) return true;
  }

  return false;
}

export async function isUpcomingYouTubeVideo(
  videoUrl: string,
  settings: AppSettings,
  now: Date = new Date()
): Promise<boolean> {
  try {
    const parsed = new URL(videoUrl);
    if (!["www.youtube.com", "youtube.com", "m.youtube.com"].includes(parsed.hostname)) {
      return false;
    }
    if (parsed.pathname !== "/watch" || !parsed.searchParams.get("v")) {
      return false;
    }
    const html = await fetchText(videoUrl, settings);
    return isUpcomingYouTubeHtml(html, now);
  } catch (error) {
    console.warn(`Could not check upcoming status for ${videoUrl}: ${(error as Error).message}`);
    return false;
  }
}

function extractDate(node: cheerio.Cheerio<any>, selector: string): Date | null {
  const match = node.find(selector).first();
  const value = match.attr("datetime") ?? match.attr("content") ?? match.text().trim();
  return validDate(value);
}

/**
 * Reads the configured page. crawl_depth=0 means no links are followed.
 * When enabled, crawling is restricted to the same hostname.
 * This generic reader cannot reliably identify every site's article structure;
 * configure selectors for the target site in config.toml.
 */
export async function readHtml(source: SourceConfig, settings: AppSettings): Promise<EventItem[]> {
  const start = new URL(source.url);
  const depthLimit = Math.max(0, Math.min(source.crawl_depth ?? 0, 2));
  const pageLimit = Math.max(1, Math.min(source.max_pages ?? 10, 50));
  const visited = new Set<string>();
  const queue: Array<{ url: string; depth: number }> = [{ url: start.toString(), depth: 0 }];
  const events: EventItem[] = [];

  while (queue.length && visited.size < pageLimit) {
    const current = queue.shift()!;
    if (visited.has(current.url)) continue;
    visited.add(current.url);

    let html: string;
    try {
      html = await fetchText(current.url, settings);
    } catch (error) {
      console.warn(`Could not read ${current.url}: ${(error as Error).message}`);
      continue;
    }

    const $ = cheerio.load(html);
    const articleSelector = source.article_selector || "article";
    const titleSelector = source.title_selector || "h1";
    const contentSelector = source.content_selector || "article";
    const dateSelector = source.date_selector || "time[datetime]";
    const linkSelector = source.link_selector || "a[href]";

    const containers = $(articleSelector).length ? $(articleSelector).toArray() : [$("body").get(0)].filter(Boolean);
    for (const container of containers) {
      const block = $(container);
      const title = block.find(titleSelector).first().text().trim() || $(titleSelector).first().text().trim();
      const description = block.find(contentSelector).first().text().trim() || block.text().trim();
      const date = extractDate(block, dateSelector) ?? extractDate($("body"), dateSelector);
      const href = block.find("a[href]").first().attr("href") ?? current.url;
      const link = absoluteUrl(href, current.url);

      if (title && date && link) {
        events.push({
          sourceName: source.name,
          title,
          url: link,
          description: description.slice(0, 12000),
          publishedAt: date
        });
      }
    }

    if (current.depth < depthLimit) {
      $(linkSelector).each((_i, element) => {
        const href = $(element).attr("href");
        if (!href) return;
        const link = absoluteUrl(href, current.url);
        if (!link) return;
        const parsed = new URL(link);
        if (parsed.hostname === start.hostname && !visited.has(link)) {
          queue.push({ url: link, depth: current.depth + 1 });
        }
      });
    }
  }

  return events;
}
