const TINYFISH_BASE = "https://agent.tinyfish.ai/v1/automation";

function getApiKey(): string {
  const key = Deno.env.get("TINYFISH_API_KEY");
  if (!key) throw new Error("TINYFISH_API_KEY is not configured");
  return key;
}

export interface TinyFishRunRequest {
  url: string;
  goal: string;
  input_data?: Record<string, unknown>;
  browser_profile?: "lite" | "stealth";
}

export interface TinyFishSubmitResult {
  id: string;
  streamingUrl?: string;
  // Full result data when /run returns synchronously
  status?: string;
  goalSuccess?: boolean;
  output?: unknown;
  failureReason?: string;
}

export interface TinyFishRunResult {
  id: string;
  status: string;
  result?: unknown;
  streamingUrl?: string;
  goalSuccess?: boolean;
  output?: unknown;
  failureReason?: string;
}

/**
 * Submit a run to TinyFish. The /run endpoint is synchronous and blocks
 * until completion, so this may take up to 140s. Returns the full result
 * data including status, output, and goalSuccess when available.
 */
export async function submitTinyFishRun(params: TinyFishRunRequest): Promise<TinyFishSubmitResult> {
  // 140s timeout — Edge functions have a 150s limit, leaving 10s for DB writes.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 140_000);

  try {
    const res = await fetch(`${TINYFISH_BASE}/run`, {
      method: "POST",
      headers: {
        "X-API-Key": getApiKey(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: params.url,
        goal: params.goal,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`TinyFish submit failed [${res.status}]: ${body}`);
    }

    const data = await res.json();
    console.log("TinyFish /run response:", JSON.stringify(data));

    return {
      id: data.id ?? data.runId ?? data.run_id ?? crypto.randomUUID(),
      streamingUrl: data.streamingUrl ?? data.streaming_url,
      status: data.status,
      goalSuccess: data.goalSuccess ?? data.goal_success,
      output: data.output ?? data.result,
      failureReason: data.failureReason ?? data.failure_reason,
    };
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    if (err instanceof DOMException && err.name === "AbortError") {
      console.warn("TinyFish /run timed out after 140s, returning placeholder");
      return { id: `pending-${crypto.randomUUID()}` };
    }
    throw err;
  }
}

/** Poll TinyFish for run status */
export async function getTinyFishRun(runId: string): Promise<TinyFishRunResult> {
  const res = await fetch(`${TINYFISH_BASE}/run/${runId}`, {
    headers: {
      "X-API-Key": getApiKey(),
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`TinyFish poll failed [${res.status}]: ${body}`);
  }

  const data = await res.json();
  return {
    id: runId,
    status: data.status ?? "unknown",
    result: data.result,
    output: data.output ?? data.result,
    goalSuccess: data.goalSuccess ?? data.goal_success,
    streamingUrl: data.streamingUrl,
    failureReason: data.failureReason ?? data.failure_reason,
  };
}
