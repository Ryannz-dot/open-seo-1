import { createServerFn } from "@tanstack/react-start";
import { ReportShareService } from "@/server/features/report-shares/services/ReportShareService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  createReportShareInputSchema,
  getPublicReportByTokenInputSchema,
  reportShareProjectInputSchema,
  revokeReportShareInputSchema,
} from "@/types/schemas/report-shares";

export const createReportShare = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(createReportShareInputSchema)
  .handler(({ data, context }) =>
    ReportShareService.createShare({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      sections: data.sections,
      expiryDays: data.expiryDays,
    }),
  );

export const revokeReportShare = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(revokeReportShareInputSchema)
  .handler(({ data, context }) =>
    ReportShareService.revokeShare({
      projectId: context.projectId,
      organizationId: context.organizationId,
      shareId: data.shareId,
    }),
  );

export const listReportShares = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(reportShareProjectInputSchema)
  .handler(({ context }) =>
    ReportShareService.listShares({
      projectId: context.projectId,
      organizationId: context.organizationId,
    }),
  );

export const getPublicReportByToken = createServerFn({ method: "POST" })
  .validator(getPublicReportByTokenInputSchema)
  .handler(({ data }) => ReportShareService.getPublicReport(data.token));
