import { z } from "zod";
import { GscService, isExpectedGrantFailure } from "@/server/features/gsc/services/GscService";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import {
  buildCannibalizationRows,
  toTrackedKeywordMap,
} from "@/server/features/gsc/searchPerformanceReport";
import {
  resolveDateRange,
  GSC_DATE_RANGES,
  GSC_SEARCH_TYPES,
  type GscPerformanceFilter,
} from "@/server/features/gsc/searchAnalytics";
import { GSC_DEVICES } from "@/types/schemas/search-performance";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";
import { projectIdSchema } from "@/server/mcp/schemas";

const CANNIBALIZATION_FETCH_LIMIT = 1000;
const TEXT_SUMMARY_ROWS = 15;

type CannibalizationRow = ReturnType<typeof buildCannibalizationRows>[number];

const COLUMNS: McpTableColumn<CannibalizationRow>[] = [
  { header: "query", value: (row) => row.query },
  {
    header: "urls_with_clicks",
    value: (row) => row.pages.filter((page) => page.clicks > 0).length,
  },
  { header: "total_clicks", value: (row) => row.totalClicks },
  {
    header: "top_page",
    value: (row) => row.pages[0]?.url ?? "—",
  },
  {
    header: "tracked",
    value: (row) => (row.tracked ? "yes" : "no"),
  },
  {
    header: "target_url",
    value: (row) => row.targetUrl ?? "—",
  },
];

const filterSchema = z.object({
  dimension: z.enum(["device", "country"]),
  operator: z.enum(["equals"]).default("equals"),
  expression: z.string().min(1),
});

const inputSchema = {
  projectId: projectIdSchema,
  dateRange: z
    .enum(GSC_DATE_RANGES)
    .optional()
    .describe("Convenience window (default last_28_days)."),
  device: z.enum(GSC_DEVICES).optional(),
  country: z
    .string()
    .length(3)
    .transform((value) => value.toLowerCase())
    .optional(),
  type: z.enum(GSC_SEARCH_TYPES).optional().describe("Search type (default web)."),
  rowLimit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("Max cannibalized queries to return (default 100)."),
  filters: z.array(filterSchema).max(5).optional(),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

function buildFilters(args: Args): GscPerformanceFilter[] {
  const filters: GscPerformanceFilter[] = [];
  if (args.device) {
    filters.push({
      dimension: "device",
      operator: "equals",
      expression: args.device,
    });
  }
  if (args.country) {
    filters.push({
      dimension: "country",
      operator: "equals",
      expression: args.country,
    });
  }
  if (args.filters) {
    for (const filter of args.filters) {
      filters.push({
        dimension: filter.dimension,
        operator: filter.operator,
        expression: filter.expression,
      });
    }
  }
  return filters;
}

export const getKeywordCannibalizationTool = {
  name: "get_keyword_cannibalization",
  config: {
    title: "Get keyword cannibalization",
    description:
      "Find Search Console queries whose clicks are split across multiple URLs (cannibalization). Joins tracked rank-tracking keywords when present, including optional targetUrl. Read-only; uses no credits.",
    inputSchema,
    outputSchema: z
      .object({
        ok: z.boolean(),
        rowCount: z.number().optional(),
        rows: z.array(z.unknown()).optional(),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const { startDate, endDate } = resolveDateRange({
      dateRange: args.dateRange ?? "last_28_days",
    });
    const filters = buildFilters(args);

    try {
      const [performance, trackedKeywords] = await Promise.all([
        GscService.getPerformance({
          projectId: args.projectId,
          startDate,
          endDate,
          dimensions: ["query", "page"],
          filters,
          rowLimit: CANNIBALIZATION_FETCH_LIMIT,
          type: args.type,
        }),
        RankTrackingRepository.getTrackedKeywordsForProject(args.projectId),
      ]);

      const rows = buildCannibalizationRows(
        performance.rows,
        toTrackedKeywordMap(trackedKeywords),
        args.rowLimit ?? 100,
      );

      const preview = rows.slice(0, TEXT_SUMMARY_ROWS);
      const table = formatMcpTable(preview, COLUMNS);
      return mcpResponse({
        text:
          rows.length === 0
            ? `No cannibalized queries found for ${startDate} to ${endDate}. Cannibalization is flagged when a query earns clicks on more than one URL.`
            : `Found ${rows.length} cannibalized quer${rows.length === 1 ? "y" : "ies"} for ${startDate} to ${endDate}.\n\n${table}${rows.length > preview.length ? `\n…and ${rows.length - preview.length} more` : ""}`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/search-performance`,
        ),
        structuredContent: {
          ok: true,
          startDate,
          endDate,
          rowCount: rows.length,
          rows,
        },
      });
    } catch (error) {
      if (
        error instanceof GscNotConnectedError ||
        isExpectedGrantFailure(error)
      ) {
        return mcpResponse({
          text: "Search Console is not connected for this project.",
          meta: buildProjectMeta(context, args.projectId),
          structuredContent: { ok: false, connected: false },
        });
      }
      throw error;
    }
  }),
};
