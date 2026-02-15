-- Create API keys table
CREATE TABLE public.api_keys (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id),
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  last_used_at TIMESTAMP WITH TIME ZONE,
  revoked_at TIMESTAMP WITH TIME ZONE,
  expires_at TIMESTAMP WITH TIME ZONE
);

-- Enable RLS
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Users can view their tenant API keys"
  ON public.api_keys FOR SELECT
  USING (tenant_id = (SELECT get_user_tenant_id(auth.uid())));

CREATE POLICY "Admins can create API keys"
  ON public.api_keys FOR INSERT
  WITH CHECK (
    tenant_id = (SELECT get_user_tenant_id(auth.uid()))
    AND has_role(auth.uid(), 'admin'::app_role)
  );

CREATE POLICY "Admins can update API keys"
  ON public.api_keys FOR UPDATE
  USING (
    tenant_id = (SELECT get_user_tenant_id(auth.uid()))
    AND has_role(auth.uid(), 'admin'::app_role)
  );

-- Enable realtime for run_events
ALTER PUBLICATION supabase_realtime ADD TABLE public.run_events;
