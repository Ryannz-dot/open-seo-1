import { sha256Hex } from "@/server/lib/audit/ids";
import { DashboardService } from "@/server/features/dashboard/services/DashboardService";
import { getBrandLookupFromCache } from "@/server/features/ai-search/services/brandLookupCache";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { getIssueTypePageCountsForAudit } from "@/server/features/audit/repositories/auditSummaryQueries";
import {
  GscNotConnectedError,
  GscService,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import {
  previousPeriod,
  sumSearchTotals,
} from "@/server/features/gsc/searchPerformanceReport";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { ReportShareRepository } from "@/server/features/report-shares/repositories/ReportShareRepository";
import {
  canonicalizeReportShareSections,
  createReportShareToken,
  parseAndVerifyReportShareToken,
} from "@/server/features/report-shares/reportShareToken";
import { AppError } from "@/server/lib/errors";
import {
  reportShareSectionSchema,
  type PublicReport,
  type ReportShareListItem,
  type ReportShareSection,
} from "@/types/schemas/report-shares";

function parseSectionsJson(sectionsJson: string): ReportShareSection[] {
  try {
    const parsed = JSON.parse(sectionsJson);
    if (!Array.isArray(parsed)) {
      throw new Error("sections is not an array");
    }
    return parsed.map((section) => reportShareSectionSchema.parse(section));
  } catch {
    throw new AppError("INTERNAL_ERROR", "Invalid report share sections");
  }
}

function isShareExpired(expiresAt: string): boolean {
  const expiresMs = Date.parse(expiresAt);
  return Number.isNaN(expiresMs) || expiresMs <= Date.now();
}

function toListItem(share: {
  id: string;
  sections: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}): ReportShareListItem {
  const revoked = share.revokedAt !== null;
  const expired = isShareExpired(share.expiresAt);
  return {
    id: share.id,
    sections: parseSectionsJson(share.sections),
    createdAt: share.createdAt,
    expiresAt: share.expiresAt,
    revokedAt: share.revokedAt,
    isActive: !revoked && !expired,
  };
}

function expiryFromDays(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

async function createShare(input: {
  projectId: string;
  organizationId: string;
  userId: string;
  sections: ReportShareSection[];
  expiryDays: number;
}): Promise<{
  id: string;
  token: string;
  sections: ReportShareSection[];
  expiresAt: string;
  createdAt: string;
}> {
  const project = await ProjectRepository.getProjectForOrganization(
    input.projectId,
    input.organizationId,
  );
  if (!project) {
    throw new AppError("NOT_FOUND", "Project not found");
  }

  const sections = [...new Set(input.sections)].toSorted();
  const sectionsJson = canonicalizeReportShareSections(sections);
  const expiresAt = expiryFromDays(input.expiryDays);
  const { token, tokenHash } = await createReportShareToken(
    sectionsJson,
    expiresAt,
  );

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await ReportShareRepository.insert({
    id,
    projectId: input.projectId,
    tokenHash,
    sections: sectionsJson,
    expiresAt,
    createdByUserId: input.userId,
    createdAt,
  });

  return { id, token, sections, expiresAt, createdAt };
}

async function revokeShare(input: {
  projectId: string;
  organizationId: string;
  shareId: string;
}): Promise<{ ok: true }> {
  const project = await ProjectRepository.getProjectForOrganization(
    input.projectId,
    input.organizationId,
  );
  if (!project) {
    throw new AppError("NOT_FOUND", "Project not found");
  }

  const revoked = await ReportShareRepository.revoke(
    input.shareId,
    input.projectId,
  );
  if (!revoked) {
    throw new AppError("NOT_FOUND", "Report share not found");
  }
  return { ok: true };
}

async function listShares(input: {
  projectId: string;
  organizationId: string;
}): Promise<ReportShareListItem[]> {
  const project = await ProjectRepository.getProjectForOrganization(
    input.projectId,
    input.organizationId,
  );
  if (!project) {
    throw new AppError("NOT_FOUND", "Project not found");
  }

  const shares = await ReportShareRepository.listForProject(input.projectId);
  return shares.map(toListItem);
}

async function getPublicReport(token: string): Promise<PublicReport> {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new AppError("NOT_FOUND", "Report not found");
  }

  // Peek at candidate rows is impossible without the random part hash, so parse
  // every stored share's sections/expiry only after locating by token hash.
  const separatorIndex = trimmed.indexOf(".");
  if (separatorIndex <= 0) {
    throw new AppError("NOT_FOUND", "Report not found");
  }

  const randomPart = trimmed.slice(0, separatorIndex);
  const tokenHash = await sha256Hex(randomPart);
  const share = await ReportShareRepository.getByTokenHash(tokenHash);
  if (!share) {
    throw new AppError("NOT_FOUND", "Report not found");
  }

  const verified = await parseAndVerifyReportShareToken(
    trimmed,
    share.sections,
    share.expiresAt,
  );
  if (!verified) {
    throw new AppError("NOT_FOUND", "Report not found");
  }

  if (share.revokedAt || isShareExpired(share.expiresAt)) {
    throw new AppError("NOT_FOUND", "Report not found");
  }

  const project = await ProjectRepository.getProjectById(share.projectId);
  if (!project) {
    throw new AppError("NOT_FOUND", "Report not found");
  }

  const sections = parseSectionsJson(share.sections);
  const report: PublicReport = {
    projectName: project.name,
    domain: project.domain,
    sections,
    generatedAt: new Date().toISOString(),
  };

  if (sections.includes("ranks")) {
    report.ranks = await DashboardService.getOverview({
      projectId: share.projectId,
      domain: project.domain,
    }).then((overview) => overview.rank);
  }

  if (sections.includes("audit")) {
    report.audit = await buildAuditSummary(share.projectId);
  }

  if (sections.includes("gsc")) {
    report.gsc = await buildGscSummary(share.projectId);
  }

  if (sections.includes("ai_sov")) {
    report.aiSov = await buildAiSovSummary({
      organizationId: project.organizationId,
      projectId: share.projectId,
      domain: project.domain,
      locationCode: project.locationCode,
      languageCode: project.languageCode,
    });
  }

  return report;
}

async function buildAuditSummary(
  projectId: string,
): Promise<PublicReport["audit"]> {
  const audit = await AuditRepository.getLatestAuditForProject(projectId);
  if (!audit) return null;

  const typeRows = await getIssueTypePageCountsForAudit(audit.id);
  const counts = { critical: 0, warning: 0, info: 0 };
  for (const row of typeRows) {
    counts[row.severity] += row.pages;
  }

  return {
    status: audit.status,
    pagesCrawled: audit.pagesCrawled,
    startedAt: audit.startedAt,
    critical: counts.critical,
    warning: counts.warning,
    info: counts.info,
  };
}

async function buildGscSummary(
  projectId: string,
): Promise<PublicReport["gsc"]> {
  const { startDate, endDate } = resolveDateRange({
    dateRange: "last_28_days",
  });
  const prev = previousPeriod(startDate, endDate);

  try {
    const [current, previous] = await Promise.all([
      GscService.getPerformance({
        projectId,
        startDate,
        endDate,
        dimensions: ["date"],
        filters: [],
        rowLimit: 200,
      }),
      GscService.getPerformance({
        projectId,
        startDate: prev.startDate,
        endDate: prev.endDate,
        dimensions: ["date"],
        filters: [],
        rowLimit: 200,
      }),
    ]);

    const totals = sumSearchTotals(current.rows);
    const prevTotals = sumSearchTotals(previous.rows);
    return {
      clicks: totals.clicks,
      impressions: totals.impressions,
      ctr: totals.ctr,
      position: totals.position,
      prevClicks: prevTotals.clicks,
      prevImpressions: prevTotals.impressions,
    };
  } catch (error) {
    if (
      error instanceof GscNotConnectedError ||
      isExpectedGrantFailure(error)
    ) {
      return null;
    }
    throw error;
  }
}

async function buildAiSovSummary(input: {
  organizationId: string;
  projectId: string;
  domain: string | null;
  locationCode: number;
  languageCode: string;
}): Promise<PublicReport["aiSov"]> {
  if (!input.domain) return null;

  const cached = await getBrandLookupFromCache({
    organizationId: input.organizationId,
    projectId: input.projectId,
    query: input.domain,
    locationCode: input.locationCode,
    languageCode: input.languageCode,
  });
  if (!cached) return null;

  return {
    resolvedTarget: cached.resolvedTarget,
    totalMentions: cached.totalMentions,
    totalAiSearchVolume: cached.totalAiSearchVolume,
    shareOfVoice: cached.shareOfVoice,
    fetchedAt: cached.fetchedAt,
  };
}

export const ReportShareService = {
  createShare,
  revokeShare,
  listShares,
  getPublicReport,
};
