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
}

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

  // Read SSE stream to completion
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let fullText = "";
  let lastEventData: any = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    fullText += chunk;

    // Parse SSE events from chunk
    const lines = chunk.split("\n");
    for (const line of lines) {
      if (line.startsWith("data: ")) {
        try {
          lastEventData = JSON.parse(line.slice(6));
        } catch {
          // not JSON, just text
          lastEventData = { text: line.slice(6) };
        }
      }
    }
  }

  // Return parsed result
  const runId = crypto.randomUUID();
  return {
    id: runId,
    status: "completed",
    result: lastEventData ?? { raw: fullText },
  };
}
