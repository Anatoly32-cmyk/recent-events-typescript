# Recent Events Collector (TypeScript)

Collects recent entries from configured RSS/Atom feeds, YouTube channel feeds, and ordinary HTML pages. Applies filters separately for each source and generates an accessible HTML list.

## Requirements

- Node.js 26.x (the project uses better-sqlite3 13.x, which supports current Node versions)
- npm

## Install and run

Open Command Prompt in this folder and run:
npm install
npm run build
npm start


To use a different TOML file:
node dist/index.js path\to\my-config.toml


For development without building:
npm run dev


The program writes `events.html` and an SQLite database, using the paths in `config.toml`.

## Per-source collection limits

Each `[[sources]]` entry can define its own collection window and result limit:

- `period_hours`: only include items published within this many hours for this source.
- `max_results`: maximum number of matching items to keep from this source.

If either value is omitted from a source, the corresponding value under `[settings]` is used as its default. The `[settings]` values therefore act as defaults, not as a final limit across all sources. For example:

```toml
[settings]
period_hours = 72
max_results = 10

[[sources]]
name = "Example channel"
url = "https://www.youtube.com/@example"
type = "youtube"
enabled = true
period_hours = 24
max_results = 5
```

This example collects up to 5 matching items from that channel, published in the last 24 hours.

## Per-source filters

Each `[[sources]]` entry has its own `[sources.filters]` table:

- `include_title`: at least one term must appear in the title, if the list is non-empty.
- `include_content`: at least one term must appear in the description, if the list is non-empty.
- `include_title_all`: every term must appear in the title.
- `include_content_all`: every term must appear in the description.
- `exclude_keywords`: if any term appears in the title OR description, reject the item.

All matching is case-insensitive. Empty lists impose no restriction. When both title and content include lists are non-empty, both conditions must pass.

## RSS and YouTube

For YouTube, use a channel handle URL (for example `https://www.youtube.com/@handle`), a `/channel/UC...` URL, or the channel RSS feed URL. Handle URLs are resolved from the public channel page before the official uploads feed is read. Alternatively, use the channel's RSS feed URL:

`https://www.youtube.com/feeds/videos.xml?channel_id=YOUR_CHANNEL_ID`

The collector reads only that configured channel feed. It does not query recommendations, related videos, or other channels. Clicking a video link opens YouTube, whose own website may still show recommendations; this program cannot control YouTube's page after navigation.

## Ordinary HTML pages

Set `type = "html"` and provide the page URL. The default `crawl_depth = 0` reads only that exact page and follows no links.

If `crawl_depth` is 1 or 2, the reader follows links only on the same hostname, up to `max_pages`. This generic HTML reader depends on site structure. Configure selectors (`article_selector`, `title_selector`, `content_selector`, `date_selector`, and `link_selector`) for each site. The page must expose a publication date in a parseable `time` element or text. Pages rendered entirely by JavaScript may not be readable by this basic fetcher.

## Important limitations

- RSS/Atom is the most reliable source type because it supplies dates and article URLs in a standard format.
- A generic HTML page does not have a universal article format. Site-specific CSS selectors may be needed.
- The SQLite database records collected URLs and metadata. The current HTML page contains only items matching the configured time window and filters.
- Run the program again whenever you want an updated list. Automatic hourly scheduling can be added separately.
- Respect each website's terms of service and robots policies. Do not use this tool to bypass logins, paywalls, or access controls.
