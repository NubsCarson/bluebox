import type { ReactNode } from "react";
import { marketAt, postAt } from "./content/index.ts";
import { BlogPage, HomePage, MarketPage, PostPage, type SiteProps } from "./Site.tsx";

export function sitePageAt(pathname: string, here: SiteProps): ReactNode | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/") return <HomePage {...here} />;
  if (path === "/blog") return <BlogPage {...here} />;
  const market = marketAt(path);
  if (market !== undefined) return <MarketPage {...here} market={market} />;
  const post = postAt(path);
  if (post !== undefined) return <PostPage {...here} post={post} />;
  return undefined;
}
