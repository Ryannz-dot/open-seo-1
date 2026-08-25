import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import { AppError } from "@/server/lib/errors";
import { estimateRankCheckCredits, devicesCount } from "@/shared/rank-tracking";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";

export type GscOpportunityKeyword = {
  keyword: string;
  targetUrl?: string | null;
};

export type PromoteGscOpportunitiesInput = {
  projectId: string;
  projectMarket: { locationCode: number; languageCode: string };
  projectDomain: string | null;
  keywords: GscOpportunityKeyword[];
  trackerId?: string;
};

export type PromoteGscOpportunitiesResult = {
  trackerId: string;
  config: RankTrackingConfig;
  requested: number;
  added: number;
  addedIds: string[];
  liveCheckEstimate: {
    costUsd: number;
    costCredits: number;
    keywordCount: number;
    totalChecks: number;
  };
};

async function resolveTracker(
  input: PromoteGscOpportunitiesInput,
): Promise<RankTrackingConfig> {
  if (input.trackerId) {
    const config = await RankTrackingRepository.getConfigById({
      configId: input.trackerId,
      projectId: input.projectId,
    });
    if (!config) {
      throw new AppError("NOT_FOUND", "Rank tracking config not found");
    }
    return config;
  }

  const domain = input.projectDomain?.trim();
  if (!domain) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Provide a trackerId or set the project's domain first",
    );
  }

  return RankTrackingService.createConfig({
    projectId: input.projectId,
    projectMarket: input.projectMarket,
    domain,
    serpDepth: 40,
    scheduleInterval: "manual",
    devices: "mobile",
  });
}

export async function promoteGscOpportunitiesToTracker(
  input: PromoteGscOpportunitiesInput,
): Promise<PromoteGscOpportunitiesResult> {
  const config = await resolveTracker(input);
  const requested = input.keywords.length;

  const addResult = await RankTrackingService.addKeywords(
    config.id,
    input.projectId,
    input.keywords,
    { kind: "direct_user_action" },
  );

  const persistedCount = await RankTrackingRepository.getKeywordCountForConfig(
    config.id,
  );
  const liveCheckEstimate = estimateRankCheckCredits(
    persistedCount,
    config.devices,
    config.serpDepth,
    "live",
  );
  const totalChecks = persistedCount * devicesCount(config.devices);

  return {
    trackerId: config.id,
    config,
    requested,
    added: addResult.added,
    addedIds: addResult.addedIds,
    liveCheckEstimate: {
      costUsd: liveCheckEstimate.costUsd,
      costCredits: liveCheckEstimate.costCredits,
      keywordCount: persistedCount,
      totalChecks,
    },
  };
}
