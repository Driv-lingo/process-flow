import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import StatusBadge from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ExternalLink, RefreshCw, Clock, FileText, Eye } from "lucide-react";
import { format } from "date-fns";

export default function RunDetail() {
  const { id } = useParams<{ id: string }>();
  const [run, setRun] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [evidence, setEvidence] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [polling, setPolling] = useState(false);

  const fetchRun = async (showPolling = false) => {
    if (!id) return;
    if (showPolling) setPolling(true);

    try {
      // Call get-run edge function which polls TinyFish and updates DB status
      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;
      if (!token) throw new Error("Not authenticated");

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const response = await fetch(
        `${supabaseUrl}/functions/v1/get-run?run_id=${id}`,
        {
          headers: {
            "Authorization": `Bearer ${token}`,
            "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
        }
      );

      if (!response.ok) throw new Error("Failed to fetch run");
      const runData = await response.json();

      if (runData.error) throw new Error(runData.error);

      // Separate events and evidence from the response
      const { events: runEvents, evidence: runEvidence, ...runInfo } = runData;
      setRun(runInfo);
      setEvents(runEvents ?? []);
      setEvidence(runEvidence ?? []);
    } catch (err) {
      console.error("fetchRun error:", err);
      // Fallback to direct DB query
      try {
        const [runRes, eventsRes, evidenceRes] = await Promise.all([
          supabase.from("process_runs").select("*, processes(name), process_versions(version)").eq("id", id).maybeSingle(),
          supabase.from("run_events").select("*").eq("run_id", id).order("created_at", { ascending: true }),
          supabase.from("evidence_artifacts").select("*").eq("run_id", id).order("created_at", { ascending: false }),
        ]);
        setRun(runRes.data);
        setEvents(eventsRes.data ?? []);
        setEvidence(evidenceRes.data ?? []);
      } catch {}
    }
    setLoading(false);
    setPolling(false);
  };

  useEffect(() => { fetchRun(); }, [id]);

  // Auto-poll every 5s while run is active
  useEffect(() => {
    if (!run) return;
    const activeStatuses = ["pending", "pending_approval", "running", "retrying"];
    if (!activeStatuses.includes(run.status)) return;

    const interval = setInterval(() => fetchRun(), 5000);
    return () => clearInterval(interval);
  }, [run?.status, id]);

  // Realtime: subscribe to run status changes and new events
  useEffect(() => {
    if (!id) return;

    const channel = supabase
      .channel(`run-detail-${id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "process_runs", filter: `id=eq.${id}` },
        (payload) => {
          setRun((prev: any) => prev ? { ...prev, ...payload.new } : prev);
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "run_events", filter: `run_id=eq.${id}` },
        (payload) => {
          setEvents((prev) => [...prev, payload.new]);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [id]);

  if (loading) return <div className="text-muted-foreground">Loading...</div>;
  if (!run) return <div className="text-muted-foreground">Run not found</div>;

  const duration = run.started_at && run.completed_at
    ? Math.round((new Date(run.completed_at).getTime() - new Date(run.started_at).getTime()) / 1000)
    : null;

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <Link to="/runs">
          <Button variant="ghost" size="icon"><ArrowLeft className="w-4 h-4" /></Button>
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{run.processes?.name ?? "Run"}</h1>
          <p className="text-xs text-muted-foreground font-mono mt-0.5">{run.id}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => fetchRun(true)} disabled={polling}>
          <RefreshCw className={`w-3 h-3 mr-1 ${polling ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Status overview */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="stat-card">
          <span className="text-xs text-muted-foreground uppercase tracking-wider">Status</span>
          <div className="mt-2"><StatusBadge status={run.status} /></div>
        </div>
        <div className="stat-card">
          <span className="text-xs text-muted-foreground uppercase tracking-wider">Goal</span>
          <div className="mt-2 text-lg font-bold font-mono">
            {run.goal_success === null ? (
              <span className="text-muted-foreground">—</span>
            ) : run.goal_success ? (
              <span className="text-success">✓ Pass</span>
            ) : (
              <span className="text-destructive">✗ Fail</span>
            )}
          </div>
        </div>
        <div className="stat-card">
          <span className="text-xs text-muted-foreground uppercase tracking-wider">Duration</span>
          <p className="mt-2 text-lg font-bold font-mono">
            {duration !== null ? `${duration}s` : "—"}
          </p>
        </div>
        <div className="stat-card">
          <span className="text-xs text-muted-foreground uppercase tracking-wider">Retries</span>
          <p className="mt-2 text-lg font-bold font-mono">{run.retry_count}</p>
        </div>
      </div>

      {/* Live stream + output */}
      <div className="grid md:grid-cols-2 gap-6">
        {run.streaming_url && (
          <div className="bg-card border border-border rounded-lg p-5">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
              <Eye className="w-4 h-4" /> Live View
            </h3>
            <a
              href={run.streaming_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-primary hover:text-primary/80 text-sm font-mono"
            >
              <ExternalLink className="w-3 h-3" />
              Open streaming view
            </a>
          </div>
        )}

        {run.output_data && (
          <div className="bg-card border border-border rounded-lg p-5">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
              <FileText className="w-4 h-4" /> Output
            </h3>
            <pre className="text-xs font-mono bg-muted/50 rounded-md p-3 overflow-auto max-h-48">
              {JSON.stringify(run.output_data, null, 2)}
            </pre>
          </div>
        )}

        {run.input_data && Object.keys(run.input_data).length > 0 && (
          <div className="bg-card border border-border rounded-lg p-5">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
              <FileText className="w-4 h-4" /> Input
            </h3>
            <pre className="text-xs font-mono bg-muted/50 rounded-md p-3 overflow-auto max-h-48">
              {JSON.stringify(run.input_data, null, 2)}
            </pre>
          </div>
        )}
      </div>

      {/* Events timeline */}
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2 mb-4">
          <Clock className="w-4 h-4" /> Event Timeline
        </h2>
        <div className="bg-card border border-border rounded-lg">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No events recorded</p>
          ) : (
            <div className="divide-y divide-border">
              {events.map((evt) => (
                <div key={evt.id} className="px-4 py-3 flex items-start gap-4">
                  <div className="w-2 h-2 rounded-full mt-1.5 bg-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium font-mono">{evt.event_type}</span>
                      <span className="text-xs text-muted-foreground font-mono">
                        {format(new Date(evt.created_at), "HH:mm:ss.SSS")}
                      </span>
                    </div>
                    {evt.payload && Object.keys(evt.payload).length > 0 && (
                      <pre className="text-xs font-mono text-muted-foreground mt-1 truncate">
                        {JSON.stringify(evt.payload)}
                      </pre>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Evidence artifacts */}
      {evidence.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2 mb-4">
            <FileText className="w-4 h-4" /> Evidence Artifacts
          </h2>
          <div className="bg-card border border-border rounded-lg divide-y divide-border">
            {evidence.map((art) => (
              <div key={art.id} className="px-4 py-3 flex items-center justify-between">
                <div>
                  <span className="text-sm font-medium font-mono">{art.artifact_type}</span>
                  {art.ttl_expires_at && (
                    <span className="text-xs text-muted-foreground ml-3">
                      Expires: {format(new Date(art.ttl_expires_at), "MMM d, HH:mm")}
                    </span>
                  )}
                </div>
                <a
                  href={art.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:text-primary/80"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
