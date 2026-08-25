import { z } from "zod";
import { MAX_TRACKED_KEYWORD_LENGTH } from "@/shared/rank-tracking";
import { promoteGscOpportunitiesToTracker } from "@/server/features/rank-tracking/services/promoteGscOpportunities";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";

const keywordSchema = z.object({
  keyword: z.string().min(1).max(MAX_TRACKED_KEYWORD_LENGTH),
  targetUrl: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional GSC landing page URL to track as the keyword's target page.",
    ),
});

const inputSchema = {
  projectId: projectIdSchema,
  trackerId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Rank tracker ID from get_rank_tracker. When omitted, creates a manual tracker for the project domain.",
    ),
  keywords: z
    .array(keywordSchema)
    .min(1)
    .max(2000)
    .describe(
      "GSC opportunity keywords to add, typically from striking-distance queries. Existing keywords are skipped.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const promoteGscOpportunitiesToTrackerTool = {
  name: "promote_gsc_opportunities_to_tracker",
  config: {
    title: "Promote GSC opportunities to rank tracker",
    description:
      "Add Search Console opportunity keywords to a rank tracker, optionally recording the GSC landing page as targetUrl. Creates a manual tracker for the project domain when trackerId is omitted. The mutation itself uses no credits and does not start a check; use estimate_rank_tracker_cost or run_rank_tracker afterward. Existing keywords are skipped.",
    inputSchema,
    outputSchema: z
      .object({
        trackerId: z.string(),
        requested: z.number(),
        added: z.number(),
        addedIds: z.array(z.string()),
        liveCheckEstimate: z.object({
          costUsd: z.number(),
          costCredits: z.number(),
          keywordCount: z.number(),
          totalChecks: z.number(),
        }),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const result = await promoteGscOpportunitiesToTracker({
      projectId: args.projectId,
      projectMarket: context.project,
      projectDomain: context.project.domain,
      keywords: args.keywords,
      trackerId: args.trackerId,
    });

    const { costUsd, costCredits, keywordCount, totalChecks } =
      result.liveCheckEstimate;
    const requested = args.keywords.length;

    return mcpResponse({
      text: `Added ${result.added} of ${requested} requested keyword${requested === 1 ? "" : "s"} to tracker ${result.trackerId}. No check was started and no credits were used. A live check for all ${keywordCount} tracked keyword${keywordCount === 1 ? "" : "s"} would cost ~$${costUsd.toFixed(4)} (${costCredits} credits, ${totalChecks} SERP checks). Use run_rank_tracker to check now.`,
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/rank-tracking/${result.trackerId}`,
      ),
      structuredContent: {
        trackerId: result.trackerId,
        requested,
        added: result.added,
        addedIds: result.addedIds,
        liveCheckEstimate: result.liveCheckEstimate,
      },
    });
  }),
};
