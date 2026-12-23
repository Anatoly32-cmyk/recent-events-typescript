import { writeFile } from "node:fs/promises";
import type { EventItem } from "./types.js";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[ch]!);
}

export async function generateHtml(
  events: EventItem[],
  outputPath: string,
  periodHours: number,
  sourceOrder: string[] = []
): Promise<void> {
  const groups = new Map<string, EventItem[]>();
  for (const event of events) {
    const group = groups.get(event.sourceName) ?? [];
    group.push(event);
    groups.set(event.sourceName, group);
  }

  const orderedEntries: [string, EventItem[]][] = [];
  for (const name of sourceOrder) {
    const items = groups.get(name);
    if (items) {
      orderedEntries.push([name, items]);
      groups.delete(name);
    }
  }
  orderedEntries.push(...groups.entries());

  const sections = orderedEntries.map(([source, items]) => `
    <section aria-labelledby="source-${escapeHtml(source.replace(/[^a-z0-9]+/gi, "-"))}">
      <h2 id="source-${escapeHtml(source.replace(/[^a-z0-9]+/gi, "-"))}">${escapeHtml(source)}</h2>
      <ol>
        ${items.map(event => `
          <li>
            <h3><a href="${escapeHtml(event.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(event.title)}</a></h3>
            <p>${escapeHtml(event.description.slice(0, 500))}</p>
            <p><time datetime="${event.publishedAt.toISOString()}">${event.publishedAt.toLocaleString()}</time></p>
          </li>`).join("")}
      </ol><br>
    </section><br>`).join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Latest events</title>
<style>
body { font-family: system-ui, sans-serif; line-height: 1.5; max-width: 900px; margin: 2rem auto; padding: 0 1rem; }
li { margin-bottom: 1.5rem; }
h3 { font-size: 1.1rem; margin-bottom: .25rem; }
time { color: #444; }
</style>
</head>
<body>
<header>
  <h1>Latest events</h1>
  <p>Published within the last ${periodHours} hours. ${events.length} matching items.</p>
</header>
${sections || "<p>No matching events were found.</p>"}
</body>
</html>`;

  await writeFile(outputPath, html, "utf8");
}
