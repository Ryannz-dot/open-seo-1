import { z } from "zod";

export const REPORT_SHARE_SECTIONS = [
  "ranks",
  "audit",
  "gsc",
  "ai_sov",
] as const;

export const reportShareSectionSchema = z.enum(REPORT_SHARE_SECTIONS);

export type ReportShareSection = z.infer<typeof reportShareSectionSchema>;

export const REPORT_SHARE_EXPIRY_DAYS = [7, 30, 90] as const;

export const reportShareExpiryDaysSchema = z.union([
  z.literal(7),
  z.literal(30),
  z.literal(90),
]);

export const reportShareProjectInputSchema = z.object({
  projectId: z.string().min(1),
});

export const createReportShareInputSchema = reportShareProjectInputSchema.extend({
  sections: z.array(reportShareSectionSchema).min(1),
  expiryDays: reportShareExpiryDaysSchema.default(30),
});

export const revokeReportShareInputSchema = reportShareProjectInputSchema.extend({
  shareId: z.string().min(1),
});

export const getPublicReportByTokenInputSchema = z.object({
  token: z.string().min(1).max(512),
});

const publicReportRankSummarySchema = z.object({
  trackedKeywords: z.number().int().nonnegative(),
  improved: z.number().int().nonnegative(),
  declined: z.number().int().nonnegative(),
  top10: z.number().int().nonnegative(),
  lastCheckedAt: z.string().nullable(),
});

const publicReportAuditSummarySchema = z.object({
  status: z.enum(["running", "completed", "failed"]),
  pagesCrawled: z.number().int().nonnegative(),
  startedAt: z.string(),
  critical: z.number().int().nonnegative(),
  warning: z.number().int().nonnegative(),
  info: z.number().int().nonnegative(),
});

const publicReportGscSummarySchema = z.object({
  clicks: z.number().int().nonnegative(),
  impressions: z.number().int().nonnegative(),
  ctr: z.number(),
  position: z.number(),
  prevClicks: z.number().int().nonnegative(),
  prevImpressions: z.number().int().nonnegative(),
});

const publicReportAiSovSummarySchema = z.object({
  resolvedTarget: z.string(),
  totalMentions: z.number().int().nonnegative().nullable(),
  totalAiSearchVolume: z.number().int().nonnegative().nullable(),
  shareOfVoice: z
    .object({
      platforms: z.array(z.enum(["chat_gpt", "google"])),
      entries: z.array(
        z.object({
          label: z.string(),
          isTarget: z.boolean(),
          mentions: z.number().int().nonnegative().nullable(),
          sharePct: z.number().nullable(),
        }),
      ),
    })
    .nullable(),
  fetchedAt: z.string(),
});

export const publicReportSchema = z.object({
  projectName: z.string(),
  domain: z.string().nullable(),
  sections: z.array(reportShareSectionSchema),
  generatedAt: z.string(),
  ranks: publicReportRankSummarySchema.nullable().optional(),
  audit: publicReportAuditSummarySchema.nullable().optional(),
  gsc: publicReportGscSummarySchema.nullable().optional(),
  aiSov: publicReportAiSovSummarySchema.nullable().optional(),
});

export type PublicReport = z.infer<typeof publicReportSchema>;

export const reportShareListItemSchema = z.object({
  id: z.string(),
  sections: z.array(reportShareSectionSchema),
  createdAt: z.string(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  isActive: z.boolean(),
});

export type ReportShareListItem = z.infer<typeof reportShareListItemSchema>;
