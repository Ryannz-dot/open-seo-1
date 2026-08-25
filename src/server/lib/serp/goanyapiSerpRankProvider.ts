import { z } from "zod";
import { env } from "cloudflare:workers";
import type { RankCheckResult } from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import type {
  SerpRankCheckInput,
  SerpRankProvider,
} from "@/server/lib/serp/SerpRankProvider";
import { getIsoCountryCode } from "@/shared/keyword-locations";

const GOANYAPI_BASE = "https://api.goanyapi.com/api/v1";

const organicResultSchema = z
  .object({
    link: z.string().optional(),
    rank: z.number().optional(),
    global_rank: z.number().optional(),
  })
  .passthrough();

const goanyapiSerpResponseSchema = z.object({
  code: z.string(),
  message: z.string().optional(),
  data: z
    .object({
      result: z
        .object({
          organic: z.array(organicResultSchema).optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional(),
});

function domainMatchesTarget(domain: string, targetDomain: string): boolean {
  const target = targetDomain.toLowerCase();
  const host = domain.toLowerCase();
  return host === target || host.endsWith(`.${target}`);
}

function extractDomain(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function collectSerpFeatures(result: Record<string, unknown> | undefined): string[] {
  const features = new Set<string>();
  if (!result) return [];
  if (Array.isArray(result.organic) && result.organic.length > 0) {
    features.add("organic");
  }
  if (Array.isArray(result.images) && result.images.length > 0) {
    features.add("images");
  }
  if (Array.isArray(result.related) && result.related.length > 0) {
    features.add("related_searches");
  }
  return [...features];
}

export function createGoanyapiSerpRankProvider(): SerpRankProvider {
  return {
    id: "goanyapi",
    supportsQueuedTasks: false,
    rankCheck: fetchGoanyapiRankCheck,
  };
}

async function fetchGoanyapiRankCheck(
  input: SerpRankCheckInput,
): Promise<RankCheckResult> {
  const apiKey = env.GOANYAPI_API_KEY?.trim();
  if (!apiKey) {
    throw new AppError(
      "INTERNAL_ERROR",
      "GOANYAPI_API_KEY is required when SERP_PROVIDER=goanyapi",
    );
  }

  const params = new URLSearchParams({
    q: input.keyword,
    gl: getIsoCountryCode(input.locationCode),
    hl: input.languageCode,
    device: input.device,
    browser: "chrome",
    search_type: "web",
    safe: "off",
  });

  const response = await fetch(`${GOANYAPI_BASE}/serp?${params.toString()}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(60_000),
  });

  const payload: unknown = await response.json().catch(() => null);
  const parsed = goanyapiSerpResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      "GoAnyAPI SERP response failed validation",
    );
  }

  if (!response.ok || parsed.data.code !== "ok") {
    throw new AppError(
      "INTERNAL_ERROR",
      parsed.data.message ?? `GoAnyAPI SERP failed (${response.status})`,
    );
  }

  const organic = parsed.data.data?.result?.organic ?? [];
  const target = input.targetDomain.toLowerCase();
  const match = organic.find((item) => {
    if (!item.link) return false;
    const domain = extractDomain(item.link);
    return domain != null && domainMatchesTarget(domain, target);
  });

  return {
    keywordId: input.keywordId,
    keyword: input.keyword,
    position: match?.rank ?? match?.global_rank ?? null,
    url: match?.link ?? null,
    serpFeatures: parsed.data.data?.result
      ? collectSerpFeatures(parsed.data.data.result)
      : [],
  };
}
