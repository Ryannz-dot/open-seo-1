import type { BillingCustomerContext } from "@/server/billing/subscription";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import { buildRankedKeywordsScopeFilter } from "@/server/lib/dataforseo/researchScopeFilters";
import { parseResearchTargetOrThrow } from "@/server/lib/domainUtils";
import { readPath } from "@/server/mcp/table";
import { resolveLabsMarket } from "@/shared/keyword-locations";
import {
  assertLabsLocationCode,
  assertLanguageForLocation,
} from "@/server/lib/market";

export type RankedKeywordDiffMode = "overlap" | "gap" | "shared";

export type DiffKeywordRow = {
  keyword: string;
  projectRank: number | null;
  competitorRank: number | null;
  positionDelta: number | null;
  searchVolume: number | null;
  url: string | null;
  competitorUrl: string | null;
};

type NormalizedRow = {
  keyword: string;
  rank: number | null;
  volume: number | null;
  url: string | null;
};

function toRow(item: unknown): NormalizedRow {
  const keyword = String(
    readPath(item, "keyword_data", "keyword") ??
      readPath(item, "keyword") ??
      "",
  ).trim();
  const rankRaw =
    readPath(item, "ranked_serp_element", "serp_item", "rank_absolute") ??
    readPath(item, "ranked_serp_element", "rank_absolute") ??
    readPath(item, "rank_absolute");
  const rank =
    typeof rankRaw === "number" && Number.isFinite(rankRaw) ? rankRaw : null;
  const volumeRaw = readPath(
    item,
    "keyword_data",
    "keyword_info",
    "search_volume",
  );
  const volume =
    typeof volumeRaw === "number" && Number.isFinite(volumeRaw)
      ? volumeRaw
      : null;
  const url =
    (readPath(item, "ranked_serp_element", "serp_item", "url") ??
      readPath(item, "ranked_serp_element", "url") ??
      null) as string | null;
  return { keyword, rank, volume, url };
}

function normalizeKeyword(keyword: string): string {
  return keyword.trim().toLowerCase();
}

function buildFilters(args: {
  minSearchVolume?: number;
  maxRank?: number;
  excludeBrandTerms?: string[];
  scopeFilter?: ReturnType<typeof buildRankedKeywordsScopeFilter>;
}): unknown[] | undefined {
  const filters: unknown[] = [];
  let conditionCount = 0;
  if (args.scopeFilter) {
    for (const clause of args.scopeFilter.clauses) {
      if (filters.length > 0) filters.push("and");
      filters.push(clause);
    }
    conditionCount += args.scopeFilter.conditionCount;
  }
  if (args.minSearchVolume != null) {
    if (filters.length > 0) filters.push("and");
    filters.push([
      "keyword_data.keyword_info.search_volume",
      ">=",
      args.minSearchVolume,
    ]);
    conditionCount += 1;
  }
  if (args.maxRank != null) {
    if (filters.length > 0) filters.push("and");
    filters.push([
      "ranked_serp_element.serp_item.rank_absolute",
      "<=",
      args.maxRank,
    ]);
    conditionCount += 1;
  }
  if (args.excludeBrandTerms != null) {
    for (const term of args.excludeBrandTerms) {
      if (filters.length > 0) filters.push("and");
      filters.push(["keyword_data.keyword", "not_ilike", `%${term}%`]);
      conditionCount += 1;
    }
  }
  return filters.length > 0 ? filters : undefined;
}

async function fetchRanked(
  client: ReturnType<typeof createDataforseoClient>,
  target: string,
  market: { locationCode: number; languageCode: string },
  args: {
    limit: number;
    minSearchVolume?: number;
    maxRank?: number;
    excludeBrandTerms?: string[];
    scopeFilter?: ReturnType<typeof buildRankedKeywordsScopeFilter>;
    resultTypes?: Array<
      | "organic"
      | "paid"
      | "featured_snippet"
      | "local_pack"
      | "ai_overview_reference"
    >;
  },
): Promise<Map<string, NormalizedRow>> {
  const response = await client.domain.rankedKeywords({
    target,
    locationCode: market.locationCode,
    languageCode: market.languageCode,
    limit: args.limit,
    orderBy: ["keyword_data.keyword_info.search_volume,desc"],
    filters: buildFilters(args),
    itemTypes: args.resultTypes,
  });
  const map = new Map<string, NormalizedRow>();
  for (const item of response.items) {
    const row = toRow(item);
    if (!row.keyword) continue;
    map.set(normalizeKeyword(row.keyword), row);
  }
  return map;
}

