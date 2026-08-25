import { env } from "cloudflare:workers";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { GscService } from "@/server/features/gsc/services/GscService";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import type { RankCheckResult } from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import { createDataforseoSerpRankProvider } from "@/server/lib/serp/dataforseoSerpRankProvider";
import { createGoanyapiSerpRankProvider } from "@/server/lib/serp/goanyapiSerpRankProvider";
import { createGscSerpRankProvider } from "@/server/lib/serp/gscSerpRankProvider";

export type SerpRankProviderId = "dataforseo" | "goanyapi" | "gsc";

export interface SerpRankCheckInput {
  keyword: string;
  keywordId: string;
  locationCode: number;
  languageCode: string;
  locationName?: string;
  device: "desktop" | "mobile";
  targetDomain: string;
  depth: number;
}

export interface SerpRankProvider {
  id: SerpRankProviderId;
  /** Queued task_post collection is only implemented for DataForSEO. */
  supportsQueuedTasks: boolean;
  rankCheck(input: SerpRankCheckInput): Promise<RankCheckResult>;
}

export function resolveSerpRankProviderIdFromEnv(): SerpRankProviderId {
  const raw = env.SERP_PROVIDER?.trim().toLowerCase();
  if (raw === "goanyapi" || raw === "gsc") return raw;
  return "dataforseo";
}

export function resolveSerpRankProvider(input: {
  billingCustomer: BillingCustomerContext;
  projectId: string;
}): SerpRankProvider {
  const id = resolveSerpRankProviderIdFromEnv();
  switch (id) {
    case "goanyapi":
      return createGoanyapiSerpRankProvider();
    case "gsc":
      return createGscSerpRankProvider({
        projectId: input.projectId,
        gsc: GscService,
      });
    default:
      return createDataforseoSerpRankProvider(
        createDataforseoClient(input.billingCustomer),
      );
  }
}

export function assertSerpRankProviderConfigured(
  providerId: SerpRankProviderId = resolveSerpRankProviderIdFromEnv(),
): void {
  if (providerId === "goanyapi" && !env.GOANYAPI_API_KEY?.trim()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "GOANYAPI_API_KEY is required when SERP_PROVIDER=goanyapi",
    );
  }
}
