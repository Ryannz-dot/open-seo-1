import type { createDataforseoClient } from "@/server/lib/dataforseo";
import type { SerpRankProvider } from "@/server/lib/serp/SerpRankProvider";

export function createDataforseoSerpRankProvider(
  client: ReturnType<typeof createDataforseoClient>,
): SerpRankProvider {
  return {
    id: "dataforseo",
    supportsQueuedTasks: true,
    rankCheck: (input) => client.serp.rankCheck(input),
  };
}
