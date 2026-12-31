export interface Faq {
  readonly q: string;
  readonly a: string;
}

export interface Market {
  readonly slug: string;
  readonly name: string;
  readonly keyword: string;
  readonly keywords: readonly string[];
  readonly title: string;
  readonly description: string;
  readonly headline: string;
  readonly sub: string;
  readonly asks: readonly string[];
  readonly points: readonly { readonly title: string; readonly body: string }[];
  readonly faq: readonly Faq[];
  readonly post: string;
}

export type Block =
  | { readonly h2: string }
  | { readonly p: string }
  | { readonly ul: readonly string[] }
  | { readonly ol: readonly string[] };

export interface Post {
  readonly slug: string;
  readonly market: string;
  readonly keyword: string;
  readonly title: string;
  readonly description: string;
  readonly date: string;
  readonly minutes: number;
  readonly summary: string;
  readonly body: readonly Block[];
  readonly faq: readonly Faq[];
  readonly sources: readonly { readonly name: string; readonly url: string }[];
}
