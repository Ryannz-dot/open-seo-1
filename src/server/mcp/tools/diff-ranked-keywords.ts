import { z } from "zod";
import { diffRankedKeywords } from "@/server/features/domain/services/RankedKeywordDiffService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  languageCodeSchema,
  locationCodeSchema,
  projectIdSchema,
} from "@/server/mcp/schemas";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";
import type { DiffKeywordRow } from "@/server/features/domain/services/RankedKeywordDiffService";

const rankedResultTypeSchema = z.enum([
  "organic",
  "paid",
  "featured_snippet",
  "local_pack",
  "ai_overview_reference",
]);

const competitorSchema = z
  .string()
  .min(1)
  .describe("Competitor domain (no protocol/www) or absolute page URL.");

const inputSchema = {
  projectId: projectIdSchema,
  competitor: competitorSchema,
  mode: z
    .enum(["overlap", "gap", "shared"])
    .describe(
      "gap = competitor ranks but project does not; shared = both rank with position delta; overlap = summary counts plus top rows from each bucket.",
    ),
  locationCode: locationCodeSchema.optional(),
  languageCode: languageCodeSchema.optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("Max rows per fetch side (default 200). Two ranked-keyword calls."),
  minSearchVolume: z.number().int().min(0).optional(),
  maxRank: z.number().int().min(1).max(100).optional(),
  excludeBrandTerms: z.array(z.string().min(1).max(80)).min(1).max(10).optional(),
  resultTypes: z.array(rankedResultTypeSchema).min(1).max(5).optional(),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

const DIFF_COLUMNS: McpTableColumn<DiffKeywordRow>[] = [
  { header: "keyword", value: (row) => row.keyword },
  { header: "project rank", value: (row) => row.projectRank },
  { header: "competitor rank", value: (row) => row.competitorRank },
  { header: "delta", value: (row) => row.positionDelta },
  { header: "volume", value: (row) => row.searchVolume },
];

export const diffRankedKeywordsTool = {
  name: "diff_ranked_keywords",
  config: {
    title: "Diff ranked keywords",
    description:
      "Compare ranked keywords between the project domain and a competitor. Uses two DataForSEO ranked-keyword fetches (default limit 200 each) and joins in memory. Modes: gap (competitor-only), shared (both rank, with position delta), overlap (counts plus top rows per bucket). Charges credits for both fetches.",
    inputSchema,
    outputSchema: z
      .object({
        mode: z.string(),
        counts: looseObjectOutputSchema,
        rows: z.array(looseObjectOutputSchema),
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
    if (!context.project.domain) {
      return mcpResponse({
        text: "Set the project domain before comparing ranked keywords.",
        structuredContent: { error: "missing_project_domain" },
      });
    }

    const result = await diffRankedKeywords({
      billing: context.billing,
      projectDomain: context.project.domain,
      competitor: args.competitor,
      projectMarket: context.project,
      mode: args.mode,
      limit: args.limit,
      locationCode: args.locationCode,
      languageCode: args.languageCode,
      minSearchVolume: args.minSearchVolume,
      maxRank: args.maxRank,
      excludeBrandTerms: args.excludeBrandTerms,
      resultTypes: args.resultTypes,
    });

    const meta = buildProjectMeta(
      context,
      args.projectId,
      `/p/${args.projectId}/domain`,
    );

    const summary = `Keyword diff (${result.mode}) for ${result.projectDomain} vs ${result.competitor}: ${result.counts.projectOnly} project-only, ${result.counts.shared} shared, ${result.counts.competitorOnly} competitor-only (limit ${result.limit} per side).`;
    const table =
      result.rows.length > 0
        ? formatMcpTable(result.rows, DIFF_COLUMNS)
        : "No rows in this mode.";

    return mcpResponse({
      text: `${summary}\n${table}`,
      meta,
      structuredContent: {
        mode: result.mode,
        counts: result.counts,
        rows: result.rows,
        projectOnlySample: result.projectOnlySample,
        sharedSample: result.sharedSample,
        competitorOnlySample: result.competitorOnlySample,
      },
    });
  }),
};
