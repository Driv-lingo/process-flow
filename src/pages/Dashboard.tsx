import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Play, CheckCircle2, XCircle, Clock } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import { format, subDays, startOfDay } from "date-fns";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
} from "recharts";

interface Stats {
  runsToday: number;
  failures: number;
  pendingApprovals: number;
  activeProcesses: number;
}

interface DayData {
  date: string;
  total: number;
  success: number;
  failed: number;
}

export default function Dashboard() {
  const [stats, setStats] = useState<Stats>({ runsToday: 0, failures: 0, pendingApprovals: 0, activeProcesses: 0 });
  const [recentRuns, setRecentRuns] = useState<any[]>([]);
  const [chartData, setChartData] = useState<DayData[]>([]);

  const fetchData = useCallback(async () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const sevenDaysAgo = subDays(startOfDay(new Date()), 6);

    const [runsRes, failsRes, approvalsRes, processesRes, recentRes, chartRes] = await Promise.all([
      supabase.from("process_runs").select("id", { count: "exact", head: true }).gte("created_at", today.toISOString()),
      supabase.from("process_runs").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", today.toISOString()),
      supabase.from("approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("processes").select("id", { count: "exact", head: true }).eq("status", "active"),
      supabase.from("process_runs").select("*, processes(name)").order("created_at", { ascending: false }).limit(10),
      supabase.from("process_runs").select("created_at, status, goal_success").gte("created_at", sevenDaysAgo.toISOString()),
    ]);

    setStats({
      runsToday: runsRes.count ?? 0,
      failures: failsRes.count ?? 0,
      pendingApprovals: approvalsRes.count ?? 0,
      activeProcesses: processesRes.count ?? 0,
    });
    setRecentRuns(recentRes.data ?? []);

    // Aggregate chart data by day
    const runs = chartRes.data ?? [];
    const dayMap: Record<string, DayData> = {};
    for (let i = 0; i < 7; i++) {
      const d = format(subDays(new Date(), 6 - i), "MMM d");
      dayMap[d] = { date: d, total: 0, success: 0, failed: 0 };
    }
    runs.forEach((r) => {
      const d = format(new Date(r.created_at), "MMM d");
      if (dayMap[d]) {
        dayMap[d].total++;
        if (r.goal_success === true) dayMap[d].success++;
        if (r.status === "failed" || r.goal_success === false) dayMap[d].failed++;
      }
    });
    setChartData(Object.values(dayMap));
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    const channel = supabase
      .channel("dashboard-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "process_runs" }, () => {
        fetchData();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [fetchData]);

  const statCards = [
    { label: "Runs Today", value: stats.runsToday, icon: Play, color: "text-primary" },
    { label: "Failures", value: stats.failures, icon: XCircle, color: "text-destructive" },
    { label: "Pending Approvals", value: stats.pendingApprovals, icon: Clock, color: "text-warning" },
    { label: "Active Processes", value: stats.activeProcesses, icon: CheckCircle2, color: "text-success" },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-1">Overview of your process automation</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="stat-card">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-muted-foreground font-medium uppercase tracking-wider">{label}</span>
              <Icon className={`w-4 h-4 ${color}`} />
            </div>
            <p className="text-3xl font-bold font-mono">{value}</p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-card border border-border rounded-lg p-5">
          <h3 className="text-sm font-semibold mb-4">Runs (last 7 days)</h3>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={chartData}>
              <defs>
                <linearGradient id="runGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Area type="monotone" dataKey="total" stroke="hsl(var(--primary))" fill="url(#runGradient)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-card border border-border rounded-lg p-5">
          <h3 className="text-sm font-semibold mb-4">Success vs Failures</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="success" fill="hsl(var(--success, 142 71% 45%))" radius={[4, 4, 0, 0]} />
              <Bar dataKey="failed" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-semibold mb-4">Recent Runs</h2>
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="px-4 py-3 font-medium text-muted-foreground">Process</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Status</th>
                <th className="px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Goal</th>
                <th className="px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Time</th>
              </tr>
            </thead>
            <tbody>
              {recentRuns.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">No runs yet</td></tr>
              ) : (
                recentRuns.map((run) => (
                  <tr key={run.id} className="border-b border-border last:border-0 table-row-interactive">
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
                        <span className="text-success font-mono text-xs">✓ success</span>
                      ) : (
                        <span className="text-destructive font-mono text-xs">✗ failure</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground font-mono text-xs hidden sm:table-cell">
                      {format(new Date(run.created_at), "HH:mm:ss")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
