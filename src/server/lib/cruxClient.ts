import { getRequiredEnvValue } from "@/server/lib/runtime-env";
import { CruxApiError, messageForStatus } from "./cruxErrors";

const CRUX_API_BASE = "https://chromeuxreport.googleapis.com/v1";
const CRUX_REQUEST_TIMEOUT_MS = 30_000;
const CRUX_MAX_RETRIES = 2;
const CRUX_RETRY_BACKOFF_MS = 250;

export type CruxFormFactor = "PHONE" | "DESKTOP" | "TABLET";

export type CruxDate = { year: number; month: number; day: number };

type CruxWireNumber = number | string;

export type CruxHistogramBin = {
  start?: CruxWireNumber;
  end?: CruxWireNumber;
  density?: number;
};

export type CruxMetric = {
  histogram?: CruxHistogramBin[];
  percentiles?: { p75?: CruxWireNumber };
};

export type CruxRecord = {
  key?: { origin?: string; url?: string; formFactor?: string };
  metrics?: Record<string, CruxMetric>;
  collectionPeriod?: { firstDate: CruxDate; lastDate: CruxDate };
};

export type CruxHistoryMetric = {
  histogramTimeseries?: Array<{
    start?: CruxWireNumber;
    end?: CruxWireNumber;
    densities?: Array<number | null>;
  }>;
  percentilesTimeseries?: { p75s?: Array<CruxWireNumber | null> };
};

export type CruxHistoryRecord = {
  key?: { origin?: string; url?: string; formFactor?: string };
  metrics?: Record<string, CruxHistoryMetric>;
  collectionPeriods?: Array<{ firstDate: CruxDate; lastDate: CruxDate }>;
};

type CruxQueryInput = {
  origin?: string;
  url?: string;
  formFactor?: CruxFormFactor;
};

type CruxQueryResult<TRecord> =
  | { status: "ok"; record: TRecord }
  | { status: "no_data" };

function buildRequestBody(input: CruxQueryInput): Record<string, unknown> {
  return {
    ...(input.url ? { url: input.url } : { origin: input.origin }),
    formFactor: input.formFactor ?? "PHONE",
  };
}

async function request<T>(
  path: string,
  body: Record<string, unknown>,
): Promise<{ status: "ok"; data: T } | { status: "no_data" }> {
  const apiKey = await getRequiredEnvValue("CRUX_API_KEY");
  const url = `${CRUX_API_BASE}/${path}?key=${encodeURIComponent(apiKey)}`;
  const signal = AbortSignal.timeout(CRUX_REQUEST_TIMEOUT_MS);

  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (response.ok) {
      return { status: "ok", data: (await response.json()) as T };
    }
    if (response.status === 404) {
      return { status: "no_data" };
    }
    if (response.status >= 500 && attempt < CRUX_MAX_RETRIES) {
      await new Promise((resolve) =>
        setTimeout(resolve, CRUX_RETRY_BACKOFF_MS * (attempt + 1)),
      );
      continue;
    }
    const responseBody = await response.text().catch(() => "");
    throw new CruxApiError(
      response.status,
      messageForStatus(response.status, responseBody),
      responseBody,
    );
  }
}

export async function queryRecord(
  input: CruxQueryInput,
): Promise<CruxQueryResult<CruxRecord>> {
  const result = await request<{ record?: CruxRecord }>(
    "records:queryRecord",
    buildRequestBody(input),
  );
  if (result.status === "no_data") return result;
  return result.data.record
    ? { status: "ok", record: result.data.record }
    : { status: "no_data" };
}

export async function queryHistoryRecord(
  input: CruxQueryInput,
): Promise<CruxQueryResult<CruxHistoryRecord>> {
  const result = await request<{ record?: CruxHistoryRecord }>(
    "records:queryHistoryRecord",
    buildRequestBody(input),
  );
  if (result.status === "no_data") return result;
  return result.data.record
    ? { status: "ok", record: result.data.record }
    : { status: "no_data" };
}
