import Parser from "rss-parser";
import * as cheerio from "cheerio";
const rssParser = new Parser();
function validDate(value) {
    if (typeof value !== "string" && !(value instanceof Date))
        return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}
function absoluteUrl(raw, base) {
    try {
        const u = new URL(raw, base);
        if (u.protocol !== "http:" && u.protocol !== "https:")
            return null;
        u.hash = "";
        return u.toString();
    }
    catch {
        return null;
    }
}
async function fetchText(url, settings) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.request_timeout_ms);
    try {
        const response = await fetch(url, {
            signal: controller.signal,
            headers: { "User-Agent": settings.user_agent }
        });
        if (!response.ok)
            throw new Error(`HTTP ${response.status} for ${url}`);
        return await response.text();
    }
    finally {
        clearTimeout(timer);
    }
}
export async function readRss(source, settings) {
    const xml = await fetchText(source.url, settings);
    if (!/<(?:\w+:)?(?:rss|feed)\b/i.test(xml)) {
        const preview = xml.replace(/\s+/g, " ").slice(0, 180);
        throw new Error(`The URL did not return an RSS/Atom feed: ${source.url}. Response begins: ${preview}`);
    }
    const feed = await rssParser.parseString(xml);
    const results = [];
    for (const item of feed.items) {
        const publishedAt = validDate(item.isoDate ?? item.pubDate);
        const link = item.link ? absoluteUrl(item.link, source.url) : null;
        const title = (item.title ?? "").trim();
        if (!publishedAt || !link || !title)
            continue;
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
async function resolveYouTubeFeedUrl(sourceUrl, settings) {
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
    ].filter((value) => Boolean(value));
    let channelId;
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
export async function readYouTube(source, settings) {
    const feedUrl = await resolveYouTubeFeedUrl(source.url, settings);
    return readRss({ ...source, url: feedUrl }, settings);
}
function extractDate(node, selector) {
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
export async function readHtml(source, settings) {
    const start = new URL(source.url);
    const depthLimit = Math.max(0, Math.min(source.crawl_depth ?? 0, 2));
    const pageLimit = Math.max(1, Math.min(source.max_pages ?? 10, 50));
    const visited = new Set();
    const queue = [{ url: start.toString(), depth: 0 }];
    const events = [];
    while (queue.length && visited.size < pageLimit) {
        const current = queue.shift();
        if (visited.has(current.url))
            continue;
        visited.add(current.url);
        let html;
        try {
            html = await fetchText(current.url, settings);
        }
        catch (error) {
            console.warn(`Could not read ${current.url}: ${error.message}`);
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
                if (!href)
                    return;
                const link = absoluteUrl(href, current.url);
                if (!link)
                    return;
                const parsed = new URL(link);
                if (parsed.hostname === start.hostname && !visited.has(link)) {
                    queue.push({ url: link, depth: current.depth + 1 });
                }
            });
        }
    }
    return events;
}
