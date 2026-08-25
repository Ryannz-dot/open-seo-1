import { useQuery } from "@tanstack/react-query";
import { getInternalLinkOpportunities } from "@/serverFunctions/audit";

export function InternalLinkOpportunitiesPanel({
  projectId,
  auditId,
}: {
  projectId: string;
  auditId: string;
}) {
  const query = useQuery({
    queryKey: ["internalLinkOpportunities", projectId, auditId],
    queryFn: () =>
      getInternalLinkOpportunities({ data: { projectId, auditId } }),
  });

  const opportunities = query.data?.opportunities ?? [];

  if (query.isPending) {
    return <div className="skeleton h-24" aria-busy />;
  }

  if (opportunities.length === 0) {
    return (
      <p className="text-sm text-base-content/60">
        No internal link opportunities yet. Add key pages to project context to
        get suggestions after a completed audit.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table table-sm">
        <thead>
          <tr>
            <th>Source page</th>
            <th>Link to</th>
            <th>Inbound to target</th>
          </tr>
        </thead>
        <tbody>
          {opportunities.slice(0, 8).map((row) => (
            <tr key={`${row.sourceUrl}-${row.targetUrl}`}>
              <td className="max-w-xs truncate">{row.sourceUrl}</td>
              <td className="max-w-xs truncate">{row.targetUrl}</td>
              <td className="tabular-nums">{row.inboundLinksToTarget}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
