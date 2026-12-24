import { loadConfig } from "./config.js";
import { passesFilters } from "./filter.js";
import { EventDatabase } from "./database.js";
import { isUpcomingYouTubeVideo, readHtml, readRss, readYouTube } from "./readers.js";
import { generateHtml } from "./html.js";
import type { EventItem } from "./types.js";

async function main(): Promise<void> {
  const configPath = process.argv[2] ?? "config.toml";
  const config = await loadConfig(configPath);
  const db = new EventDatabase(config.settings.database_file);

  try {
    const collected: EventItem[] = [];

    for (const source of config.sources) {
      if (!source.enabled) continue;
      const periodHours = source.period_hours ?? config.settings.period_hours;
      const maxResults = source.max_results ?? config.settings.max_results;
      const now = new Date();
      const cutoff = new Date(now.getTime() - periodHours * 60 * 60 * 1000);
      console.log(`Reading: ${source.name} (last ${periodHours} hours, max ${maxResults})`);

      try {
        const items = source.type === "html"
          ? await readHtml(source, config.settings)
          : source.type === "youtube"
            ? await readYouTube(source, config.settings)
            : await readRss(source, config.settings);

        const candidateItems = items
          .filter(item => item.publishedAt >= cutoff && item.publishedAt <= now)
          .filter(item => passesFilters(item, source.filters))
          .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());

        const sourceItems: EventItem[] = [];
        for (const item of candidateItems) {
          if (sourceItems.length >= maxResults) break;
          if (source.type === "youtube" && await isUpcomingYouTubeVideo(item.url, config.settings, now)) {
            console.log(`Skipping upcoming YouTube event: ${item.title}`);
            continue;
          }
          sourceItems.push(item);
        }

        for (const item of sourceItems) {
          collected.push(item);
          db.save(item);
        }
      } catch (error) {
        console.error(`Source failed (${source.name}):`, (error as Error).message);
      }
    }

    const unique = new Map<string, EventItem>();
    for (const event of collected) unique.set(event.url, event);

    const sorted = [...unique.values()]
      .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());

    // The HTML heading reports the broadest configured time window.
    const displayPeriodHours = Math.max(
      config.settings.period_hours,
      ...config.sources.filter(source => source.enabled).map(source => source.period_hours ?? config.settings.period_hours)
    );
    const sourceOrder = config.sources
      .filter(source => source.enabled)
      .map(source => source.name);
    await generateHtml(sorted, config.settings.output_file, displayPeriodHours, sourceOrder);
    console.log(`Done. ${sorted.length} events written to ${config.settings.output_file}`);
  } finally {
    db.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
