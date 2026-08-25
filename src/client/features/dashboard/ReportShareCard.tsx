import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/client/features/ai-mcp/SetupControls";
import {
  CardShell,
  formatDay,
} from "@/client/features/dashboard/cardParts";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  createReportShare,
  listReportShares,
  revokeReportShare,
} from "@/serverFunctions/report-shares";
import {
  REPORT_SHARE_EXPIRY_DAYS,
  REPORT_SHARE_SECTIONS,
  type ReportShareSection,
} from "@/types/schemas/report-shares";

const SECTION_LABELS: Record<ReportShareSection, string> = {
  ranks: "Rank tracking",
  audit: "Site audit counts",
  gsc: "Search Console (last 28 days)",
  ai_sov: "AI share of voice (cached)",
};

function buildShareUrl(token: string): string {
  return `${window.location.origin}/r/${encodeURIComponent(token)}`;
}

export function ReportShareCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [sections, setSections] = useState<ReportShareSection[]>([
    "ranks",
    "audit",
    "gsc",
  ]);
  const [expiryDays, setExpiryDays] = useState<7 | 30 | 90>(30);
  const [createdLink, setCreatedLink] = useState<string | null>(null);

  const sharesQuery = useQuery({
    queryKey: ["reportShares", projectId],
    queryFn: () => listReportShares({ data: { projectId } }),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createReportShare({
        data: { projectId, sections, expiryDays },
      }),
    onSuccess: (result) => {
      setCreatedLink(buildShareUrl(result.token));
      void queryClient.invalidateQueries({
        queryKey: ["reportShares", projectId],
      });
      toast.success("Share link created");
    },
    onError: (error) =>
      toast.error(
        getStandardErrorMessage(error, "Couldn't create the share link."),
      ),
  });

  const revokeMutation = useMutation({
    mutationFn: (shareId: string) =>
      revokeReportShare({ data: { projectId, shareId } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["reportShares", projectId],
      });
      toast.success("Share link revoked");
    },
    onError: (error) =>
      toast.error(
        getStandardErrorMessage(error, "Couldn't revoke the share link."),
      ),
  });

  const toggleSection = (section: ReportShareSection) => {
    setSections((current) =>
      current.includes(section)
        ? current.filter((value) => value !== section)
        : [...current, section],
    );
  };

  const activeShares =
    sharesQuery.data?.filter((share) => share.isActive) ?? [];
  const inactiveShares =
    sharesQuery.data?.filter((share) => !share.isActive) ?? [];

  return (
    <CardShell title="Share client report">
      <div className="space-y-4">
        <p className="text-sm text-base-content/70">
          Create a read-only link for clients. Sections you pick are frozen on
          the link until it expires or you revoke it.
        </p>

        <fieldset className="space-y-2">
          <legend className="text-xs font-medium uppercase tracking-wide text-base-content/60">
            Sections
          </legend>
          {REPORT_SHARE_SECTIONS.map((section) => (
            <label
              key={section}
              className="flex items-center gap-2 text-sm"
            >
              <input
                type="checkbox"
                className="checkbox checkbox-sm"
                checked={sections.includes(section)}
                onChange={() => toggleSection(section)}
              />
              {SECTION_LABELS[section]}
            </label>
          ))}
        </fieldset>

        <label className="block space-y-1">
          <span className="text-xs font-medium uppercase tracking-wide text-base-content/60">
            Expires after
          </span>
          <select
            className="select select-bordered select-sm w-full max-w-xs"
            value={expiryDays}
            onChange={(event) =>
              setExpiryDays(Number(event.target.value) as 7 | 30 | 90)
            }
          >
            {REPORT_SHARE_EXPIRY_DAYS.map((days) => (
              <option key={days} value={days}>
                {days} days
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={sections.length === 0 || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            Create link
          </button>
          {createdLink ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-base-300 bg-base-200/50 px-3 py-2">
              <span className="min-w-0 truncate text-xs font-mono">
                {createdLink}
              </span>
              <CopyButton
                value={createdLink}
                successMessage="Link copied"
                iconOnly
              />
            </div>
          ) : null}
        </div>

        {sharesQuery.isPending ? (
          <div className="skeleton h-16" aria-busy />
        ) : sharesQuery.data && sharesQuery.data.length > 0 ? (
          <div className="space-y-3 border-t border-base-300 pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-base-content/60">
              Existing links
            </p>
            <ul className="space-y-2">
              {activeShares.map((share) => (
                <li
                  key={share.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-base-300 px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">Active</p>
                    <p className="text-xs text-base-content/60">
                      Expires {formatDay(share.expiresAt)} ·{" "}
                      {share.sections.join(", ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    disabled={revokeMutation.isPending}
                    onClick={() => revokeMutation.mutate(share.id)}
                  >
                    Revoke
                  </button>
                </li>
              ))}
              {inactiveShares.map((share) => (
                <li
                  key={share.id}
                  className="rounded-lg border border-base-300 px-3 py-2 text-sm text-base-content/60"
                >
                  <p>
                    {share.revokedAt ? "Revoked" : "Expired"} · created{" "}
                    {formatDay(share.createdAt)}
                  </p>
                  <p className="text-xs">{share.sections.join(", ")}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </CardShell>
  );
}
