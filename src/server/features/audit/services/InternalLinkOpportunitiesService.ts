import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLinks, auditPages, audits } from "@/db/schema";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { ProjectContextRepository } from "@/server/features/project-context/repositories/ProjectContextRepository";
import { normalizeUrl } from "@/server/lib/audit/url-utils";
import { AppError } from "@/server/lib/errors";

export type InternalLinkOpportunity = {
  sourceUrl: string;
  targetUrl: string;
  targetTopic: string | null;
  inboundLinksToTarget: number;
  reason: string;
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "for",
  "in",
  "of",
  "on",
  "the",
  "to",
  "with",
  "your",
]);

function topicTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
  );
}

function sharesTopic(sourceTitle: string | null, targetTopic: string | null): boolean {
  if (!targetTopic?.trim()) return true;
  const targetTokens = topicTokens(targetTopic);
  if (targetTokens.size === 0) return true;
  const sourceTokens = topicTokens(sourceTitle ?? "");
  for (const token of targetTokens) {
    if (sourceTokens.has(token)) return true;
  }
  return false;
}

async function resolveAudit(projectId: string, auditId?: string) {
  const audit =
    auditId ?
      await AuditRepository.getAuditForProject(auditId, projectId)
    : await AuditRepository.getLatestAuditForProject(projectId);
  if (!audit || audit.status !== "completed") {
    throw new AppError(
      "NOT_FOUND",
      auditId ?
        "Audit not found or not completed."
      : "No completed audit exists for this project yet.",
    );
  }
  return audit;
}

async function getOpportunities(input: {
  projectId: string;
  auditId?: string;
  limit?: number;
}): Promise<{
  auditId: string;
  opportunities: InternalLinkOpportunity[];
}> {
  const audit = await resolveAudit(input.projectId, input.auditId);
  const [pages, links, keyPages] = await Promise.all([
    AuditRepository.getPagesForAudit(audit.id),
    AuditRepository.getLinksForAudit(audit.id),
    ProjectContextRepository.listKeyPages(input.projectId),
  ]);

  if (keyPages.length === 0) {
    return { auditId: audit.id, opportunities: [] };
  }

  const inboundByTarget = new Map<string, number>();
  const outboundBySource = new Map<string, Set<string>>();
  for (const link of links) {
    if (!link.isInternal) continue;
    const target = normalizeUrl(link.targetUrl) ?? link.targetUrl;
    inboundByTarget.set(target, (inboundByTarget.get(target) ?? 0) + 1);
    const sourceSet =
      outboundBySource.get(link.sourcePageId) ?? new Set<string>();
    sourceSet.add(target);
    outboundBySource.set(link.sourcePageId, sourceSet);
  }

  const keyPageByUrl = new Map(
    keyPages.map((page) => [normalizeUrl(page.url) ?? page.url, page]),
  );
  const opportunities: InternalLinkOpportunity[] = [];

  for (const page of pages) {
    if ((page.statusCode ?? 0) < 200 || (page.statusCode ?? 0) >= 300) {
      continue;
    }
    if (page.isIndexable === false) continue;
    if ((page.wordCount ?? 0) < 150) continue;

    const sourceTarget = normalizeUrl(page.url) ?? page.url;
    const existingOutbound =
      outboundBySource.get(page.id) ?? new Set<string>();

    for (const [targetUrl, keyPage] of keyPageByUrl) {
      if (sourceTarget === targetUrl) continue;
      if (existingOutbound.has(targetUrl)) continue;
      if (!sharesTopic(page.title, keyPage.topic ?? keyPage.notes)) continue;

      opportunities.push({
        sourceUrl: page.url,
        targetUrl: keyPage.url,
        targetTopic: keyPage.topic,
        inboundLinksToTarget: inboundByTarget.get(targetUrl) ?? 0,
        reason:
          (inboundByTarget.get(targetUrl) ?? 0) === 0 ?
            "Key page has no inbound internal links from the crawl."
          : "Source page does not link to this key page yet.",
      });
    }
  }

  opportunities.sort((a, b) => {
    if (a.inboundLinksToTarget !== b.inboundLinksToTarget) {
      return a.inboundLinksToTarget - b.inboundLinksToTarget;
    }
    return a.sourceUrl.localeCompare(b.sourceUrl);
  });

  const limit = input.limit ?? 50;
  return {
    auditId: audit.id,
    opportunities: opportunities.slice(0, limit),
  };
}

async function countInboundLinks(auditId: string, targetUrl: string) {
  const normalized = normalizeUrl(targetUrl) ?? targetUrl;
  const rows = await db
    .select({ count: auditLinks.id })
    .from(auditLinks)
    .where(
      and(eq(auditLinks.auditId, auditId), eq(auditLinks.targetUrl, normalized)),
    );
  return rows.length;
}

export const InternalLinkOpportunitiesService = {
  getOpportunities,
  countInboundLinks,
};
