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
    const { test_id } = await req.json();

    if (!test_id) throw new Error("test_id is required");

    // Get the drift test (RLS ensures tenant access)
    const { data: test, error: tErr } = await client
      .from("drift_tests")
      .select("*, processes(name)")
      .eq("id", test_id)
      .maybeSingle();

    if (tErr) throw tErr;
    if (!test) throw new Error("Drift test not found");

    // Get latest version for the process
    const { data: version } = await client
      .from("process_versions")
      .select("*")
      .eq("process_id", test.process_id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!version) throw new Error("No version found for process");

    const db = getServiceClient();

    // Create a run for the drift test
    const { data: run, error: runErr } = await db.from("process_runs").insert({
      process_id: test.process_id,
      version_id: version.id,
      tenant_id: test.tenant_id,
      created_by: user.id,
      input_data: test.input_data,
      browser_profile: version.browser_profile,
      status: "pending",
    }).select().single();

    if (runErr) throw runErr;

    // Execute via TinyFish
    try {
      const tfResult = await createTinyFishRun({
        url: (test.input_data as any)?.url ?? "about:blank",
        instructions: version.instructions ?? "",
        input_data: test.input_data as Record<string, unknown>,
        browser_profile: version.browser_profile as "lite" | "stealth",
      });

      await db.from("process_runs").update({
        tinyfish_run_id: tfResult.id,
        streaming_url: tfResult.streamingUrl ?? null,
        status: "running",
        started_at: new Date().toISOString(),
      }).eq("id", run.id);

      // Update drift test
      await db.from("drift_tests").update({
        last_run_id: run.id,
        last_run_at: new Date().toISOString(),
        last_status: "running",
      }).eq("id", test_id);

      await db.from("run_events").insert({
        run_id: run.id,
        event_type: "drift_test_started",
        payload: { drift_test_id: test_id, tinyfish_run_id: tfResult.id },
      });

      return new Response(
        JSON.stringify({ run_id: run.id, tinyfish_run_id: tfResult.id, status: "running" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (tfError: unknown) {
      await db.from("process_runs").update({ status: "failed" }).eq("id", run.id);
      await db.from("drift_tests").update({
        last_run_id: run.id,
        last_run_at: new Date().toISOString(),
        last_status: "failed",
      }).eq("id", test_id);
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
