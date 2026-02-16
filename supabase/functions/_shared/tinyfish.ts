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
 * Submit a run to TinyFish using the SSE endpoint.
 * This returns almost immediately with a run ID — it does NOT block until completion.
 * The get-run poller will check status via getTinyFishRun.
 */
export async function submitTinyFishRun(params: TinyFishRunRequest): Promise<TinyFishSubmitResult> {
  // 30s timeout — SSE endpoint should return the first event (with run ID) very quickly
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30_000);

  try {
    const res = await fetch(`${TINYFISH_BASE}/run-sse`, {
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

    // For SSE, read just enough to extract the run ID from the first event
    const reader = res.body?.getReader();
    if (!reader) throw new Error("No response body from TinyFish SSE");

    const decoder = new TextDecoder();
    let buffer = "";
    let runId: string | null = null;
    let streamingUrl: string | null = null;

    // Read up to 5 chunks to find the run ID
    for (let i = 0; i < 10; i++) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // Parse SSE events — look for data lines
      const lines = buffer.split("\n");
      for (const line of lines) {
        if (line.startsWith("data: ")) {
          try {
            const data = JSON.parse(line.slice(6));
            console.log("TinyFish SSE event:", JSON.stringify(data));
            runId = data.id ?? data.runId ?? data.run_id ?? runId;
            streamingUrl = data.streamingUrl ?? data.streaming_url ?? streamingUrl;

            // If we got a run ID, we can stop reading
            if (runId) break;
          } catch {
            // Not valid JSON yet, continue
          }
        }
      }
      if (runId) break;
    }

    // Cancel the SSE stream — we don't need to wait for completion
    try { reader.cancel(); } catch {}

    if (!runId) {
      // Fallback: try the synchronous endpoint with a short timeout to at least get an ID
      console.warn("No run ID from SSE, falling back to /run endpoint");
      return await submitTinyFishRunSync(params);
    }

    return {
      id: runId,
      streamingUrl: streamingUrl ?? undefined,
    };
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    if (err instanceof DOMException && err.name === "AbortError") {
      console.warn("TinyFish SSE timed out after 30s, trying sync fallback");
      return await submitTinyFishRunSync(params);
    }
    throw err;
  }
}

/**
 * Fallback: submit via synchronous /run with a short timeout.
 * We only need the run ID, not the full result.
 */
async function submitTinyFishRunSync(params: TinyFishRunRequest): Promise<TinyFishSubmitResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 140_000);

  try {
    const res = await fetch(`${TINYFISH_BASE}/run`, {
      method: "POST",
      headers: {
        "X-API-Key": getApiKey(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url: params.url, goal: params.goal }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`TinyFish sync submit failed [${res.status}]: ${body}`);
    }

    const data = await res.json();
    console.log("TinyFish /run sync response:", JSON.stringify(data));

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
      console.warn("TinyFish sync timed out after 140s");
      return { id: `pending-${crypto.randomUUID()}` };
    }
    throw err;
  }
}

/** Poll TinyFish for run status — uses /v1/runs/:id endpoint */
export async function getTinyFishRun(runId: string): Promise<TinyFishRunResult> {
  const res = await fetch(`https://agent.tinyfish.ai/v1/runs/${runId}`, {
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
