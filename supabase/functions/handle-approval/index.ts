import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { getUser } from "../_shared/supabase.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { createTinyFishRun } from "../_shared/tinyfish.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing authorization header");

    const { user, client } = await getUser(authHeader);
    const { approval_id, decision, reason } = await req.json();

    if (!approval_id || !["approved", "rejected"].includes(decision)) {
      throw new Error("approval_id and decision (approved|rejected) are required");
    }

    // Get approval (RLS ensures tenant access)
    const { data: approval, error: aErr } = await client
      .from("approvals")
      .select("*")
      .eq("id", approval_id)
      .eq("status", "pending")
      .maybeSingle();

    if (aErr) throw aErr;
    if (!approval) throw new Error("Approval not found or already decided");

    const db = getServiceClient();

    // Update approval
    await db.from("approvals").update({
      status: decision,
      decided_by: user.id,
      decided_at: new Date().toISOString(),
      reason: reason ?? null,
    }).eq("id", approval_id);

    // Record event
    await db.from("run_events").insert({
      run_id: approval.run_id,
      event_type: `approval_${decision}`,
      payload: { decided_by: user.id, reason },
    });

    if (decision === "rejected") {
      await db.from("process_runs").update({ status: "rejected" }).eq("id", approval.run_id);
      return new Response(
        JSON.stringify({ status: "rejected", run_id: approval.run_id }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // If approved, execute the run
    const { data: run } = await db
      .from("process_runs")
      .select("*, process_versions(*)")
      .eq("id", approval.run_id)
      .single();

    if (!run) throw new Error("Run not found");

    await db.from("process_runs").update({ status: "pending" }).eq("id", run.id);

    try {
      const version = run.process_versions;
      const tfResult = await createTinyFishRun({
        url: (run.input_data as any)?.url ?? "about:blank",
        instructions: version.instructions ?? "",
        input_data: run.input_data as Record<string, unknown>,
        browser_profile: version.browser_profile as "lite" | "stealth",
      });

      await db.from("process_runs").update({
        tinyfish_run_id: tfResult.id,
        streaming_url: tfResult.streamingUrl ?? null,
        status: "running",
        started_at: new Date().toISOString(),
      }).eq("id", run.id);

      if (tfResult.streamingUrl) {
        await db.from("evidence_artifacts").insert({
          run_id: run.id,
          artifact_type: "streaming_url",
          url: tfResult.streamingUrl,
          ttl_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          metadata: { tinyfish_run_id: tfResult.id },
        });
      }

      return new Response(
        JSON.stringify({ status: "running", run_id: run.id, tinyfish_run_id: tfResult.id }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (tfError: unknown) {
      await db.from("process_runs").update({ status: "failed" }).eq("id", run.id);
      throw tfError;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
