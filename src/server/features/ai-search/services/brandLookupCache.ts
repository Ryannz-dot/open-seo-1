import { buildCacheKey, getCached } from "@/server/lib/r2-cache";
import { parseResearchTarget } from "@/shared/researchScope";
import { detectTarget } from "@/shared/targetDetection";
import {
  brandLookupResultSchema,
  type BrandLookupResult,
} from "@/types/schemas/ai-search";

/**
 * Cache-only brand lookup for public report shares. Never calls DataForSEO —
 * returns null when no valid cached entry exists.
 */
export async function getBrandLookupFromCache(input: {
  organizationId: string;
  projectId: string;
  query: string;
  locationCode: number;
  languageCode: string;
}): Promise<BrandLookupResult | null> {
  const detected = detectTarget(input.query);
  const parsed =
    detected.type === "domain" ? parseResearchTarget(input.query) : null;
  const researchTarget = parsed?.ok ? parsed.target : null;

  const cacheKey = await buildCacheKey("ai-search:brand-lookup", {
    organizationId: input.organizationId,
    projectId: input.projectId,
    targetType: detected.type,
    targetValue: detected.value.toLowerCase(),
    competitors: "",
    locationCode: input.locationCode,
    languageCode: input.languageCode,
    scope: researchTarget?.scope ?? null,
    path:
      researchTarget?.scope === "exact_url" ||
      researchTarget?.scope === "subfolder"
        ? researchTarget.path
        : "",
  });

  const cached = brandLookupResultSchema.safeParse(await getCached(cacheKey));
  if (!cached.success) return null;

  return {
    ...cached.data,
    query: input.query,
    resolvedTarget: researchTarget?.display ?? detected.value,
  };
}
