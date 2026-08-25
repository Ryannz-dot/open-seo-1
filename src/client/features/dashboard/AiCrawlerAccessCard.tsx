import { useQuery } from "@tanstack/react-query";
import {
  CardShell,
  EmptyCardBody,
} from "@/client/features/dashboard/cardParts";
import { getAiCrawlerAccessSummary } from "@/serverFunctions/audit";

export function AiCrawlerAccessCard({
  projectId,
  domain,
}: {
  projectId: string;
  domain: string;
}) {
  const query = useQuery({
    queryKey: ["aiCrawlerAccess", projectId],
    queryFn: () => getAiCrawlerAccessSummary({ data: { projectId } }),
    enabled: Boolean(domain),
  });

  const access = query.data;

  return (
    <CardShell title="AI crawler access" stamp="robots.txt · llms.txt">
      {query.isPending ?
        <div className="skeleton h-20" aria-busy />
      : !access ?
        <EmptyCardBody
          message="Set a project domain to evaluate AI crawler access."
          cta={null}
        />
      : <>
          <div className="flex flex-wrap gap-2">
            {access.agents.map((agent) => (
              <span
                key={agent.agent}
                className={`badge badge-sm ${agent.allowed ? "badge-success badge-outline" : "badge-error badge-outline"}`}
              >
                {agent.agent}: {agent.allowed ? "allowed" : "blocked"}
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs text-base-content/60">
            {access.llmsTxt.checked ?
              access.llmsTxt.found ?
                "llms.txt is present."
              : "No llms.txt found."
            : "llms.txt not checked."}
          </p>
        </>
      }
    </CardShell>
  );
}
