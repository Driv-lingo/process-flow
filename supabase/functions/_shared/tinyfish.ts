const TINYFISH_BASE = "https://api.tinyfish.io/v1";

function getApiKey(): string {
  const key = Deno.env.get("TINYFISH_API_KEY");
  if (!key) throw new Error("TINYFISH_API_KEY is not configured");
  return key;
}

export interface TinyFishRunRequest {
  url: string;
  instructions: string;
  input_data?: Record<string, unknown>;
  browser_profile?: "lite" | "stealth";
  proxy?: { country_code: string };
}

export async function createTinyFishRun(params: TinyFishRunRequest) {
  const res = await fetch(`${TINYFISH_BASE}/runs`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${getApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`TinyFish create run failed [${res.status}]: ${body}`);
  }
  return await res.json();
}

export async function getTinyFishRun(runId: string) {
  const res = await fetch(`${TINYFISH_BASE}/runs/${runId}`, {
    headers: { "Authorization": `Bearer ${getApiKey()}` },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`TinyFish get run failed [${res.status}]: ${body}`);
  }
  return await res.json();
}
