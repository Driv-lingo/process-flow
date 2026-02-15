import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { User, Building2, Users, Key, Copy, Trash2, Plus } from "lucide-react";
import { logAudit } from "@/lib/audit";
import StatusBadge from "@/components/StatusBadge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { format } from "date-fns";

export default function Settings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [profile, setProfile] = useState<any>(null);
  const [tenant, setTenant] = useState<any>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);

  // API Keys state
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    const fetchData = async () => {
      const { data: prof } = await supabase
        .from("profiles")
        .select("*, tenants(*)")
        .eq("user_id", user.id)
        .maybeSingle();

      if (prof) {
        setProfile(prof);
        setDisplayName(prof.display_name ?? "");
        setTenant(prof.tenants);

        const { data: roles } = await supabase
          .from("user_roles")
          .select("*")
          .eq("tenant_id", prof.tenant_id);

        if (roles) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("*")
            .eq("tenant_id", prof.tenant_id);
          setMembers(
            (roles ?? []).map((r) => ({
              ...r,
              profile: profiles?.find((p) => p.user_id === r.user_id),
            }))
          );
        }

        // Fetch API keys
        const { data: keys } = await supabase
          .from("api_keys")
          .select("*")
          .eq("tenant_id", prof.tenant_id)
          .is("revoked_at", null)
          .order("created_at", { ascending: false });
        setApiKeys(keys ?? []);
      }
    };
    fetchData();
  }, [user]);

  const handleSaveProfile = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({ display_name: displayName })
      .eq("user_id", user.id);
    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Saved", description: "Profile updated successfully." });
    }
    setSaving(false);
  };

  const generateApiKey = async () => {
    if (!user || !profile || !newKeyName.trim()) return;
    setCreatingKey(true);

    // Generate a random key
    const rawKey = `pcc_${crypto.randomUUID().replace(/-/g, "")}`;
    const prefix = rawKey.slice(0, 12);

    // Hash with SubtleCrypto
    const encoder = new TextEncoder();
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(rawKey));
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const keyHash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

    const { error } = await supabase.from("api_keys").insert({
      tenant_id: profile.tenant_id,
      name: newKeyName.trim(),
      key_hash: keyHash,
      key_prefix: prefix,
      created_by: user.id,
    });

    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      logAudit("api_key.created", "api_key", undefined, { name: newKeyName.trim() });
      setGeneratedKey(rawKey);
      // Refresh keys list
      const { data: keys } = await supabase
        .from("api_keys")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .is("revoked_at", null)
        .order("created_at", { ascending: false });
      setApiKeys(keys ?? []);
    }
    setCreatingKey(false);
  };

  const revokeKey = async (keyId: string) => {
    const { error } = await supabase
      .from("api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", keyId);

    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      logAudit("api_key.revoked", "api_key", keyId);
      setApiKeys((prev) => prev.filter((k) => k.id !== keyId));
      toast({ title: "Revoked", description: "API key has been revoked." });
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Copied", description: "API key copied to clipboard." });
  };

  return (
    <div className="space-y-8 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">Manage your profile and workspace</p>
      </div>

      {/* Profile */}
      <div className="bg-card border border-border rounded-lg p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <User className="w-4 h-4" /> Profile
        </h2>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>Email</Label>
            <Input value={user?.email ?? ""} disabled className="bg-muted/50" />
          </div>
          <div className="space-y-2">
            <Label>Display Name</Label>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
            />
          </div>
          <Button onClick={handleSaveProfile} disabled={saving} size="sm">
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>

      {/* Workspace */}
      {tenant && (
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Building2 className="w-4 h-4" /> Workspace
          </h2>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Workspace Name</Label>
              <Input value={tenant.name} disabled className="bg-muted/50" />
            </div>
            <div className="space-y-2">
              <Label>Slug</Label>
              <Input value={tenant.slug} disabled className="bg-muted/50 font-mono text-xs" />
            </div>
          </div>
        </div>
      )}

      {/* API Keys */}
      <div className="bg-card border border-border rounded-lg p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Key className="w-4 h-4" /> API Keys
          </h2>
          <Dialog open={keyDialogOpen} onOpenChange={(open) => {
            setKeyDialogOpen(open);
            if (!open) {
              setGeneratedKey(null);
              setNewKeyName("");
            }
          }}>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline">
                <Plus className="w-3 h-3 mr-1" /> New Key
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create API Key</DialogTitle>
              </DialogHeader>
              {generatedKey ? (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Copy this key now — it won't be shown again.
                  </p>
                  <div className="flex items-center gap-2">
                    <Input value={generatedKey} readOnly className="font-mono text-xs" />
                    <Button size="icon" variant="outline" onClick={() => copyToClipboard(generatedKey)}>
                      <Copy className="w-4 h-4" />
                    </Button>
                  </div>
                  <Button onClick={() => { setKeyDialogOpen(false); setGeneratedKey(null); setNewKeyName(""); }} className="w-full">
                    Done
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>Key Name</Label>
                    <Input
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      placeholder="e.g. Production, CI/CD"
                    />
                  </div>
                  <Button onClick={generateApiKey} disabled={creatingKey || !newKeyName.trim()} className="w-full">
                    {creatingKey ? "Generating..." : "Generate Key"}
                  </Button>
                </div>
              )}
            </DialogContent>
          </Dialog>
        </div>

        {apiKeys.length === 0 ? (
          <p className="text-sm text-muted-foreground">No API keys created yet</p>
        ) : (
          <div className="space-y-2">
            {apiKeys.map((k) => (
              <div key={k.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-md">
                <div className="min-w-0">
                  <span className="text-sm font-medium">{k.name}</span>
                  <span className="text-xs text-muted-foreground ml-2 font-mono">{k.key_prefix}…</span>
                  <p className="text-xs text-muted-foreground">
                    Created {format(new Date(k.created_at), "MMM d, yyyy")}
                    {k.last_used_at && ` · Last used ${format(new Date(k.last_used_at), "MMM d")}`}
                  </p>
                </div>
                <Button size="icon" variant="ghost" onClick={() => revokeKey(k.id)} className="text-destructive hover:text-destructive">
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Team Members */}
      <div className="bg-card border border-border rounded-lg p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Users className="w-4 h-4" /> Team Members
        </h2>
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">No team members found</p>
        ) : (
          <div className="space-y-2">
            {members.map((m) => (
              <div key={m.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-md">
                <div>
                  <span className="text-sm font-medium">
                    {m.profile?.display_name ?? m.user_id}
                  </span>
                  {m.user_id === user?.id && (
                    <span className="text-xs text-muted-foreground ml-2">(you)</span>
                  )}
                </div>
                <StatusBadge status={m.role} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
