import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { event, tenant_id, payload } = await req.json();

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Get active webhooks for this tenant that subscribe to this event
    const { data: webhooks, error } = await supabase
      .from("webhook_subscriptions")
      .select("*")
      .eq("tenant_id", tenant_id)
      .eq("active", true)
      .contains("events", [event]);

    if (error) {
      console.error("Error fetching webhooks:", error);
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!webhooks || webhooks.length === 0) {
      return new Response(JSON.stringify({ dispatched: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Dispatch to all matching webhooks
    const results = await Promise.allSettled(
      webhooks.map(async (wh) => {
        const body = JSON.stringify({
          event,
          timestamp: new Date().toISOString(),
          payload,
        });

        // Create HMAC signature if secret exists
        let signature = "";
        if (wh.secret) {
          const encoder = new TextEncoder();
          const key = await crypto.subtle.importKey(
            "raw",
            encoder.encode(wh.secret),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign"]
          );
          const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
          signature = Array.from(new Uint8Array(sig))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "User-Agent": "ProcessContractCloud/1.0",
        };
        if (signature) {
          headers["X-Webhook-Signature"] = signature;
        }

        const res = await fetch(wh.url, {
          method: "POST",
          headers,
          body,
        });

        return { webhook_id: wh.id, status: res.status };
      })
    );

    return new Response(
      JSON.stringify({ dispatched: webhooks.length, results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Webhook dispatch error:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
