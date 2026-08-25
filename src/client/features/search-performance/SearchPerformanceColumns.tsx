import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import type { MutableRefObject } from "react";
import { makeSelectionColumn } from "@/client/components/table/AppDataTable";
import { SortableHeader } from "@/client/components/table/SortableHeader";
import type { SelectionAnchor } from "@/client/components/table/tableSelection";
import type {
  getSearchPerformanceCannibalization,
  getSearchPerformanceReport,
  getSearchPerformanceTable,
} from "@/serverFunctions/searchPerformance";

export type Report = Extract<
  Awaited<ReturnType<typeof getSearchPerformanceReport>>,
  { connected: true }
>;
export type SearchPerformanceTableRow = Extract<
  Awaited<ReturnType<typeof getSearchPerformanceTable>>,
  { connected: true }
>["rows"][number];
type DimensionRow = SearchPerformanceTableRow;
type StrikingRow = Report["strikingDistance"][number];
type CannibalizationRow = Extract<
  Awaited<ReturnType<typeof getSearchPerformanceCannibalization>>,
  { connected: true }
>["rows"][number];

const numberFormat = new Intl.NumberFormat("en-US");

export function formatCount(value: number): string {
  return numberFormat.format(Math.round(value));
}

export function formatCtr(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatPosition(value: number): string {
  return value.toFixed(1);
}

const rightAligned = {
  headerClassName: "text-right",
  cellClassName: "text-right tabular-nums",
} as const;

const dimensionHelper = createColumnHelper<DimensionRow>();

export function buildDimensionColumns(
  keyLabel: string,
): ColumnDef<DimensionRow>[] {
  return [
    dimensionHelper.accessor("key", {
      enableSorting: false,
      header: () => keyLabel,
      cell: ({ getValue }) => (
        <span className="block max-w-xl truncate" title={getValue()}>
          {getValue()}
        </span>
      ),
    }),
    dimensionHelper.accessor("clicks", {
      header: ({ column }) => (
        <SortableHeader column={column} label="Clicks" align="right" />
      ),
      cell: ({ getValue }) => formatCount(getValue()),
      meta: rightAligned,
    }),
    dimensionHelper.accessor("impressions", {
      header: ({ column }) => (
        <SortableHeader column={column} label="Impressions" align="right" />
      ),
      cell: ({ getValue }) => formatCount(getValue()),
      meta: rightAligned,
    }),
    dimensionHelper.accessor("ctr", {
      header: ({ column }) => (
        <SortableHeader column={column} label="CTR" align="right" />
      ),
      cell: ({ getValue }) => formatCtr(getValue()),
      meta: rightAligned,
    }),
    dimensionHelper.accessor("position", {
      header: ({ column }) => (
        <SortableHeader column={column} label="Position" align="right" />
      ),
      cell: ({ getValue }) => formatPosition(getValue()),
      meta: rightAligned,
    }),
  ];
}

const strikingHelper = createColumnHelper<StrikingRow>();

export function buildStrikingColumns(
  anchorRef: MutableRefObject<SelectionAnchor | null>,
  trackedKeywords: ReadonlySet<string>,
): ColumnDef<StrikingRow>[] {
  return [
    makeSelectionColumn<StrikingRow>(anchorRef),
    strikingHelper.accessor("query", {
      enableSorting: false,
      header: () => "Query",
      cell: ({ getValue }) => {
        const query = getValue();
        const tracked = trackedKeywords.has(query.trim().toLowerCase());
        return (
          <div className="flex max-w-xs items-center gap-2">
            <span className="truncate" title={query}>
              {query}
            </span>
            {tracked ? (
              <span className="badge badge-ghost badge-xs shrink-0">Tracked</span>
            ) : null}
          </div>
        );
      },
    }),
    strikingHelper.accessor("page", {
      enableSorting: false,
      header: () => "Page",
      // GSC page keys are canonical http(s) URLs of the verified property;
      // the scheme check is defense-in-depth before rendering an href.
      cell: ({ getValue }) =>
        /^https?:\/\//.test(getValue()) ? (
          <a
            href={getValue()}
            target="_blank"
            rel="noreferrer"
            className="link link-hover block max-w-sm truncate"
            title={getValue()}
          >
            {getValue()}
          </a>
        ) : (
          <span className="block max-w-sm truncate" title={getValue()}>
            {getValue()}
          </span>
        ),
    }),
    strikingHelper.accessor("impressions", {
      header: ({ column }) => (
        <SortableHeader column={column} label="Impressions" align="right" />
      ),
      cell: ({ getValue }) => formatCount(getValue()),
      meta: rightAligned,
    }),
    strikingHelper.accessor("clicks", {
      header: ({ column }) => (
        <SortableHeader column={column} label="Clicks" align="right" />
      ),
      cell: ({ getValue }) => formatCount(getValue()),
      meta: rightAligned,
    }),
    strikingHelper.accessor("position", {
      header: ({ column }) => (
        <SortableHeader column={column} label="Position" align="right" />
      ),
      cell: ({ getValue }) => formatPosition(getValue()),
      meta: rightAligned,
    }),
  ];
}

const cannibalizationHelper = createColumnHelper<CannibalizationRow>();

export function buildCannibalizationColumns(): ColumnDef<CannibalizationRow>[] {
  return [
    cannibalizationHelper.accessor("query", {
      enableSorting: false,
      header: () => "Query",
      cell: ({ row, getValue }) => (
        <div className="flex max-w-xs items-center gap-2">
          <span className="truncate" title={getValue()}>
            {getValue()}
          </span>
          {row.original.tracked ? (
            <span className="badge badge-ghost badge-xs shrink-0">Tracked</span>
          ) : null}
        </div>
      ),
    }),
    cannibalizationHelper.accessor("pages", {
      enableSorting: false,
      header: () => "Competing pages",
      cell: ({ getValue }) => {
        const pages = getValue().filter((page) => page.clicks > 0);
        return (
          <div className="space-y-1 text-xs">
            {pages.slice(0, 3).map((page) => (
              <div key={page.url} className="flex items-center gap-2">
                <a
                  href={page.url}
                  target="_blank"
                  rel="noreferrer"
                  className="link link-hover max-w-sm truncate"
                  title={page.url}
                >
                  {page.url}
                </a>
                <span className="shrink-0 tabular-nums text-base-content/60">
                  {formatCount(page.clicks)} clicks
                </span>
              </div>
            ))}
            {pages.length > 3 ? (
              <span className="text-base-content/50">
                +{pages.length - 3} more
              </span>
            ) : null}
          </div>
        );
      },
    }),
    cannibalizationHelper.accessor("totalClicks", {
      header: ({ column }) => (
        <SortableHeader column={column} label="Total clicks" align="right" />
      ),
      cell: ({ getValue }) => formatCount(getValue()),
      meta: rightAligned,
    }),
    cannibalizationHelper.accessor("targetUrl", {
      enableSorting: false,
      header: () => "Target URL",
      cell: ({ getValue, row }) => {
        const targetUrl = getValue();
        if (!targetUrl) {
          return <span className="text-base-content/40">—</span>;
        }
        const matches = row.original.targetMatchesTopPage;
        return (
          <div className="max-w-sm">
            <a
              href={targetUrl}
              target="_blank"
              rel="noreferrer"
              className="link link-hover block truncate"
              title={targetUrl}
            >
              {targetUrl}
            </a>
            {matches === false ? (
              <span className="text-xs text-warning">Not top page</span>
            ) : matches ? (
              <span className="text-xs text-success">Matches top page</span>
            ) : null}
          </div>
        );
      },
    }),
  ];
}
