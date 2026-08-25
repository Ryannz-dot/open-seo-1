import { z } from "zod";
import { InternalLinkOpportunitiesService } from "@/server/features/audit/services/InternalLinkOpportunitiesService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";

type OpportunityRow = {
  sourceUrl: string;
  targetUrl: string;
  inboundLinksToTarget: number;
  reason: string;
};

const COLUMNS: McpTableColumn<OpportunityRow>[] = [
  { header: "source", value: (row) => row.sourceUrl },
  { header: "target", value: (row) => row.targetUrl },
  { header: "target inbound links", value: (row) => row.inboundLinksToTarget },
  { header: "reason", value: (row) => row.reason },
];

const inputSchema = {
  projectId: projectIdSchema,
  auditId: z
    .string()
    .optional()
    .describe("Completed audit ID. Defaults to the latest completed audit."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Maximum opportunities to return (default 50)."),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const getInternalLinkOpportunitiesTool = {
  name: "get_internal_link_opportunities",
  config: {
    title: "Get internal link opportunities",
    description:
      "Suggest internal links from crawled audit pages to project key pages that are missing or under-linked. Uses flushed audit_links plus project_key_pages. Free — uses no credits.",
    inputSchema,
    outputSchema: z
      .object({
        auditId: z.string(),
        opportunities: z.array(looseObjectOutputSchema),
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
    const result = await InternalLinkOpportunitiesService.getOpportunities({
      projectId: args.projectId,
      auditId: args.auditId,
      limit: args.limit,
    });
    const meta = buildProjectMeta(
      context,
      args.projectId,
      `/p/${args.projectId}/audit?auditId=${result.auditId}`,
    );
    const text =
      result.opportunities.length === 0 ?
        "No internal link opportunities found. Add key pages to project context and run a completed audit first."
      : [
          `${result.opportunities.length} internal link opportunities (audit ${result.auditId}):`,
          formatMcpTable(result.opportunities, COLUMNS),
        ].join("\n");

    return mcpResponse({
      text,
      meta,
      structuredContent: result,
    });
  }),
};
