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

    // If run is still running and has a TinyFish run ID, poll TinyFish for updates
    if (run.status === "running" && run.tinyfish_run_id) {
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
      } catch {
        // If TinyFish poll fails, return cached data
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
