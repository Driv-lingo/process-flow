import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export function useUserRole() {
  const { user } = useAuth();
  const [role, setRole] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) { setLoading(false); return; }

    const fetch = async () => {
      const { data: profile } = await supabase
        .from("profiles")
        .select("tenant_id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (profile) {
        setTenantId(profile.tenant_id);
        const { data: userRole } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", user.id)
          .eq("tenant_id", profile.tenant_id)
          .maybeSingle();
        setRole(userRole?.role ?? "viewer");
      }
      setLoading(false);
    };
    fetch();
  }, [user]);

  const isAdmin = role === "admin";
  const isMember = role === "member" || isAdmin;

  return { role, tenantId, isAdmin, isMember, loading };
}
