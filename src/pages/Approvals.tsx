import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/StatusBadge";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Check, X } from "lucide-react";
import { format } from "date-fns";
import { logAudit } from "@/lib/audit";

export default function Approvals() {
  const [approvals, setApprovals] = useState<any[]>([]);
  const { toast } = useToast();
  const { user } = useAuth();

  const fetchApprovals = async () => {
    const { data } = await supabase
      .from("approvals")
      .select("*, processes(name)")
      .order("created_at", { ascending: false });
    setApprovals(data ?? []);
  };

  useEffect(() => { fetchApprovals(); }, []);

  const handleDecision = async (approvalId: string, decision: "approved" | "rejected") => {
    if (!user) return;
    try {
      const res = await supabase.functions.invoke("handle-approval", {
        body: { approval_id: approvalId, decision },
      });
      if (res.error) throw new Error(res.error.message);
      logAudit(`approval.${decision}`, "approval", approvalId);
      toast({ title: `Approval ${decision}`, description: `The run has been ${decision}.` });
      fetchApprovals();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Approvals</h1>
        <p className="text-sm text-muted-foreground mt-1">Review and approve process executions</p>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="px-4 py-3 font-medium text-muted-foreground">Process</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Status</th>
              <th className="px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Requested</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Actions</th>
            </tr>
          </thead>
          <tbody>
            {approvals.length === 0 ? (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">No approvals</td></tr>
            ) : (
              approvals.map((a) => (
                <tr key={a.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3 font-medium">{a.processes?.name ?? "—"}</td>
                  <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                  <td className="px-4 py-3 text-muted-foreground font-mono text-xs hidden sm:table-cell">
                    {format(new Date(a.created_at), "MMM d, HH:mm")}
                  </td>
                  <td className="px-4 py-3">
                    {a.status === "pending" ? (
                      <div className="flex gap-2">
                        <Button size="sm" variant="default" onClick={() => handleDecision(a.id, "approved")}>
                          <Check className="w-3 h-3 mr-1" />Approve
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleDecision(a.id, "rejected")}>
                          <X className="w-3 h-3 mr-1" />Reject
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {a.decided_at ? format(new Date(a.decided_at), "MMM d, HH:mm") : "—"}
                      </span>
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
