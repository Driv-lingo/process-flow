import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { getUser, getServiceClient } from "../_shared/supabase.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing authorization header");

    const { user, client } = await getUser(authHeader);
    const { process_id, input_data } = await req.json();

    if (!process_id) throw new Error("process_id is required");

    // Get user's tenant
    const { data: profile } = await client
      .from("profiles")
      .select("tenant_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (!profile) throw new Error("Profile not found");

    // Get latest version
    const { data: version } = await client
      .from("process_versions")
      .select("*")
      .eq("process_id", process_id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!version) throw new Error("No version found for this process");

    // Check for approval policies
    const { data: policies } = await client
      .from("policies")
      .select("*")
      .eq("process_id", process_id)
      .eq("type", "approval");

    const needsApproval = (policies?.length ?? 0) > 0;

    // Create the run record
    const db = getServiceClient();
    const { data: run, error: runError } = await db
      .from("process_runs")
      .insert({
        process_id,
        version_id: version.id,
        tenant_id: profile.tenant_id,
        created_by: user.id,
        input_data: input_data ?? {},
        browser_profile: version.browser_profile,
        status: needsApproval ? "pending_approval" : "pending",
      })
      .select()
      .single();

    if (runError) throw runError;

    // If needs approval, create approval request and return
    if (needsApproval) {
      await db.from("approvals").insert({
        process_id,
        run_id: run.id,
        tenant_id: profile.tenant_id,
        requested_by: user.id,
        status: "pending",
      });

      await db.from("run_events").insert({
        run_id: run.id,
        event_type: "approval_requested",
        payload: { message: "Run is awaiting approval" },
      });

      return new Response(
        JSON.stringify({ run_id: run.id, status: "pending_approval" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Fire-and-forget: invoke execute-run edge function.
    // execute-run runs independently with its own 150s budget.
    // Even if this fetch times out or fails, execute-run continues processing.
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const execController = new AbortController();
    setTimeout(() => execController.abort(), 5000); // 5s timeout — we don't need to wait

    fetch(`${supabaseUrl}/functions/v1/execute-run`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ run_id: run.id }),
      signal: execController.signal,
    }).catch((err) => {
      // Expected: AbortError after 5s. execute-run is still running independently.
      console.log("execute-run fire-and-forget:", err instanceof Error ? err.name : "unknown");
    });

    // Return immediately — client starts polling via get-run
    return new Response(
      JSON.stringify({ run_id: run.id, status: "pending" }),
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
