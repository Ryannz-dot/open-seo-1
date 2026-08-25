import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Loader2, Save, Target, Zap } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/client/components/Modal";
import {
  AppDataTable,
  useAppTable,
  useSelectionAnchor,
} from "@/client/components/table/AppDataTable";
import {
  TableBulkActionBar,
  TableBulkActionButton,
} from "@/client/components/table/TableBulkActionBar";
import { TablePagination } from "@/client/components/table/TablePagination";
import {
  buildCannibalizationColumns,
  buildDimensionColumns,
  buildStrikingColumns,
  formatCount,
  formatCtr,
  formatPosition,
  type Report,
  type SearchPerformanceTableRow,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import {
  buildCsv,
  downloadCsv,
  normalizeExportValue,
  type CsvValue,
} from "@/client/lib/csv";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { exportTableToSheets } from "@/client/lib/exportToSheets";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  SEARCH_PERFORMANCE_PAGE_SIZES,
  type SearchPerformanceTableDimension,
} from "@/types/schemas/search-performance";
import { saveKeywords } from "@/serverFunctions/keywords";
import {
  getProjectTrackedKeywords,
  getRankTrackingConfigSummaries,
  promoteGscOpportunitiesToTrackerFn,
} from "@/serverFunctions/rank-tracking";
import type { getSearchPerformanceCannibalization } from "@/serverFunctions/searchPerformance";
import {
  estimateRankCheckCredits,
  devicesCount,
} from "@/shared/rank-tracking";

export type Tab = "striking" | "queries" | "pages" | "cannibalization";
export type ExportTarget = "csv" | "sheets";

type ExportTable = { filename: string; headers: string[]; rows: CsvValue[][] };

function strikingExportTable(report: Report): ExportTable {
  const stamp = `${report.range.startDate}-to-${report.range.endDate}`;
  return {
    filename: `search-performance-striking-distance-${stamp}.csv`,
    headers: ["Query", "Page", "Impressions", "Clicks", "Position"],
    rows: report.strikingDistance.map((row) => [
      row.query,
      row.page,
      row.impressions,
      row.clicks,
      row.position,
    ]),
  };
}

function dimensionExportTable(
  dimension: SearchPerformanceTableDimension,
  rows: SearchPerformanceTableRow[],
  stamp: string,
): ExportTable {
  const isPage = dimension === "page";
  return {
    filename: `search-performance-${isPage ? "pages" : "queries"}-${stamp}.csv`,
    headers: [
      isPage ? "Page" : "Query",
      "Clicks",
      "Impressions",
      "CTR",
      "Position",
    ],
    rows: rows.map((row) => [
      row.key,
      row.clicks,
      row.impressions,
      row.ctr,
      row.position,
    ]),
  };
}

function runExport(table: ExportTable, target: ExportTarget): void {
  if (target === "csv") {
    downloadCsv(table.filename, buildCsv(table.headers, table.rows));
    captureClientEvent("data:export", {
      source_feature: "search_performance",
      result_count: table.rows.length,
    });
    return;
  }
  void exportTableToSheets({
    headers: table.headers,
    rows: table.rows,
    feature: "search_performance",
  });
}

export function exportStriking(report: Report, target: ExportTarget): void {
  runExport(strikingExportTable(report), target);
}

/** Export the full queries/pages dataset (fetched separately, not the visible
 *  page) so pagination never truncates a download. */
export function exportDimensionRows(
  dimension: SearchPerformanceTableDimension,
  rows: SearchPerformanceTableRow[],
  range: Report["range"],
  target: ExportTarget,
): void {
  const stamp = `${range.startDate}-to-${range.endDate}`;
  runExport(dimensionExportTable(dimension, rows, stamp), target);
}

export function TabButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`tab ${active ? "tab-active" : ""}`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

type Delta = { text: string; improved: boolean } | null;

function percentDelta(current: number, previous: number): Delta {
  if (previous <= 0) return null;
  const change = (current - previous) / previous;
  const pct = (change * 100).toFixed(1);
  return { text: `${change >= 0 ? "+" : ""}${pct}%`, improved: change >= 0 };
}

/** Position falls as rankings improve, so the delta is inverted. */
function positionDelta(current: number, previous: number): Delta {
  if (previous <= 0 || current <= 0) return null;
  const change = previous - current;
  return {
    text: `${change >= 0 ? "+" : ""}${change.toFixed(1)}`,
    improved: change >= 0,
  };
}

