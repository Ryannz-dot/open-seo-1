import { z } from "zod";
import { AiCrawlerAccessService } from "@/server/features/audit/services/AiCrawlerAccessService";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";

type AgentRow = {
  agent: string;
  allowed: string;
};

const AGENT_COLUMNS: McpTableColumn<AgentRow>[] = [
  { header: "agent", value: (row) => row.agent },
  { header: "allowed", value: (row) => row.allowed },
];

const inputSchema = {
  projectId: projectIdSchema,
  url: z
    .string()
    .url()
    .optional()
    .describe(
      "Sample URL to evaluate (defaults to the project domain homepage).",
    ),
  checkLlmsTxt: z
    .boolean()
    .optional()
    .describe("Fetch /llms.txt (default true)."),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const getAiCrawlerAccessTool = {
  name: "get_ai_crawler_access",
  config: {
    title: "Get AI crawler access",
    description:
      "Evaluate robots.txt rules for GPTBot, ClaudeBot, PerplexityBot, Google-Extended, and Googlebot, optionally check /llms.txt, and summarize CSR-heavy pages (high script count, low visible word count) from the latest completed audit. Free — uses no credits.",
    inputSchema,
    outputSchema: z
      .object({
        access: looseObjectOutputSchema,
        csrShellPages: z.array(looseObjectOutputSchema).optional(),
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
    const sampleUrl = args.url ?? `https://${context.project.domain}`;
    const access = await AiCrawlerAccessService.evaluate({
      origin: sampleUrl,
      checkLlmsTxt: args.checkLlmsTxt,
    });

    const latestAudit = await AuditRepository.getLatestAuditForProject(
      args.projectId,
    );
    let csrShellPages: Array<{
      url: string;
      scriptCount: number;
      wordCount: number;
    }> = [];
    if (latestAudit?.status === "completed") {
      const pages = await AuditRepository.getPagesForAudit(latestAudit.id);
      csrShellPages = pages
        .filter(
          (page) =>
            (page.scriptCount ?? 0) >= 8 &&
            (page.wordCount ?? 0) > 0 &&
            (page.wordCount ?? 0) < 120,
        )
        .slice(0, 10)
        .map((page) => ({
          url: page.url,
          scriptCount: page.scriptCount ?? 0,
          wordCount: page.wordCount ?? 0,
        }));
    }

    const meta = buildProjectMeta(
      context,
      args.projectId,
      `/p/${args.projectId}`,
    );
    const blocked = access.agents.filter((row) => !row.allowed);
    const text = [
      `AI crawler access for ${access.origin}:`,
      formatMcpTable(
        access.agents.map((row) => ({
          agent: row.agent,
          allowed: row.allowed ? "yes" : "no",
        })),
        AGENT_COLUMNS,
      ),
      access.llmsTxt.checked ?
        access.llmsTxt.found ?
          `llms.txt found at ${access.llmsTxt.url}.`
        : `No llms.txt at ${access.llmsTxt.url}.`
      : "llms.txt check skipped.",
      blocked.length > 0 ?
        `Blocked agents: ${blocked.map((row) => row.agent).join(", ")}.`
      : "All listed agents are allowed for the sample URL.",
      csrShellPages.length > 0 ?
        `CSR shell candidates (${csrShellPages.length}): ${csrShellPages
          .slice(0, 3)
          .map((page) => page.url)
          .join(", ")}`
      : "No CSR shell candidates in the latest audit.",
    ].join("\n");

    return mcpResponse({
      text,
      meta,
      structuredContent: { access, csrShellPages },
    });
  }),
};
