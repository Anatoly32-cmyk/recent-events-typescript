import { readFile } from "node:fs/promises";
import { parse } from "smol-toml";
function requireString(value, label) {
    if (typeof value !== "string" || value.trim() === "") {
        throw new Error(`Configuration error: ${label} must be a non-empty string.`);
    }
    return value;
}
export async function loadConfig(path = "config.toml") {
    const text = await readFile(path, "utf8");
    const raw = parse(text);
    if (!raw.settings || !Array.isArray(raw.sources)) {
        throw new Error("config.toml must contain [settings] and at least one [[sources]] entry.");
    }
    const settings = {
        period_hours: Number(raw.settings.period_hours ?? 48),
        max_results: Number(raw.settings.max_results ?? 100),
        output_file: String(raw.settings.output_file ?? "events.html"),
        database_file: String(raw.settings.database_file ?? "events.sqlite"),
        request_timeout_ms: Number(raw.settings.request_timeout_ms ?? 15000),
        user_agent: String(raw.settings.user_agent ?? "RecentEventsCollector/1.0")
    };
    if (!(settings.period_hours > 0) || !(settings.max_results > 0)) {
        throw new Error("period_hours and max_results must be greater than zero.");
    }
    const sources = raw.sources.map((s, i) => {
        const type = String(s.type ?? "rss");
        if (!["rss", "html", "youtube"].includes(type)) {
            throw new Error(`sources[${i}].type must be rss, html, or youtube.`);
        }
        return {
            name: requireString(s.name, `sources[${i}].name`),
            url: requireString(s.url, `sources[${i}].url`),
            type: type,
            enabled: s.enabled !== false,
            period_hours: s.period_hours === undefined ? undefined : Number(s.period_hours),
            max_results: s.max_results === undefined ? undefined : Number(s.max_results),
            crawl_depth: Number(s.crawl_depth ?? 0),
            max_pages: Number(s.max_pages ?? 10),
            article_selector: s.article_selector,
            title_selector: s.title_selector,
            content_selector: s.content_selector,
            date_selector: s.date_selector,
            link_selector: s.link_selector,
            filters: s.filters ?? {}
        };
    });
    for (const [i, source] of sources.entries()) {
        if (source.period_hours !== undefined && !(source.period_hours > 0)) {
            throw new Error(`sources[${i}].period_hours must be greater than zero.`);
        }
        if (source.max_results !== undefined && !(source.max_results > 0)) {
            throw new Error(`sources[${i}].max_results must be greater than zero.`);
        }
    }
    return { settings, sources };
}
