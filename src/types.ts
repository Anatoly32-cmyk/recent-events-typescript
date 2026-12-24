export type SourceType = "rss" | "html" | "youtube";

export interface Filters {
  include_title?: string[];
  include_content?: string[];
  include_title_all?: string[];
  include_content_all?: string[];
  exclude_keywords?: string[];
}

export interface SourceConfig {
  name: string;
  url: string;
  type: SourceType;
  enabled: boolean;
  /** Per-source overrides; fall back to [settings] when omitted. */
  period_hours?: number;
  max_results?: number;
  crawl_depth?: number;
  max_pages?: number;
  article_selector?: string;
  title_selector?: string;
  content_selector?: string;
  date_selector?: string;
  link_selector?: string;
  filters?: Filters;
}

export interface AppSettings {
  period_hours: number;
  max_results: number;
  output_file: string;
  request_timeout_ms: number;
  user_agent: string;
}

export interface AppConfig {
  settings: AppSettings;
  sources: SourceConfig[];
}

export interface EventItem {
  sourceName: string;
  title: string;
  url: string;
  description: string;
  publishedAt: Date;
  upcomingChecked?: boolean;
}
