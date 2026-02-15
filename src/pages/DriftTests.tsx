import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import StatusBadge from "@/components/StatusBadge";
import { Play, Clock, Plus } from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";

export default function DriftTests() {
  const [tests, setTests] = useState<any[]>([]);
  const [processes, setProcesses] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [testName, setTestName] = useState("");
  const [processId, setProcessId] = useState("");
  const [inputData, setInputData] = useState("{}");
  const [expectedJson, setExpectedJson] = useState("{}");
  const [schedule, setSchedule] = useState("");
  const { toast } = useToast();
  const { user } = useAuth();

  const fetchTests = async () => {
    const { data } = await supabase
      .from("drift_tests")
      .select("*, processes(name)")
      .order("created_at", { ascending: false });
    setTests(data ?? []);
  };

  useEffect(() => {
    fetchTests();
    supabase.from("processes").select("id, name").order("name").then(({ data }) => setProcesses(data ?? []));
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const { data: profile } = await supabase.from("profiles").select("tenant_id").eq("user_id", user.id).maybeSingle();
    if (!profile) return;
    const { error } = await supabase.from("drift_tests").insert({
      name: testName,
      process_id: processId,
      tenant_id: profile.tenant_id,
      input_data: JSON.parse(inputData),
      expected_json: JSON.parse(expectedJson),
      schedule: schedule || null,
    });
    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      setOpen(false);
      setTestName("");
      setProcessId("");
      setInputData("{}");
      setExpectedJson("{}");
      setSchedule("");
      fetchTests();
    }
  };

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
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Drift Tests</h1>
          <p className="text-sm text-muted-foreground mt-1">Validate process outputs haven't changed unexpectedly</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="w-4 h-4 mr-2" />New Test</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Create Drift Test</DialogTitle></DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-2">
                <Label>Test Name</Label>
                <Input value={testName} onChange={(e) => setTestName(e.target.value)} placeholder="e.g. Invoice price check" required />
              </div>
              <div className="space-y-2">
                <Label>Process</Label>
                <Select value={processId} onValueChange={setProcessId}>
                  <SelectTrigger><SelectValue placeholder="Select a process" /></SelectTrigger>
                  <SelectContent>
                    {processes.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Input Data (JSON)</Label>
                <Textarea value={inputData} onChange={(e) => setInputData(e.target.value)} className="font-mono text-xs" rows={3} />
              </div>
              <div className="space-y-2">
                <Label>Expected Output (JSON)</Label>
                <Textarea value={expectedJson} onChange={(e) => setExpectedJson(e.target.value)} className="font-mono text-xs" rows={3} />
              </div>
              <div className="space-y-2">
                <Label>Schedule (optional cron)</Label>
                <Input value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="e.g. 0 9 * * 1 (Monday 9am)" />
              </div>
              <Button type="submit" className="w-full" disabled={!processId}>Create Test</Button>
            </form>
          </DialogContent>
        </Dialog>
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
