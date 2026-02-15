import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus, Trash2, Webhook, Globe } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import { format } from "date-fns";

const EVENT_TYPES = [
  "run.completed",
  "run.failed",
  "run.started",
  "approval.requested",
  "approval.decided",
  "drift.detected",
];

export default function Webhooks() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const fetchWebhooks = async () => {
    const { data } = await supabase
      .from("webhook_subscriptions")
      .select("*")
      .order("created_at", { ascending: false });
    setWebhooks(data ?? []);
    setLoading(false);
  };

  useEffect(() => { fetchWebhooks(); }, []);

  const handleCreate = async () => {
    if (!user || !name.trim() || !url.trim() || selectedEvents.length === 0) return;
    setCreating(true);

    // Get tenant_id
    const { data: prof } = await supabase
      .from("profiles")
      .select("tenant_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!prof) {
      toast({ title: "Error", description: "Profile not found", variant: "destructive" });
      setCreating(false);
      return;
    }

    const secret = `whsec_${crypto.randomUUID().replace(/-/g, "")}`;

    const { error } = await supabase.from("webhook_subscriptions").insert({
      tenant_id: prof.tenant_id,
      name: name.trim(),
      url: url.trim(),
      events: selectedEvents,
      secret,
      created_by: user.id,
    });

    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Created", description: `Webhook "${name}" created. Secret: ${secret}` });
      setDialogOpen(false);
      setName("");
      setUrl("");
      setSelectedEvents([]);
      fetchWebhooks();
    }
    setCreating(false);
  };

  const toggleActive = async (id: string, active: boolean) => {
    await supabase
      .from("webhook_subscriptions")
      .update({ active: !active })
      .eq("id", id);
    setWebhooks((prev) =>
      prev.map((w) => (w.id === id ? { ...w, active: !active } : w))
    );
  };

  const deleteWebhook = async (id: string) => {
    const { error } = await supabase.from("webhook_subscriptions").delete().eq("id", id);
    if (!error) {
      setWebhooks((prev) => prev.filter((w) => w.id !== id));
      toast({ title: "Deleted", description: "Webhook removed." });
    }
  };

  const toggleEvent = (event: string) => {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]
    );
  };

  return (
    <div className="space-y-8 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Webhooks</h1>
          <p className="text-sm text-muted-foreground mt-1">Receive notifications when events occur</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm"><Plus className="w-3 h-3 mr-1" /> Add Webhook</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New Webhook Subscription</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Slack Notifications" />
              </div>
              <div className="space-y-2">
                <Label>Endpoint URL</Label>
                <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/webhook" />
              </div>
              <div className="space-y-2">
                <Label>Events</Label>
                <div className="grid grid-cols-2 gap-2">
                  {EVENT_TYPES.map((evt) => (
                    <label key={evt} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={selectedEvents.includes(evt)}
                        onCheckedChange={() => toggleEvent(evt)}
                      />
                      <span className="font-mono text-xs">{evt}</span>
                    </label>
                  ))}
                </div>
              </div>
              <Button onClick={handleCreate} disabled={creating || !name.trim() || !url.trim() || selectedEvents.length === 0} className="w-full">
                {creating ? "Creating..." : "Create Webhook"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {loading ? (
        <p className="text-muted-foreground">Loading...</p>
      ) : webhooks.length === 0 ? (
        <div className="bg-card border border-border rounded-lg p-8 text-center">
          <Globe className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No webhooks configured yet</p>
        </div>
      ) : (
        <div className="space-y-3">
          {webhooks.map((wh) => (
            <div key={wh.id} className="bg-card border border-border rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Webhook className="w-4 h-4 text-muted-foreground" />
                  <div>
                    <span className="text-sm font-semibold">{wh.name}</span>
                    <p className="text-xs text-muted-foreground font-mono truncate max-w-xs">{wh.url}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Switch checked={wh.active} onCheckedChange={() => toggleActive(wh.id, wh.active)} />
                  <Button size="icon" variant="ghost" onClick={() => deleteWebhook(wh.id)} className="text-destructive hover:text-destructive">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {(wh.events ?? []).map((evt: string) => (
                  <span key={evt} className="text-xs font-mono bg-muted/50 px-2 py-0.5 rounded">{evt}</span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Created {format(new Date(wh.created_at), "MMM d, yyyy")}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
