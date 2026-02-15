import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/StatusBadge";
import { Play, Clock } from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";

export default function DriftTests() {
  const [tests, setTests] = useState<any[]>([]);
  const { toast } = useToast();

  const fetchTests = async () => {
    const { data } = await supabase
      .from("drift_tests")
      .select("*, processes(name)")
      .order("created_at", { ascending: false });
    setTests(data ?? []);
  };

  useEffect(() => { fetchTests(); }, []);

  const handleRunNow = async (testId: string) => {
    try {
      const res = await supabase.functions.invoke("run-drift-tests", {
        body: { test_id: testId },
      });
      if (res.error) throw new Error(res.error.message);
      toast({ title: "Drift test started", description: `Run ${res.data.run_id} created.` });
      fetchTests();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Drift Tests</h1>
        <p className="text-sm text-muted-foreground mt-1">Validate process outputs haven't changed unexpectedly</p>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="px-4 py-3 font-medium text-muted-foreground">Test Name</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Process</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Last Status</th>
              <th className="px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Schedule</th>
              <th className="px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Last Run</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Actions</th>
            </tr>
          </thead>
          <tbody>
            {tests.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">No drift tests configured</td></tr>
            ) : (
              tests.map((t) => (
                <tr key={t.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3 font-medium">{t.name}</td>
                  <td className="px-4 py-3 text-muted-foreground">{t.processes?.name ?? "—"}</td>
                  <td className="px-4 py-3">
                    {t.last_status ? <StatusBadge status={t.last_status} /> : <span className="text-muted-foreground text-xs">Never run</span>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground hidden md:table-cell">
                    {t.schedule ? (
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{t.schedule}</span>
                    ) : "Manual"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground font-mono text-xs hidden sm:table-cell">
                    {t.last_run_at ? format(new Date(t.last_run_at), "MMM d HH:mm") : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Button size="sm" variant="outline" onClick={() => handleRunNow(t.id)}>
                      <Play className="w-3 h-3 mr-1" />Run
                    </Button>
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
