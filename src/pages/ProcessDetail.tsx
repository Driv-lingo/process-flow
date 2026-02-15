import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import StatusBadge from "@/components/StatusBadge";
import { Plus, Code2, Shield, Play, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { format } from "date-fns";
import { logAudit } from "@/lib/audit";

export default function ProcessDetail() {
  const { id } = useParams<{ id: string }>();
  const [process, setProcess] = useState<any>(null);
  const [versions, setVersions] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [versionOpen, setVersionOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyName, setPolicyName] = useState("");
  const [policyType, setPolicyType] = useState("approval");
  const [inputSchema, setInputSchema] = useState("{}");
  const [outputSchema, setOutputSchema] = useState("{}");
  const [instructions, setInstructions] = useState("");
  const [browserProfile, setBrowserProfile] = useState("lite");
  const [creating, setCreating] = useState(false);
  const [running, setRunning] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const [runInput, setRunInput] = useState("{}");
  const { toast } = useToast();
  const { user } = useAuth();

  const handleRunProcess = async () => {
    if (!user || !id) return;
    setRunning(true);
    try {
      let parsedInput = {};
      try { parsedInput = JSON.parse(runInput); } catch { parsedInput = {}; }
      const res = await supabase.functions.invoke("run-process", {
        body: { process_id: id, input_data: parsedInput },
      });
      if (res.error) throw new Error(res.error.message);
      const result = res.data;
      setRunOpen(false);
      setRunInput("{}");
      logAudit("run.created", "run", result.run_id, { process_id: id, status: result.status });
      toast({
        title: result.status === "pending_approval" ? "Approval Required" : "Run Started",
        description: result.status === "pending_approval"
          ? "This run requires approval before execution."
          : `Run ${result.run_id} is now executing.`,
      });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
    setRunning(false);
  };

  useEffect(() => {
    if (!id) return;
    const fetch = async () => {
      const [pRes, vRes, polRes] = await Promise.all([
        supabase.from("processes").select("*").eq("id", id).maybeSingle(),
        supabase.from("process_versions").select("*").eq("process_id", id).order("version", { ascending: false }),
        supabase.from("policies").select("*").eq("process_id", id),
      ]);
      setProcess(pRes.data);
      setVersions(vRes.data ?? []);
      setPolicies(polRes.data ?? []);
    };
    fetch();
  }, [id]);

  const handleCreateVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !id) return;
    setCreating(true);
    try {
      const nextVersion = (versions[0]?.version ?? 0) + 1;
      const { error } = await supabase.from("process_versions").insert({
        process_id: id,
        version: nextVersion,
        input_schema: JSON.parse(inputSchema),
        output_schema: JSON.parse(outputSchema),
        instructions,
        browser_profile: browserProfile,
        created_by: user.id,
      });
      if (error) throw error;
      logAudit("version.created", "process", id, { version: nextVersion });
      setVersionOpen(false);
      setInputSchema("{}");
      setOutputSchema("{}");
      setInstructions("");
      // Refresh
      const { data } = await supabase.from("process_versions").select("*").eq("process_id", id).order("version", { ascending: false });
      setVersions(data ?? []);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
    setCreating(false);
  };

  if (!process) return <div className="text-muted-foreground">Loading...</div>;

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">{process.name}</h1>
          {process.description && <p className="text-sm text-muted-foreground mt-1">{process.description}</p>}
          <div className="mt-2"><StatusBadge status={process.status} /></div>
        </div>
        <Dialog open={runOpen} onOpenChange={setRunOpen}>
          <DialogTrigger asChild>
            <Button disabled={versions.length === 0}>
              <Play className="w-4 h-4 mr-2" />
              Run Process
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Run Process</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Input Data (JSON)</Label>
                <Textarea
                  value={runInput}
                  onChange={(e) => setRunInput(e.target.value)}
                  className="font-mono text-xs"
                  rows={6}
                  placeholder='{"url": "https://example.com", ...}'
                />
              </div>
              <Button onClick={handleRunProcess} className="w-full" disabled={running}>
                {running ? "Starting..." : "Execute Run"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Versions */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Code2 className="w-4 h-4" /> Versions
          </h2>
          <Dialog open={versionOpen} onOpenChange={setVersionOpen}>
            <DialogTrigger asChild>
              <Button size="sm"><Plus className="w-3 h-3 mr-1" />New Version</Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader><DialogTitle>Create New Version</DialogTitle></DialogHeader>
              <form onSubmit={handleCreateVersion} className="space-y-4">
                <div className="space-y-2">
                  <Label>Input Schema (JSON)</Label>
                  <Textarea value={inputSchema} onChange={(e) => setInputSchema(e.target.value)} className="font-mono text-xs" rows={4} />
                </div>
                <div className="space-y-2">
                  <Label>Output Schema (JSON)</Label>
                  <Textarea value={outputSchema} onChange={(e) => setOutputSchema(e.target.value)} className="font-mono text-xs" rows={4} />
                </div>
                <div className="space-y-2">
                  <Label>Instructions</Label>
                  <Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Step-by-step instructions for the agent..." rows={3} />
                </div>
                <div className="space-y-2">
                  <Label>Browser Profile</Label>
                  <Select value={browserProfile} onValueChange={setBrowserProfile}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="lite">Lite</SelectItem>
                      <SelectItem value="stealth">Stealth</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button type="submit" className="w-full" disabled={creating}>
                  {creating ? "Creating..." : "Create Version"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="px-4 py-3 font-medium text-muted-foreground">Version</th>
                <th className="px-4 py-3 font-medium text-muted-foreground">Profile</th>
                <th className="px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Created</th>
              </tr>
            </thead>
            <tbody>
              {versions.length === 0 ? (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">No versions yet</td></tr>
              ) : (
                versions.map((v) => (
                  <tr key={v.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3 font-mono font-bold">v{v.version}</td>
                    <td className="px-4 py-3"><StatusBadge status={v.browser_profile === "stealth" ? "running" : "draft"} /></td>
                    <td className="px-4 py-3 text-muted-foreground font-mono text-xs hidden md:table-cell">
                      {format(new Date(v.created_at), "MMM d, yyyy HH:mm")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Policies */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Shield className="w-4 h-4" /> Policies
          </h2>
          <Dialog open={policyOpen} onOpenChange={setPolicyOpen}>
            <DialogTrigger asChild>
              <Button size="sm"><Plus className="w-3 h-3 mr-1" />Add Policy</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Add Policy</DialogTitle></DialogHeader>
              <form onSubmit={async (e) => {
                e.preventDefault();
                if (!id) return;
                const { error } = await supabase.from("policies").insert({
                  process_id: id,
                  name: policyName,
                  type: policyType,
                  config: {},
                });
                if (error) {
                  toast({ title: "Error", description: error.message, variant: "destructive" });
                } else {
                  logAudit("policy.created", "process", id, { policy_name: policyName, type: policyType });
                  setPolicyOpen(false);
                  setPolicyName("");
                  const { data } = await supabase.from("policies").select("*").eq("process_id", id);
                  setPolicies(data ?? []);
                }
              }} className="space-y-4">
                <div className="space-y-2">
                  <Label>Policy Name</Label>
                  <Input value={policyName} onChange={(e) => setPolicyName(e.target.value)} placeholder="e.g. Require Manager Approval" required />
                </div>
                <div className="space-y-2">
                  <Label>Type</Label>
                  <Select value={policyType} onValueChange={setPolicyType}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="approval">Approval</SelectItem>
                      <SelectItem value="retention">Retention</SelectItem>
                      <SelectItem value="escalation">Escalation</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button type="submit" className="w-full">Create Policy</Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        <div className="bg-card border border-border rounded-lg p-4">
          {policies.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No policies configured</p>
          ) : (
            <div className="space-y-2">
              {policies.map((pol) => (
                <div key={pol.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-md">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium">{pol.name}</span>
                    <StatusBadge status={pol.type} />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    onClick={async () => {
                      await supabase.from("policies").delete().eq("id", pol.id);
                      logAudit("policy.deleted", "process", id, { policy_id: pol.id });
                      const { data } = await supabase.from("policies").select("*").eq("process_id", id);
                      setPolicies(data ?? []);
                    }}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
