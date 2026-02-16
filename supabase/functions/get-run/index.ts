import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { getUser } from "../_shared/supabase.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { getTinyFishRun } from "../_shared/tinyfish.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing authorization header");

    const { client } = await getUser(authHeader);
    const url = new URL(req.url);
    const runId = url.searchParams.get("run_id");
    if (!runId) throw new Error("run_id is required");

    // Get run (RLS ensures tenant access)
    const { data: run, error } = await client
      .from("process_runs")
      .select("*, processes(name), process_versions(version)")
      .eq("id", runId)
      .maybeSingle();

    if (error) throw error;
    if (!run) throw new Error("Run not found");

    // --- FALLBACK: If run is stuck in "pending" for >15s, trigger execute-run ---
    if (run.status === "pending" && !run.tinyfish_run_id) {
      const createdAt = new Date(run.created_at).getTime();
      const now = Date.now();
      if (now - createdAt > 15_000) {
        console.log("Pending run detected without TinyFish ID, triggering execute-run fallback");
        const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

        // Fire-and-forget — execute-run handles its own locking
        const execController = new AbortController();
        setTimeout(() => execController.abort(), 3000);

        fetch(`${supabaseUrl}/functions/v1/execute-run`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ run_id: run.id }),
          signal: execController.signal,
        }).catch(() => {});
      }

      // Return current state — next poll will see updated status
      return new Response(
        JSON.stringify({ ...run, events: [], evidence: [] }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- Handle runs with placeholder IDs (legacy stuck runs) ---
    if (run.status === "running" && run.tinyfish_run_id?.startsWith("pending-")) {
      const createdAt = new Date(run.created_at).getTime();
      const now = Date.now();
      // If stuck for >5 minutes with a placeholder, mark as failed
      if (now - createdAt > 300_000) {
        const db = getServiceClient();
        await db.from("process_runs").update({
          status: "failed",
          completed_at: new Date().toISOString(),
          goal_success: false,
        }).eq("id", run.id);

        await db.from("run_events").insert({
          run_id: run.id,
          event_type: "failed",
          payload: { message: "Run timed out — TinyFish did not return a valid ID" },
        });

        return new Response(
          JSON.stringify({ ...run, status: "failed", goal_success: false, events: [], evidence: [] }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Not old enough to fail — just return current state
      return new Response(
        JSON.stringify({ ...run, events: [], evidence: [] }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- If run is running with a real TinyFish ID, poll TinyFish ---
    if (run.status === "running" && run.tinyfish_run_id && !run.tinyfish_run_id.startsWith("pending-")) {
      try {
        const tfRun = await getTinyFishRun(run.tinyfish_run_id);
        const db = getServiceClient();

        if (tfRun.status === "COMPLETED" || tfRun.status === "FAILED") {
          const isInfraComplete = tfRun.status === "COMPLETED";
          const goalSuccess = isInfraComplete ? (tfRun.goalSuccess ?? null) : false;

          await db.from("process_runs").update({
            status: isInfraComplete ? "completed" : "failed",
            completed_at: new Date().toISOString(),
            output_data: tfRun.output ?? null,
            goal_success: goalSuccess,
          }).eq("id", run.id);

          await db.from("run_events").insert({
            run_id: run.id,
            event_type: isInfraComplete ? "completed" : "failed",
            payload: { tinyfish_status: tfRun.status, goal_success: goalSuccess },
          });

          // If failed due to bot-block, try retry with escalation
          if (tfRun.status === "FAILED" && tfRun.failureReason?.includes("bot") && run.retry_count < 2) {
            const nextProfile = run.retry_count === 0 ? "stealth" : "lite";
            const proxy = run.retry_count === 1 ? { country_code: "US" } : undefined;

            await db.from("process_runs").update({
              status: "retrying",
              retry_count: run.retry_count + 1,
            }).eq("id", run.id);

            await db.from("run_events").insert({
              run_id: run.id,
              event_type: "retry",
              payload: {
                reason: "bot-block detected",
                new_profile: nextProfile,
                proxy,
                retry_count: run.retry_count + 1,
              },
            });
          }

          return new Response(
            JSON.stringify({
              ...run,
              status: isInfraComplete ? "completed" : "failed",
              goal_success: goalSuccess,
              output_data: tfRun.output ?? null,
            }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } catch (pollErr) {
        console.error("TinyFish poll error:", pollErr);
        // If poll fails, return cached data
      }
    }

    // Get events
    const { data: events } = await client
      .from("run_events")
      .select("*")
      .eq("run_id", runId)
      .order("created_at", { ascending: true });

    // Get evidence
    const { data: evidence } = await client
      .from("evidence_artifacts")
      .select("*")
      .eq("run_id", runId);

    return new Response(
      JSON.stringify({ ...run, events: events ?? [], evidence: evidence ?? [] }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
