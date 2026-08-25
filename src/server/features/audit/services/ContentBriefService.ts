import { env } from "cloudflare:workers";
import { z } from "zod";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { ProjectContextRepository } from "@/server/features/project-context/repositories/ProjectContextRepository";
import { analyzeHtml } from "@/server/lib/audit/page-analyzer";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import { fetchKeywordMetricsForList } from "@/server/lib/dataforseo/keyword-metrics";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { getIsoCountryCode } from "@/shared/keyword-locations";

const GOANYAPI_BASE = "https://api.goanyapi.com/api/v1";

const top10SerpResponseSchema = z.object({
  code: z.string(),
  message: z.string().optional(),
  data: z
    .object({
      serp: z
        .object({
          results: z
            .array(
              z
                .object({
                  type: z.string(),
                  url: z.string().optional(),
                  questions: z
                    .array(z.object({ title: z.string().optional() }).passthrough())
                    .optional(),
                })
                .passthrough(),
            )
            .optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional(),
});

export type ContentBrief = {
  keyword: string;
  intent: {
    searchVolume: number | null;
    keywordDifficulty: number | null;
    cpc: number | null;
    intent: string | null;
  };
  peopleAlsoAsk: string[];
  competingHeadings: Array<{ url: string; h2s: string[] }>;
  wordCountBand: { min: number; max: number; median: number };
  internalLinks: Array<{ url: string; topic: string | null; role: string | null }>;
};

async function fetchTopSerpUrls(input: {
  keyword: string;
  locationCode: number;
}): Promise<{ urls: string[]; paa: string[] }> {
  const apiKey = env.GOANYAPI_API_KEY?.trim();
  if (!apiKey) {
    return { urls: [], paa: [] };
  }

  const params = new URLSearchParams({
    keyword: input.keyword,
    country: getIsoCountryCode(input.locationCode),
  });
  const response = await fetch(
    `${GOANYAPI_BASE}/top10-serp?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(60_000),
    },
  );
  const payload: unknown = await response.json().catch(() => null);
  const parsed = top10SerpResponseSchema.safeParse(payload);
  if (!parsed.success || parsed.data.code !== "ok") {
    return { urls: [], paa: [] };
  }

  const results = parsed.data.data?.serp?.results ?? [];
  const urls = results
    .filter(
      (row): row is typeof row & { url: string } =>
        row.type === "organic" && typeof row.url === "string",
    )
    .slice(0, 5)
    .map((row) => row.url);
  const paa = results
    .filter((row) => row.type === "questions")
    .flatMap((row) => row.questions ?? [])
    .map((question) => question.title?.trim())
    .filter((title): title is string => Boolean(title));

  return { urls, paa };
}

async function fetchCompetingHeadings(urls: string[]) {
  const competingHeadings: ContentBrief["competingHeadings"] = [];
  const wordCounts: number[] = [];

  for (const url of urls) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "OpenSEO-Audit/1.0" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) continue;
      const html = await response.text();
      const analysis = analyzeHtml(html, url, response.status, 0);
      const h2Matches = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)]
        .map((match) =>
          match[1]?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
        )
        .filter(Boolean)
        .slice(0, 8);
      competingHeadings.push({ url, h2s: h2Matches });
      if (analysis.wordCount > 0) wordCounts.push(analysis.wordCount);
    } catch {
      continue;
    }
  }

  wordCounts.sort((a, b) => a - b);
  const median =
    wordCounts.length === 0 ? 0 : (
      wordCounts[Math.floor(wordCounts.length / 2)] ?? 0
    );
  const min = wordCounts.length === 0 ? 0 : (wordCounts[0] ?? 0);
  const max =
    wordCounts.length === 0 ? 0 : (wordCounts[wordCounts.length - 1] ?? 0);

  return {
    competingHeadings,
    wordCountBand: { min, max, median },
  };
}

async function buildBrief(input: {
  projectId: string;
  keyword: string;
  locationCode: number;
  languageCode: string;
  billingCustomer: BillingCustomerContext;
}): Promise<ContentBrief> {
  const client = createDataforseoClient(input.billingCustomer);
  const metrics = await fetchKeywordMetricsForList(client, {
    keywords: [input.keyword],
    locationCode: input.locationCode,
    languageCode: input.languageCode,
    creditFeature: "keyword_research",
  });
  const metric = metrics[0];

  const { urls, paa } = await fetchTopSerpUrls({
    keyword: input.keyword,
    locationCode: input.locationCode,
  });

  let serpUrls = urls;
  let peopleAlsoAsk = paa;
  if (serpUrls.length === 0) {
    const live = await client.serp.live({
      keyword: input.keyword,
      locationCode: input.locationCode,
      languageCode: input.languageCode,
    });
    serpUrls = live
      .filter(
        (item): item is typeof item & { url: string } =>
          item.type === "organic" && typeof item.url === "string",
      )
      .slice(0, 5)
      .map((item) => item.url);
    peopleAlsoAsk = live
      .filter((item) => item.type === "people_also_ask")
      .map((item) => item.title)
      .filter((title): title is string => Boolean(title));
  }

  const { competingHeadings, wordCountBand } =
    await fetchCompetingHeadings(serpUrls);

  const [keyPages, latestAudit] = await Promise.all([
    ProjectContextRepository.listKeyPages(input.projectId),
    AuditRepository.getLatestAuditForProject(input.projectId),
  ]);

  let internalLinks = keyPages.map((page) => ({
    url: page.url,
    topic: page.topic,
    role: page.role,
  }));

  if (latestAudit?.status === "completed") {
    const auditLinks = await AuditRepository.getLinksForAudit(latestAudit.id);
    const linkedTargets = new Set(
      auditLinks
        .filter((link) => link.isInternal)
        .map((link) => link.targetUrl),
    );
    internalLinks = internalLinks.filter((page) => linkedTargets.has(page.url));
  }

  return {
    keyword: input.keyword,
    intent: {
      searchVolume: metric?.searchVolume ?? null,
      keywordDifficulty: metric?.keywordDifficulty ?? null,
      cpc: metric?.cpc ?? null,
      intent: metric?.intent ?? null,
    },
    peopleAlsoAsk,
    competingHeadings,
    wordCountBand,
    internalLinks,
  };
}

export const ContentBriefService = {
  buildBrief,
};
