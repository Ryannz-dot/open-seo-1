import { waitUntil } from "cloudflare:workers";
import {
  queryHistoryRecord,
  queryRecord,
  type CruxFormFactor,
} from "@/server/lib/cruxClient";
import { AppError } from "@/server/lib/errors";
import { buildCacheKey, getCached, setCached } from "@/server/lib/r2-cache";
import {
  shapeCruxHistory,
  shapeCruxRecord,
} from "@/server/features/crux/cruxShaping";
import { cruxSnapshotSchema, type CruxSnapshot } from "@/types/schemas/crux";

const CRUX_SNAPSHOT_TTL_SECONDS = 86_400;

type CruxSnapshotResult =
  | { status: "ok"; snapshot: CruxSnapshot }
  | { status: "no_data" };

function resolveOrigin(domain: string | null): string | null {
  if (!domain) return null;
  return /^https?:\/\//i.test(domain) ? domain : `https://${domain}`;
}

/** Apex origins that 404 may have data on www — try both before giving up. */
function originFallbacks(origin: string): string[] {
  try {
    const url = new URL(origin);
    if (url.hostname.startsWith("www.")) return [origin];
    return [origin, `https://www.${url.hostname}`];
  } catch {
    return [origin];
  }
}

async function fetchSnapshotForTarget(
  target: { origin?: string; url?: string },
  formFactor: CruxFormFactor,
): Promise<CruxSnapshotResult & { originQueried?: string }> {
  const cacheKey = await buildCacheKey("crux:snapshot", {
    ...target,
    formFactor,
  });
  const cached = cruxSnapshotSchema.safeParse(await getCached(cacheKey));
  if (cached.success) {
    return { status: "ok", snapshot: cached.data };
  }

  const [recordResult, historyResult] = await Promise.all([
    queryRecord({ ...target, formFactor }),
    queryHistoryRecord({ ...target, formFactor }),
  ]);

  if (recordResult.status === "no_data") {
    return { status: "no_data" };
  }

  const snapshot: CruxSnapshot = {
    record: shapeCruxRecord(recordResult.record),
    history:
      historyResult.status === "ok"
        ? shapeCruxHistory(historyResult.record)
        : [],
    fetchedAt: new Date().toISOString(),
    originQueried: target.origin ?? target.url,
  };

  waitUntil(
    setCached(cacheKey, snapshot, CRUX_SNAPSHOT_TTL_SECONDS).catch((error) => {
      console.error("crux.snapshot.cache-write failed:", error);
    }),
  );

  return { status: "ok", snapshot };
}

async function getSnapshot(input: {
  domain: string | null;
  url?: string;
  formFactor: CruxFormFactor;
}): Promise<CruxSnapshotResult> {
  const origin = input.url ? null : resolveOrigin(input.domain);
  if (!input.url && !origin) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Provide a url or set the project's domain first",
    );
  }

  if (input.url) {
    return fetchSnapshotForTarget({ url: input.url }, input.formFactor);
  }

  for (const candidate of originFallbacks(origin ?? "")) {
    const result = await fetchSnapshotForTarget(
      { origin: candidate },
      input.formFactor,
    );
    if (result.status === "ok") return result;
  }

  return { status: "no_data" };
}

export const CruxService = {
  getSnapshot,
};
