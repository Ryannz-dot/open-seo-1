import type { RankCheckResult } from "@/server/lib/dataforseo/serp";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import type {
  SerpRankCheckInput,
  SerpRankProvider,
} from "@/server/lib/serp/SerpRankProvider";

type GscPerformanceQuery = {
  getPerformance: (input: {
    projectId: string;
    startDate?: string;
    endDate?: string;
    dimensions?: Array<"query" | "page">;
    filters?: Array<{
      dimension: "query" | "page";
      operator: "equals" | "contains" | "notContains";
      expression: string;
    }>;
    rowLimit?: number;
  }) => Promise<{
    rows: Array<{
      keys?: string[];
      position: number;
      clicks: number;
      impressions: number;
    }>;
  }>;
};

function formatGscDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function domainMatchesTarget(url: string, targetDomain: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    const target = targetDomain.toLowerCase();
    return host === target || host.endsWith(`.${target}`);
  } catch {
    return false;
  }
}

export function createGscSerpRankProvider(input: {
  projectId: string;
  gsc: GscPerformanceQuery;
}): SerpRankProvider {
  return {
    id: "gsc",
    supportsQueuedTasks: false,
    rankCheck: (check) =>
      fetchGscRankCheck({
        ...input,
        check,
      }),
  };
}

async function fetchGscRankCheck(input: {
  projectId: string;
  gsc: GscPerformanceQuery;
  check: SerpRankCheckInput;
}): Promise<RankCheckResult> {
  const endDate = new Date();
  endDate.setUTCDate(endDate.getUTCDate() - 3);
  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - 27);

  let rows: Awaited<
    ReturnType<GscPerformanceQuery["getPerformance"]>
  >["rows"];
  try {
    ({ rows } = await input.gsc.getPerformance({
      projectId: input.projectId,
      startDate: formatGscDate(startDate),
      endDate: formatGscDate(endDate),
      dimensions: ["query", "page"],
      filters: [
        {
          dimension: "query",
          operator: "equals",
          expression: input.check.keyword,
        },
      ],
      rowLimit: 250,
    }));
  } catch (error) {
    if (error instanceof GscNotConnectedError) {
      return {
        keywordId: input.check.keywordId,
        keyword: input.check.keyword,
        position: null,
        url: null,
        serpFeatures: ["gsc_not_connected"],
      };
    }
    throw error;
  }

  const matches = rows
    .filter((row) => {
      const pageUrl = row.keys?.[1];
      return (
        typeof pageUrl === "string" &&
        domainMatchesTarget(pageUrl, input.check.targetDomain)
      );
    })
    .sort((a, b) => a.position - b.position);

  const best = matches[0];
  return {
    keywordId: input.check.keywordId,
    keyword: input.check.keyword,
    position: best ? Math.round(best.position) : null,
    url: best?.keys?.[1] ?? null,
    serpFeatures: ["search_console"],
  };
}
