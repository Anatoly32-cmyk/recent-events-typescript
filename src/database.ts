import Database from "better-sqlite3";
import type { EventItem } from "./types.js";

export class EventDatabase {
  private db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        url TEXT PRIMARY KEY,
        source_name TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        published_at TEXT NOT NULL,
        first_seen_at TEXT NOT NULL
      );
    `);
  }

  save(event: EventItem): void {
    this.db.prepare(`
      INSERT INTO events (url, source_name, title, description, published_at, first_seen_at)
      VALUES (@url, @source_name, @title, @description, @published_at, @first_seen_at)
      ON CONFLICT(url) DO UPDATE SET
        source_name=excluded.source_name,
        title=excluded.title,
        description=excluded.description,
        published_at=excluded.published_at
    `).run({
      url: event.url,
      source_name: event.sourceName,
      title: event.title,
      description: event.description,
      published_at: event.publishedAt.toISOString(),
      first_seen_at: new Date().toISOString()
    });
  }

  close(): void {
    this.db.close();
  }
}
