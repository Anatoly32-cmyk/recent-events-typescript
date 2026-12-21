import type { EventItem, Filters } from "./types.js";

function hasAny(text: string, words: string[]): boolean {
  return words.length === 0 || words.some(w => text.includes(w.toLocaleLowerCase()));
}

function hasAll(text: string, words: string[]): boolean {
  return words.length === 0 || words.every(w => text.includes(w.toLocaleLowerCase()));
}

export function passesFilters(event: EventItem, filters: Filters = {}): boolean {
  const title = event.title.toLocaleLowerCase();
  const content = event.description.toLocaleLowerCase();
  const combined = `${title}\n${content}`;

  if ((filters.exclude_keywords ?? []).some(w => combined.includes(w.toLocaleLowerCase()))) {
    return false;
  }
  if (!hasAny(title, filters.include_title ?? [])) return false;
  if (!hasAny(content, filters.include_content ?? [])) return false;
  if (!hasAll(title, filters.include_title_all ?? [])) return false;
  if (!hasAll(content, filters.include_content_all ?? [])) return false;

  return true;
}