export type RankedKeywordDiffResult = {
  mode: RankedKeywordDiffMode;
  projectDomain: string;
  competitor: string;
  limit: number;
  counts: {
    projectOnly: number;
    shared: number;
    competitorOnly: number;
  };
  rows: DiffKeywordRow[];
  projectOnlySample: DiffKeywordRow[];
  sharedSample: DiffKeywordRow[];
  competitorOnlySample: DiffKeywordRow[];
};

export async function diffRankedKeywords(input: {
  billing: BillingCustomerContext;
  projectDomain: string;
  competitor: string;
  projectMarket: { locationCode: number; languageCode: string };
  mode: RankedKeywordDiffMode;
  limit?: number;
  locationCode?: number;
  languageCode?: string;
  minSearchVolume?: number;
  maxRank?: number;
  excludeBrandTerms?: string[];
  resultTypes?: Array<
    | "organic"
    | "paid"
    | "featured_snippet"
    | "local_pack"
    | "ai_overview_reference"
  >;
}): Promise<RankedKeywordDiffResult> {
  const limit = Math.min(input.limit ?? 200, 200);
  const market = resolveLabsMarket(
    {
      locationCode: input.locationCode,
      languageCode: input.languageCode,
    },
    input.projectMarket,
  );
  assertLabsLocationCode(market.locationCode);
  assertLanguageForLocation(market.locationCode, market.languageCode);

  const projectTarget = parseResearchTargetOrThrow(input.projectDomain);
  const competitorTarget = parseResearchTargetOrThrow(input.competitor);
  const client = createDataforseoClient(input.billing);

  const filterArgs = {
    limit,
    minSearchVolume: input.minSearchVolume,
    maxRank: input.maxRank,
    excludeBrandTerms: input.excludeBrandTerms,
    resultTypes: input.resultTypes,
  };

  const [projectMap, competitorMap] = await Promise.all([
    fetchRanked(client, projectTarget.hostname, market, {
      ...filterArgs,
      scopeFilter: buildRankedKeywordsScopeFilter(projectTarget),
    }),
    fetchRanked(client, competitorTarget.hostname, market, {
      ...filterArgs,
      scopeFilter: buildRankedKeywordsScopeFilter(competitorTarget),
    }),
  ]);

  const projectOnly: DiffKeywordRow[] = [];
  const shared: DiffKeywordRow[] = [];
  const competitorOnly: DiffKeywordRow[] = [];

  for (const [key, projectRow] of projectMap) {
    const competitorRow = competitorMap.get(key);
    if (competitorRow) {
      const positionDelta =
        projectRow.rank != null && competitorRow.rank != null
          ? competitorRow.rank - projectRow.rank
          : null;
      shared.push({
        keyword: projectRow.keyword,
        projectRank: projectRow.rank,
        competitorRank: competitorRow.rank,
        positionDelta,
        searchVolume: projectRow.volume ?? competitorRow.volume,
        url: projectRow.url,
        competitorUrl: competitorRow.url,
      });
    } else {
      projectOnly.push({
        keyword: projectRow.keyword,
        projectRank: projectRow.rank,
        competitorRank: null,
        positionDelta: null,
        searchVolume: projectRow.volume,
        url: projectRow.url,
        competitorUrl: null,
      });
    }
  }

  for (const [key, competitorRow] of competitorMap) {
    if (!projectMap.has(key)) {
      competitorOnly.push({
        keyword: competitorRow.keyword,
        projectRank: null,
        competitorRank: competitorRow.rank,
        positionDelta: null,
        searchVolume: competitorRow.volume,
        url: null,
        competitorUrl: competitorRow.url,
      });
    }
  }

  const sortByVolume = (a: DiffKeywordRow, b: DiffKeywordRow) =>
    (b.searchVolume ?? 0) - (a.searchVolume ?? 0);
  projectOnly.sort(sortByVolume);
  shared.sort(sortByVolume);
  competitorOnly.sort(sortByVolume);

  const sampleLimit = 25;
  let rows: DiffKeywordRow[] = [];
  if (input.mode === "gap") {
    rows = competitorOnly.slice(0, limit);
  } else if (input.mode === "shared") {
    rows = shared.slice(0, limit);
  } else {
    rows = [
      ...projectOnly.slice(0, sampleLimit),
      ...shared.slice(0, sampleLimit),
      ...competitorOnly.slice(0, sampleLimit),
    ];
  }

  return {
    mode: input.mode,
    projectDomain: input.projectDomain,
    competitor: input.competitor,
    limit,
    counts: {
      projectOnly: projectOnly.length,
      shared: shared.length,
      competitorOnly: competitorOnly.length,
    },
    rows,
    projectOnlySample: projectOnly.slice(0, sampleLimit),
    sharedSample: shared.slice(0, sampleLimit),
    competitorOnlySample: competitorOnly.slice(0, sampleLimit),
  };
}
