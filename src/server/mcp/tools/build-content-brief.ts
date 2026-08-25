import { z } from "zod";
import { ContentBriefService } from "@/server/features/audit/services/ContentBriefService";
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
import { resolveMarket } from "@/shared/keyword-locations";

const inputSchema = {
  projectId: projectIdSchema,
  keyword: z.string().min(1).describe("Target keyword for the content brief."),
  locationCode: locationCodeSchema.optional(),
  languageCode: languageCodeSchema.optional(),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const buildContentBriefTool = {
  name: "build_content_brief",
  config: {
    title: "Build content brief",
    description:
      "Assemble a content brief for one keyword: search intent metrics, People Also Ask from SERP, competing H2 headings and word-count band from top ranking URLs, plus relevant internal links from audit_links and project key pages. Charges credits for keyword metrics and any SERP fallback.",
    inputSchema,
    outputSchema: z
      .object({
        brief: looseObjectOutputSchema,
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
    const market = resolveMarket(args, context.project);
    const brief = await ContentBriefService.buildBrief({
      projectId: args.projectId,
      keyword: args.keyword,
      locationCode: market.locationCode,
      languageCode: market.languageCode,
      billingCustomer: context.billing,
    });

    const meta = buildProjectMeta(
      context,
      args.projectId,
      `/p/${args.projectId}/keywords`,
    );

    const text = [
      `Content brief for "${brief.keyword}":`,
      `Intent — volume: ${brief.intent.searchVolume ?? "—"}, KD: ${brief.intent.keywordDifficulty ?? "—"}, CPC: ${brief.intent.cpc ?? "—"}, intent: ${brief.intent.intent ?? "—"}.`,
      brief.peopleAlsoAsk.length > 0 ?
        `People Also Ask:\n- ${brief.peopleAlsoAsk.slice(0, 8).join("\n- ")}`
      : "People Also Ask: none captured.",
      `Word count band from top URLs — min ${brief.wordCountBand.min}, median ${brief.wordCountBand.median}, max ${brief.wordCountBand.max}.`,
      brief.competingHeadings.length > 0 ?
        `Competing H2s:\n${brief.competingHeadings
          .map(
            (entry) =>
              `${entry.url}\n  ${entry.h2s.slice(0, 5).join(" | ") || "(none)"}`,
          )
          .join("\n")}`
      : "Competing H2s: none captured.",
      brief.internalLinks.length > 0 ?
        `Internal links to include:\n- ${brief.internalLinks
          .map((page) => page.url)
          .join("\n- ")}`
      : "Internal links: add key pages to project context or run an audit first.",
    ].join("\n\n");

    return mcpResponse({
      text,
      meta,
      structuredContent: { brief },
    });
  }),
};
