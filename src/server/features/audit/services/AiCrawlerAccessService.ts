import robotsParser from "robots-parser";
import { fetchRobotsTxtText } from "@/server/lib/audit/discovery";
import { getOrigin } from "@/server/lib/audit/url-utils";

const AI_CRAWLER_AGENTS = [
  "GPTBot",
  "ClaudeBot",
  "PerplexityBot",
  "Google-Extended",
  "Googlebot",
] as const;

export type AiCrawlerAccessAgent = (typeof AI_CRAWLER_AGENTS)[number];

export type AiCrawlerAccessResult = {
  origin: string;
  robotsTxtFound: boolean;
  agents: Array<{
    agent: AiCrawlerAccessAgent;
    allowed: boolean;
    ruleSource: "robots.txt" | "default";
  }>;
  llmsTxt: {
    checked: boolean;
    found: boolean;
    url: string;
  };
};

async function fetchLlmsTxt(origin: string): Promise<{ found: boolean }> {
  try {
    const response = await fetch(`${origin}/llms.txt`, {
      headers: { "User-Agent": "OpenSEO-Audit/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return { found: false };
    const text = (await response.text()).trim();
    return { found: text.length > 0 };
  } catch {
    return { found: false };
  }
}

async function evaluate(input: {
  origin: string;
  samplePath?: string;
  checkLlmsTxt?: boolean;
}): Promise<AiCrawlerAccessResult> {
  const origin = getOrigin(input.origin);
  const sampleUrl = `${origin}${input.samplePath ?? "/"}`;
  const robotsText = await fetchRobotsTxtText(origin);

  const agents = AI_CRAWLER_AGENTS.map((agent) => {
    if (robotsText === null) {
      return { agent, allowed: true, ruleSource: "default" as const };
    }
    const parser = robotsParser(`${origin}/robots.txt`, robotsText);
    const allowed = parser.isAllowed(sampleUrl, agent) ?? true;
    return {
      agent,
      allowed,
      ruleSource: "robots.txt" as const,
    };
  });

  const llmsTxtUrl = `${origin}/llms.txt`;
  const llmsTxt =
    input.checkLlmsTxt === false ?
      { checked: false, found: false, url: llmsTxtUrl }
    : {
        checked: true,
        ...(await fetchLlmsTxt(origin)),
        url: llmsTxtUrl,
      };

  return {
    origin,
    robotsTxtFound: robotsText !== null,
    agents,
    llmsTxt,
  };
}

export const AiCrawlerAccessService = {
  evaluate,
};
