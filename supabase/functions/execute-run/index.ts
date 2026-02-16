import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { submitTinyFishRun } from "../_shared/tinyfish.ts";

/**
 * execute-run: Handles TinyFish execution independently.
 * Called by run-process (fire-and-forget) and by get-run (fallback for stuck pending runs).
 * Uses atomic DB lock (status: pending → running) to prevent duplicate executions.
 */
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { run_id } = await req.json();
    if (!run_id) throw new Error("run_id is required");

    const db = getServiceClient();

    // Atomic lock: only proceed if status is still "pending"
    const { data: run, error: lockError } = await db
      .from("process_runs")
      .update({ status: "running", started_at: new Date().toISOString() })
      .eq("id", run_id)
      .eq("status", "pending")
      .select("*, process_versions(instructions)")
      .single();

    if (lockError || !run) {
      // Already picked up by another invocation or not found
      return new Response(
        JSON.stringify({ message: "Run already started or not found" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    await db.from("run_events").insert({
      run_id: run.id,
      event_type: "started",
      payload: { message: "Submitting to TinyFish" },
    });

    // Call TinyFish — this blocks up to 140s
    const goal = (run as any).process_versions?.instructions ?? "Complete the task";
    const url = (run.input_data as any)?.url ?? "about:blank";

    const tfResult = await submitTinyFishRun({ url, goal, input_data: run.input_data as Record<string, unknown> });

    if (tfResult.id.startsWith("pending-")) {
      // TinyFish timed out — mark as failed
      await db.from("process_runs").update({
        status: "failed",
        completed_at: new Date().toISOString(),
        goal_success: false,
      }).eq("id", run_id);

      await db.from("run_events").insert({
        run_id: run.id,
        event_type: "failed",
        payload: { message: "TinyFish execution timed out (>140s)" },
      });

      return new Response(
        JSON.stringify({ success: false, error: "TinyFish timed out" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Got a real TinyFish ID — check if the response includes final results
    const updates: Record<string, unknown> = {
      tinyfish_run_id: tfResult.id,
      streaming_url: tfResult.streamingUrl ?? null,
    };

    // If TinyFish /run returned final result data (it's synchronous), capture it
    if (tfResult.status === "COMPLETED" || tfResult.status === "FAILED") {
      updates.status = tfResult.status === "COMPLETED" ? "completed" : "failed";
      updates.completed_at = new Date().toISOString();
      updates.goal_success = tfResult.goalSuccess ?? null;
      updates.output_data = tfResult.output ?? null;

      await db.from("run_events").insert({
        run_id: run.id,
        event_type: tfResult.status === "COMPLETED" ? "completed" : "failed",
        payload: {
          tinyfish_run_id: tfResult.id,
          goal_success: tfResult.goalSuccess,
        },
      });
    } else {
      // TinyFish returned an ID but run is still in progress — poller will handle
      await db.from("run_events").insert({
        run_id: run.id,
        event_type: "tinyfish_submitted",
        payload: { tinyfish_run_id: tfResult.id },
      });
    }

    await db.from("process_runs").update(updates).eq("id", run_id);

    return new Response(
      JSON.stringify({ success: true, tinyfish_run_id: tfResult.id }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    console.error("execute-run error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";

    // Try to mark the run as failed
    try {
      const { run_id } = await new Response(JSON.stringify({})).json().catch(() => ({})) as any;
      if (run_id) {
        const db = getServiceClient();
        await db.from("process_runs").update({
          status: "failed",
          completed_at: new Date().toISOString(),
          goal_success: false,
        }).eq("id", run_id);
      }
    } catch {}

    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
