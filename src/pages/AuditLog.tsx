import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ScrollText, Filter } from "lucide-react";
import { format } from "date-fns";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export default function AuditLog() {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState("all");

  useEffect(() => {
    const fetchLogs = async () => {
      let query = supabase
        .from("audit_log")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (filterType !== "all") {
        query = query.eq("resource_type", filterType);
      }

      const { data } = await query;
      setLogs(data ?? []);
      setLoading(false);
    };
    fetchLogs();
  }, [filterType]);

  const filteredLogs = search
    ? logs.filter(
        (l) =>
          l.action.toLowerCase().includes(search.toLowerCase()) ||
          l.resource_type.toLowerCase().includes(search.toLowerCase()) ||
          (l.resource_id ?? "").toLowerCase().includes(search.toLowerCase())
      )
    : logs;

  const actionColor = (action: string) => {
    if (action.includes("create") || action.includes("insert")) return "text-success";
    if (action.includes("delete") || action.includes("revoke")) return "text-destructive";
    if (action.includes("update")) return "text-primary";
    return "text-foreground";
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold">Audit Log</h1>
        <p className="text-sm text-muted-foreground mt-1">Track all actions across your workspace</p>
      </div>

      <div className="flex items-center gap-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search actions..."
          className="max-w-xs"
        />
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="process">Processes</SelectItem>
            <SelectItem value="run">Runs</SelectItem>
            <SelectItem value="approval">Approvals</SelectItem>
            <SelectItem value="api_key">API Keys</SelectItem>
            <SelectItem value="webhook">Webhooks</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <p className="text-muted-foreground">Loading...</p>
      ) : filteredLogs.length === 0 ? (
        <div className="bg-card border border-border rounded-lg p-8 text-center">
          <ScrollText className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No audit events recorded yet</p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-lg divide-y divide-border">
          {filteredLogs.map((log) => (
            <div key={log.id} className="px-4 py-3 flex items-start gap-4">
              <div className="w-2 h-2 rounded-full mt-1.5 bg-muted-foreground shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-sm font-medium font-mono ${actionColor(log.action)}`}>
                    {log.action}
                  </span>
                  <span className="text-xs bg-muted/50 px-1.5 py-0.5 rounded font-mono">
                    {log.resource_type}
                  </span>
                  {log.resource_id && (
                    <span className="text-xs text-muted-foreground font-mono truncate max-w-[200px]">
                      {log.resource_id}
                    </span>
                  )}
                </div>
                {log.metadata && Object.keys(log.metadata).length > 0 && (
                  <p className="text-xs text-muted-foreground mt-0.5 font-mono truncate">
                    {JSON.stringify(log.metadata)}
                  </p>
                )}
              </div>
              <span className="text-xs text-muted-foreground font-mono whitespace-nowrap">
                {format(new Date(log.created_at), "MMM d HH:mm:ss")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
