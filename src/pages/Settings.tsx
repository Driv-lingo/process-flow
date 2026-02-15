import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { User, Building2, Users } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";

export default function Settings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [profile, setProfile] = useState<any>(null);
  const [tenant, setTenant] = useState<any>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);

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

        // Get team members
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