export function TotalsCards({
  report,
  showPosition = true,
}: {
  report: Report;
  showPosition?: boolean;
}) {
  const { totals, prevTotals, range } = report;
  const deltaTitle = `vs ${range.prevStartDate} to ${range.prevEndDate}`;
  return (
    <div
      className={`grid grid-cols-2 gap-3 ${showPosition ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}
    >
      <TotalCard
        label="Clicks"
        value={formatCount(totals.clicks)}
        delta={percentDelta(totals.clicks, prevTotals.clicks)}
        deltaTitle={deltaTitle}
      />
      <TotalCard
        label="Impressions"
        value={formatCount(totals.impressions)}
        delta={percentDelta(totals.impressions, prevTotals.impressions)}
        deltaTitle={deltaTitle}
      />
      <TotalCard
        label="CTR"
        value={formatCtr(totals.ctr)}
        delta={percentDelta(totals.ctr, prevTotals.ctr)}
        deltaTitle={deltaTitle}
      />
      {showPosition ? (
        <TotalCard
          label="Avg position"
          value={formatPosition(totals.position)}
          delta={positionDelta(totals.position, prevTotals.position)}
          deltaTitle={deltaTitle}
        />
      ) : null}
    </div>
  );
}

function TotalCard({
  label,
  value,
  delta,
  deltaTitle,
}: {
  label: string;
  value: string;
  delta: Delta;
  deltaTitle: string;
}) {
  return (
    <div className="rounded-lg border border-base-300 bg-base-100 p-4">
      <div className="text-xs uppercase tracking-wide text-base-content/60">
        {label}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-semibold">{value}</span>
        {delta ? (
          <span
            className={`text-xs ${delta.improved ? "text-success" : "text-error"}`}
            title={deltaTitle}
          >
            {delta.text}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function DimensionTable({
  rows,
  keyLabel,
}: {
  rows: SearchPerformanceTableRow[];
  keyLabel: string;
}) {
  const columns = useMemo(() => buildDimensionColumns(keyLabel), [keyLabel]);
  const table = useAppTable({
    data: rows,
    columns,
    withSorting: true,
    initialState: { sorting: [{ id: "clicks", desc: true }] },
  });
  return (
    <AppDataTable
      table={table}
      className="table table-zebra table-sm"
      wrapperClassName="overflow-x-auto"
      empty={
        <p className="p-6 text-sm text-base-content/60">
          No data for this period yet. Search Console data trails by a few days.
        </p>
      }
    />
  );
}

export function CannibalizationTable({
  rows,
}: {
  rows: Extract<
    Awaited<ReturnType<typeof getSearchPerformanceCannibalization>>,
    { connected: true }
  >["rows"];
}) {
  const columns = useMemo(() => buildCannibalizationColumns(), []);
  const table = useAppTable({
    data: rows,
    columns,
    withSorting: true,
    withPagination: true,
    initialState: {
      sorting: [{ id: "totalClicks", desc: true }],
      pagination: { pageIndex: 0, pageSize: 50 },
    },
  });
  const pagination = table.getState().pagination;

  if (rows.length === 0) {
    return (
      <p className="p-6 text-sm text-base-content/60">
        No cannibalized queries in this period. These are queries whose clicks
        are split across multiple URLs.
      </p>
    );
  }

  return (
    <>
      <div className="p-4">
        <p className="mb-3 text-sm text-base-content/60">
          Queries earning clicks on more than one URL. Tracked keywords show the
          configured target URL when available.
        </p>
        <AppDataTable
          table={table}
          className="table table-zebra table-sm"
          wrapperClassName="overflow-x-auto"
        />
      </div>
      <TablePagination
        page={pagination.pageIndex + 1}
        pageSize={pagination.pageSize}
        pageSizes={SEARCH_PERFORMANCE_PAGE_SIZES}
        totalCount={rows.length}
        hasNextPage={table.getCanNextPage()}
        isLoading={false}
        onPageChange={(nextPage) => table.setPageIndex(nextPage - 1)}
        onPageSizeChange={(nextSize) => table.setPageSize(nextSize)}
      />
    </>
  );
}

type PromoteOpportunity = { keyword: string; targetUrl: string };

function PromoteToRankTrackerModal({
  projectId,
  opportunities,
  onClose,
  onSuccess,
}: {
  projectId: string;
  opportunities: PromoteOpportunity[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const trackersQuery = useQuery({
    queryKey: ["rankTrackingConfigSummaries", projectId],
    queryFn: () => getRankTrackingConfigSummaries({ data: { projectId } }),
  });
  const trackers = trackersQuery.data ?? [];
  const [trackerId, setTrackerId] = useState<string>("");

  const selectedTracker =
    trackers.find((tracker) => tracker.id === trackerId) ?? trackers[0] ?? null;

  const promote = useMutation({
    mutationFn: (input: { trackerId?: string; triggerCheck: boolean }) =>
      promoteGscOpportunitiesToTrackerFn({
        data: {
          projectId,
          trackerId: input.trackerId,
          keywords: opportunities,
          triggerCheck: input.triggerCheck,
        },
      }),
    onSuccess: (result) => {
      toast.success(
        `Added ${result.added} keyword${result.added === 1 ? "" : "s"} to rank tracker`,
      );
      onSuccess();
      onClose();
    },
    onError: (error) => {
      toast.error(getStandardErrorMessage(error, "Could not add to rank tracker"));
    },
  });

  const existingCount = selectedTracker?.keywordCount ?? 0;
  const projectedCount = existingCount + opportunities.length;
  const estimateDevices = selectedTracker?.devices ?? "mobile";
  const estimateDepth = selectedTracker?.serpDepth ?? 40;
  const liveEstimate = estimateRankCheckCredits(
    projectedCount,
    estimateDevices,
    estimateDepth,
    "live",
  );

  return (
    <Modal
      maxWidth="max-w-md"
      onClose={onClose}
      labelledBy="promote-rank-tracker-title"
    >
      <div>
        <h3 id="promote-rank-tracker-title" className="text-lg font-semibold">
          Add to rank tracker
        </h3>
        <p className="mt-1 text-sm text-base-content/60">
          Add {opportunities.length}{" "}
          {opportunities.length === 1 ? "keyword" : "keywords"} with GSC landing
          pages as target URLs.
        </p>
      </div>

      {trackersQuery.isPending ? (
        <div className="flex min-h-24 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-base-content/50" />
        </div>
      ) : trackers.length > 0 ? (
        <label className="form-control w-full">
          <span className="label-text text-sm">Tracker</span>
          <select
            className="select select-bordered select-sm w-full"
            value={selectedTracker?.id ?? ""}
            onChange={(event) => setTrackerId(event.target.value)}
          >
            {trackers.map((tracker) => (
              <option key={tracker.id} value={tracker.id}>
                {tracker.domain}
                {tracker.locationName ? ` (${tracker.locationName})` : ""}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-sm text-base-content/60">
          No tracker yet. OpenSEO will create a manual tracker for this
          project&apos;s domain.
        </p>
      )}

      {liveEstimate ? (
        <div className="rounded-lg border border-base-300 bg-base-200/40 p-3 text-sm">
          <p>
            A live check after adding would cost ~
            <span className="font-mono font-semibold">
              ${liveEstimate.costUsd.toFixed(2)}
            </span>{" "}
            ({liveEstimate.costCredits} credits).
          </p>
          <p className="mt-1 text-xs text-base-content/60">
            {projectedCount} keywords × {devicesCount(estimateDevices)} device
            {devicesCount(estimateDevices) === 1 ? "" : "s"} ={" "}
            {projectedCount * devicesCount(estimateDevices)} SERP checks.
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <button
          className="btn btn-primary btn-sm gap-2"
          disabled={promote.isPending}
          onClick={() =>
            promote.mutate({
              trackerId: selectedTracker?.id,
              triggerCheck: true,
            })
          }
        >
          {promote.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Zap className="size-4" />
          )}
          Add and run check
        </button>
        <button
          className="btn btn-ghost btn-sm"
          disabled={promote.isPending}
          onClick={() =>
            promote.mutate({
              trackerId: selectedTracker?.id,
              triggerCheck: false,
            })
          }
        >
          Add without checking
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

export function StrikingDistanceTable({
  projectId,
  rows,
}: {
  projectId: string;
  rows: Report["strikingDistance"];
}) {
  const queryClient = useQueryClient();
  const anchorRef = useSelectionAnchor();
  const [rowSelection, setRowSelection] = useState({});
  const [promoteOpen, setPromoteOpen] = useState(false);
  const trackedQuery = useQuery({
    queryKey: ["projectTrackedKeywords", projectId],
    queryFn: () => getProjectTrackedKeywords({ data: { projectId } }),
  });
  const trackedKeywords = useMemo(
    () =>
      new Set(
        (trackedQuery.data ?? []).map((row) => row.keyword.trim().toLowerCase()),
      ),
    [trackedQuery.data],
  );
  const columns = useMemo(
    () => buildStrikingColumns(anchorRef, trackedKeywords),
    [anchorRef, trackedKeywords],
  );
  const table = useAppTable({
    data: rows,
    columns,
    withSorting: true,
    withPagination: true,
    enableRowSelection: true,
    state: { rowSelection },
    onRowSelectionChange: setRowSelection,
    getRowId: (row) => `${row.query}::${row.page}`,
    initialState: {
      sorting: [{ id: "impressions", desc: true }],
      // All rows are already loaded; paginate client-side to keep the table
      // short. 50/page by default.
      pagination: { pageIndex: 0, pageSize: 50 },
    },
  });
  const pagination = table.getState().pagination;

  // Rows are query x page; saving/copying dedupes to the query strings.
  const selectedQueries = Array.from(
    new Set(table.getSelectedRowModel().rows.map((row) => row.original.query)),
  );
  const selectedOpportunities = useMemo(() => {
    const byKeyword = new Map<string, PromoteOpportunity>();
    for (const row of table.getSelectedRowModel().rows) {
      const keyword = row.original.query;
      if (!byKeyword.has(keyword)) {
        byKeyword.set(keyword, {
          keyword,
          targetUrl: row.original.page,
        });
      }
    }
    return Array.from(byKeyword.values());
  }, [table, rowSelection]);

  const copyKeywords = async () => {
    try {
      // Sanitize against spreadsheet formula injection: GSC query strings are
      // untrusted and may begin with =, +, -, @, etc. See @/client/lib/csv.
      const text = selectedQueries
        .map((query) => normalizeExportValue(query))
        .join("\n");
      await navigator.clipboard.writeText(text);
      toast.success(
        `Copied ${selectedQueries.length} ${selectedQueries.length === 1 ? "keyword" : "keywords"}`,
      );
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  };

  const save = useMutation({
    mutationFn: (keywords: string[]) =>
      saveKeywords({ data: { projectId, keywords } }),
    onSuccess: (_result, keywords) => {
      captureClientEvent("keyword:save", {
        source_feature: "search_performance",
        keyword_count: keywords.length,
      });
      void queryClient.invalidateQueries({
        queryKey: ["savedKeywords", projectId],
      });
      toast.success(
        `Saved ${keywords.length} ${keywords.length === 1 ? "keyword" : "keywords"}`,
      );
      setRowSelection({});
    },
    onError: (error) => {
      toast.error(getStandardErrorMessage(error, "Could not save keywords"));
    },
  });

  if (rows.length === 0) {
    return (
      <p className="p-6 text-sm text-base-content/60">
        No striking-distance queries in this period. These are queries ranking
        at positions 5 to 20, where an improvement is most likely to move
        traffic.
      </p>
    );
  }

  return (
    <>
      {promoteOpen ? (
        <PromoteToRankTrackerModal
          projectId={projectId}
          opportunities={selectedOpportunities}
          onClose={() => setPromoteOpen(false)}
          onSuccess={() => {
            void queryClient.invalidateQueries({
              queryKey: ["projectTrackedKeywords", projectId],
            });
            setRowSelection({});
          }}
        />
      ) : null}
      <div className="p-4">
        <p className="mb-3 text-sm text-base-content/60">
          Queries ranking at positions 5 to 20, sorted by impressions. Improve
          the listed page to move them into the top results.
        </p>
        <AppDataTable
          table={table}
          className="table table-zebra table-sm"
          wrapperClassName="overflow-x-auto"
        />
      </div>
      <TablePagination
        page={pagination.pageIndex + 1}
        pageSize={pagination.pageSize}
        pageSizes={SEARCH_PERFORMANCE_PAGE_SIZES}
        totalCount={rows.length}
        hasNextPage={table.getCanNextPage()}
        isLoading={false}
        onPageChange={(nextPage) => table.setPageIndex(nextPage - 1)}
        onPageSizeChange={(nextSize) => table.setPageSize(nextSize)}
      />
      <TableBulkActionBar
        selectedCount={selectedQueries.length}
        selectedLabel={selectedQueries.length === 1 ? "query" : "queries"}
        onClear={() => setRowSelection({})}
        actions={
          <div className="flex items-center gap-1 px-1.5">
            <TableBulkActionButton
              icon={<Copy className="size-3.5" />}
              onClick={() => void copyKeywords()}
            >
              Copy keywords
            </TableBulkActionButton>
            <TableBulkActionButton
              icon={
                save.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )
              }
              onClick={() => save.mutate(selectedQueries)}
              disabled={save.isPending}
            >
              Save as keywords
            </TableBulkActionButton>
            <TableBulkActionButton
              icon={<Target className="size-3.5" />}
              onClick={() => setPromoteOpen(true)}
              disabled={selectedOpportunities.length === 0}
            >
              Add to rank tracker
            </TableBulkActionButton>
          </div>
        }
      />
    </>
  );
}
