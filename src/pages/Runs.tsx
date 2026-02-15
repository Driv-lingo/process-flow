import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import StatusBadge from "@/components/StatusBadge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ExternalLink, Search } from "lucide-react";
import { format } from "date-fns";

export default function Runs() {
  const [runs, setRuns] = useState<any[]>([]);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  const fetchRuns = async () => {
    let query = supabase
      .from("process_runs")
      .select("*, processes(name)")
      .order("created_at", { ascending: false })
      .limit(100);
    if (filter !== "all") query = query.eq("status", filter);
    const { data } = await query;
    setRuns(data ?? []);
  };

  useEffect(() => { fetchRuns(); }, [filter]);

  // Realtime subscription for run updates
  useEffect(() => {
    const channel = supabase
      .channel("runs-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "process_runs" }, () => {
        fetchRuns();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [filter]);

  const filtered = runs.filter((r) =>
    !search || r.processes?.name?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Runs</h1>
        <p className="text-sm text-muted-foreground mt-1">Monitor process executions</p>
      </div>

      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by process name..."
            className="pl-9"
          />
        </div>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Filter status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="running">Running</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="px-4 py-3 font-medium text-muted-foreground">Process</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Status</th>
              <th className="px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Goal</th>
              <th className="px-4 py-3 font-medium text-muted-foreground hidden lg:table-cell">Profile</th>
              <th className="px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Time</th>
              <th className="px-4 py-3 font-medium text-muted-foreground w-10">Live</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">No runs found</td></tr>
            ) : (
              filtered.map((run) => (
                <tr key={run.id} className="border-b border-border last:border-0 table-row-interactive" onClick={() => {}}>
                  <td className="px-4 py-3 font-medium">
                    <Link to={`/runs/${run.id}`} className="hover:text-primary transition-colors">
                      {run.processes?.name ?? "—"}
                    </Link>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={run.status} /></td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    {run.goal_success === null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : run.goal_success ? (
                      <span className="text-success font-mono text-xs">✓ pass</span>
                    ) : (
                      <span className="text-destructive font-mono text-xs">✗ fail</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground hidden lg:table-cell">{run.browser_profile}</td>
                  <td className="px-4 py-3 text-muted-foreground font-mono text-xs hidden sm:table-cell">
                    {format(new Date(run.created_at), "MMM d HH:mm:ss")}
                  </td>
                  <td className="px-4 py-3">
                    {run.streaming_url ? (
                      <a href={run.streaming_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80">
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
