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

    // If needs approval, create approval request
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

    // Execute via TinyFish
    try {
      const tfResult = await createTinyFishRun({
        url: (input_data as any)?.url ?? "about:blank",
        instructions: version.instructions ?? "",
        input_data,
        browser_profile: version.browser_profile as "lite" | "stealth",
      });

      // Update run with TinyFish data
      await db.from("process_runs").update({
        tinyfish_run_id: tfResult.id,
        streaming_url: tfResult.streamingUrl ?? null,
        status: "running",
        started_at: new Date().toISOString(),
      }).eq("id", run.id);

      // Store streaming URL as evidence artifact
      if (tfResult.streamingUrl) {
        await db.from("evidence_artifacts").insert({
          run_id: run.id,
          artifact_type: "streaming_url",
          url: tfResult.streamingUrl,
          ttl_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          metadata: { tinyfish_run_id: tfResult.id },
        });
      }

      await db.from("run_events").insert({
        run_id: run.id,
        event_type: "started",
        payload: { tinyfish_run_id: tfResult.id },
      });

      return new Response(
        JSON.stringify({
          run_id: run.id,
          tinyfish_run_id: tfResult.id,
          streaming_url: tfResult.streamingUrl,
          status: "running",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (tfError: unknown) {
      // Mark run as failed if TinyFish call fails
      await db.from("process_runs").update({ status: "failed" }).eq("id", run.id);
      await db.from("run_events").insert({
        run_id: run.id,
        event_type: "error",
        payload: { message: tfError instanceof Error ? tfError.message : "Unknown TinyFish error" },
      });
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
