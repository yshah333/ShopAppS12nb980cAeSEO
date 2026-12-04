/**
 * Versioned registry of search, AI-retrieval, user-directed and training
 * crawler tokens (requirements G02, 11.01).
 *
 * VERIFICATION STATUS: compiled from the vendors' published crawler
 * documentation (URLs below) as known to the development team; NOT yet
 * re-verified live for this release (the build environment could not reach
 * vendor sites). Re-verify every quarter and bump REGISTRY_VERSION.
 *
 * We evaluate the merchant's robots.txt rules for each token. We never infer
 * access by spoofing a user-agent, and a blocked bot is reported as an access
 * issue only — never as "zero AI visibility" (11.05).
 */
export type BotPurpose = "search" | "ai_retrieval" | "user_directed" | "training";

export interface BotDefinition {
  token: string; // robots.txt product token
  vendor: string;
  purpose: BotPurpose;
  surfaces: string; // what the bot feeds
  source: string; // vendor documentation
  scored: boolean; // included in GEO "access" dimension
}

export const REGISTRY_VERSION = "2026.12-1";
export const REGISTRY_REVIEWED = { date: "2026-12-04", liveVerified: false };

export const AI_BOTS: BotDefinition[] = [
  { token: "Googlebot", vendor: "Google", purpose: "search", surfaces: "Google Search, AI Overviews, AI Mode", source: "https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers", scored: true },
  { token: "Bingbot", vendor: "Microsoft", purpose: "search", surfaces: "Bing, Microsoft Copilot grounding", source: "https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0", scored: true },
  { token: "OAI-SearchBot", vendor: "OpenAI", purpose: "ai_retrieval", surfaces: "ChatGPT search results", source: "https://platform.openai.com/docs/bots", scored: true },
  { token: "ChatGPT-User", vendor: "OpenAI", purpose: "user_directed", surfaces: "Pages fetched for a ChatGPT user's request", source: "https://platform.openai.com/docs/bots", scored: true },
  { token: "Claude-SearchBot", vendor: "Anthropic", purpose: "ai_retrieval", surfaces: "Claude search results", source: "https://support.claude.com/en/articles/8896518", scored: true },
  { token: "Claude-User", vendor: "Anthropic", purpose: "user_directed", surfaces: "Pages fetched for a Claude user's request", source: "https://support.claude.com/en/articles/8896518", scored: true },
  { token: "PerplexityBot", vendor: "Perplexity", purpose: "ai_retrieval", surfaces: "Perplexity answers", source: "https://docs.perplexity.ai/guides/bots", scored: true },
  { token: "Perplexity-User", vendor: "Perplexity", purpose: "user_directed", surfaces: "Pages fetched for a Perplexity user's request", source: "https://docs.perplexity.ai/guides/bots", scored: true },
  { token: "Applebot", vendor: "Apple", purpose: "search", surfaces: "Siri, Spotlight, Safari suggestions", source: "https://support.apple.com/en-us/119829", scored: true },
  { token: "DuckAssistBot", vendor: "DuckDuckGo", purpose: "ai_retrieval", surfaces: "DuckDuckGo AI-assisted answers", source: "https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot", scored: false },
  { token: "GPTBot", vendor: "OpenAI", purpose: "training", surfaces: "Model training (merchant choice)", source: "https://platform.openai.com/docs/bots", scored: false },
  { token: "ClaudeBot", vendor: "Anthropic", purpose: "training", surfaces: "Model training (merchant choice)", source: "https://support.claude.com/en/articles/8896518", scored: false },
  { token: "Google-Extended", vendor: "Google", purpose: "training", surfaces: "Gemini training/grounding control token (merchant choice)", source: "https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers", scored: false },
  { token: "Applebot-Extended", vendor: "Apple", purpose: "training", surfaces: "Apple model training control token (merchant choice)", source: "https://support.apple.com/en-us/119829", scored: false },
  { token: "CCBot", vendor: "Common Crawl", purpose: "training", surfaces: "Open web dataset used by many models (merchant choice)", source: "https://commoncrawl.org/ccbot", scored: false },
  { token: "Meta-ExternalAgent", vendor: "Meta", purpose: "training", surfaces: "Meta AI training (merchant choice)", source: "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers", scored: false },
];

export const PURPOSE_LABEL: Record<BotPurpose, string> = {
  search: "Search engine",
  ai_retrieval: "AI search / retrieval",
  user_directed: "User-directed fetch",
  training: "Model training",
};
