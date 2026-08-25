import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import {
  CardShell,
  EmptyCardBody,
  formatDay,
  PercentDelta,
  Stat,
} from "@/client/features/dashboard/cardParts";
import {
  formatCount,
  formatCtr,
  formatPosition,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { getPublicReportByToken } from "@/serverFunctions/report-shares";
import type { PublicReport } from "@/types/schemas/report-shares";

export const Route = createFileRoute("/r/$token")({
  head: () => ({
    meta: [
      { title: "Client report · OpenSEO" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PublicReportPage,
});

function PublicReportPage() {
  const { token } = Route.useParams();
  const reportQuery = useQuery({
    queryKey: ["publicReport", token],
    queryFn: () => getPublicReportByToken({ data: { token } }),
    retry: false,
  });

  if (reportQuery.isPending) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-6" aria-busy>
        <div className="skeleton mb-6 h-10 w-64" />
        <div className="space-y-5">
          <div className="skeleton h-44" />
          <div className="skeleton h-44" />
        </div>
      </div>
    );
  }

  if (reportQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-6">
        <div className="alert alert-error">
          {getStandardErrorMessage(reportQuery.error, "This report link is invalid or has expired.")}
        </div>
      </div>
    );
  }

  const report = reportQuery.data;
  if (!report) return null;

  return (
    <div className="public-report-page bg-base-200 min-h-dvh">
      <style>{`
        @media print {
          .public-report-no-print {
            display: none !important;
          }
          .public-report-page {
            background: white !important;
            min-height: auto !important;
          }
          .public-report-page .rounded-xl {
            break-inside: avoid;
            box-shadow: none !important;
          }
        }
      `}</style>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-6">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-base-content/50">
              Client report
            </p>
            <h1 className="text-2xl font-semibold">{report.projectName}</h1>
            {report.domain ? (
              <p className="mt-1 text-sm text-base-content/70">{report.domain}</p>
            ) : null}
            <p className="mt-2 text-xs text-base-content/50">
              Generated {formatDay(report.generatedAt)}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm public-report-no-print"
            onClick={() => window.print()}
          >
            <Printer className="size-4" />
            Print
          </button>
        </header>

        <div className="space-y-5">
          {report.sections.includes("ranks") ? (
            <RanksSection ranks={report.ranks ?? null} />
          ) : null}
          {report.sections.includes("audit") ? (
            <AuditSection audit={report.audit ?? null} />
          ) : null}
          {report.sections.includes("gsc") ? (
            <GscSection gsc={report.gsc ?? null} />
          ) : null}
          {report.sections.includes("ai_sov") ? (
            <AiSovSection aiSov={report.aiSov ?? null} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function RanksSection({
  ranks,
}: {
  ranks: PublicReport["ranks"] | null;
}) {
  if (!ranks) {
    return (
      <CardShell title="Rank tracking">
        <EmptyCardBody message="No rank tracking data is available for this project yet." cta={null} />
      </CardShell>
    );
  }

  return (
    <CardShell
      title="Rank tracking"
      stamp={
        ranks.lastCheckedAt
          ? `Last checked ${formatDay(ranks.lastCheckedAt)}`
          : undefined
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Tracked keywords" value={String(ranks.trackedKeywords)} />
        <Stat label="Top 10" value={String(ranks.top10)} />
        <Stat label="Improved" value={String(ranks.improved)} tone="success" />
        <Stat label="Declined" value={String(ranks.declined)} tone="error" />
      </div>
    </CardShell>
  );
}

function AuditSection({
  audit,
}: {
  audit: PublicReport["audit"] | null;
}) {
  if (!audit) {
    return (
      <CardShell title="Site audit">
        <EmptyCardBody message="No audit has been run for this project yet." cta={null} />
      </CardShell>
    );
  }

  return (
    <CardShell
      title="Site audit"
      stamp={`${audit.pagesCrawled} pages crawled · ${formatDay(audit.startedAt)}`}
    >
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Critical" value={String(audit.critical)} tone="error" />
        <Stat label="Warning" value={String(audit.warning)} />
        <Stat label="Info" value={String(audit.info)} />
      </div>
    </CardShell>
  );
}

function GscSection({
  gsc,
}: {
  gsc: PublicReport["gsc"] | null;
}) {
  if (!gsc) {
    return (
      <CardShell title="Search performance">
        <EmptyCardBody
          message="Search Console is not connected for this project."
          cta={null}
        />
      </CardShell>
    );
  }

  return (
    <CardShell title="Search performance" stamp="Google Search Console · last 28 days">
      <div className="grid grid-cols-2 gap-3">
        <Stat
          label="Clicks"
          value={formatCount(gsc.clicks)}
          sub={
            <PercentDelta current={gsc.clicks} previous={gsc.prevClicks} />
          }
        />
        <Stat
          label="Impressions"
          value={formatCount(gsc.impressions)}
          sub={
            <PercentDelta
              current={gsc.impressions}
              previous={gsc.prevImpressions}
            />
          }
        />
        <Stat label="CTR" value={formatCtr(gsc.ctr)} />
        <Stat label="Avg position" value={formatPosition(gsc.position)} />
      </div>
    </CardShell>
  );
}

function AiSovSection({
  aiSov,
}: {
  aiSov: PublicReport["aiSov"] | null;
}) {
  if (!aiSov) {
    return (
      <CardShell title="AI share of voice">
        <EmptyCardBody
          message="No cached AI visibility data is available yet. Run a brand lookup in OpenSEO first."
          cta={null}
        />
      </CardShell>
    );
  }

  return (
    <CardShell
      title="AI share of voice"
      stamp={`${aiSov.resolvedTarget} · cached ${formatDay(aiSov.fetchedAt)}`}
    >
      <div className="grid grid-cols-2 gap-3">
        <Stat
          label="Total mentions"
          value={
            aiSov.totalMentions === null
              ? "—"
              : aiSov.totalMentions.toLocaleString()
          }
        />
        <Stat
          label="AI search volume"
          value={
            aiSov.totalAiSearchVolume === null
              ? "—"
              : aiSov.totalAiSearchVolume.toLocaleString()
          }
        />
      </div>
      {aiSov.shareOfVoice && aiSov.shareOfVoice.entries.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {aiSov.shareOfVoice.entries.map((entry) => (
            <li
              key={entry.label}
              className="flex items-center justify-between gap-2 text-sm"
            >
              <span className="truncate">
                {entry.label}
                {entry.isTarget ? (
                  <span className="ml-1 text-xs text-base-content/50">
                    (you)
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 tabular-nums text-base-content/70">
                {entry.sharePct === null ? "—" : `${entry.sharePct}%`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </CardShell>
  );
}
