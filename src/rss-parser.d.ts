declare module "rss-parser" {
  interface Item {
    title?: string;
    link?: string;
    isoDate?: string;
    pubDate?: string;
    contentSnippet?: string;
    content?: string;
    summary?: string;
  }
  interface Feed { items: Item[]; }
  class Parser {
    parseString(xml: string): Promise<Feed>;
  }
  export default Parser;
}
