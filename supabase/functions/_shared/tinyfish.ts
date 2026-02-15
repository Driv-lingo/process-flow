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

export interface TinyFishRunResult {
  id: string;
  status: string;
  result?: unknown;
  streamingUrl?: string;
  goalSuccess?: boolean;
  output?: unknown;
  failureReason?: string;
}

/** Fire-and-forget: submit a run and return immediately with the run ID */
export async function submitTinyFishRun(params: TinyFishRunRequest): Promise<{ id: string; streamingUrl?: string }> {
  // Use a 140s timeout — TinyFish /run is synchronous and waits for completion.
  // Edge functions have a 150s limit, so we use 140s to leave room for DB writes.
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
    return {
      id: data.id ?? data.runId ?? crypto.randomUUID(),
      streamingUrl: data.streamingUrl ?? data.streaming_url,
    };
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    if (err instanceof DOMException && err.name === "AbortError") {
      // TinyFish didn't respond in time — return a placeholder ID
      // The get-run poller will pick up the actual status later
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

/** Legacy: synchronous SSE run (kept for backward compat) */
export async function createTinyFishRun(params: TinyFishRunRequest): Promise<TinyFishRunResult> {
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
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`TinyFish run failed [${res.status}]: ${body}`);
  }

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let fullText = "";
  let lastEventData: any = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    fullText += chunk;

    const lines = chunk.split("\n");
    for (const line of lines) {
      if (line.startsWith("data: ")) {
        try {
          lastEventData = JSON.parse(line.slice(6));
        } catch {
          lastEventData = { text: line.slice(6) };
        }
      }
    }
  }

  const runId = crypto.randomUUID();
  return {
    id: runId,
    status: "completed",
    result: lastEventData ?? { raw: fullText },
  };
}
