-- Webhook subscriptions
CREATE TABLE public.webhook_subscriptions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id),
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  events TEXT[] NOT NULL DEFAULT '{}',
  secret TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.webhook_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their tenant webhooks"
  ON public.webhook_subscriptions FOR SELECT
  USING (tenant_id = (SELECT get_user_tenant_id(auth.uid())));

CREATE POLICY "Admins can manage webhooks"
  ON public.webhook_subscriptions FOR INSERT
  WITH CHECK (
    tenant_id = (SELECT get_user_tenant_id(auth.uid()))
    AND has_role(auth.uid(), 'admin'::app_role)
  );

CREATE POLICY "Admins can update webhooks"
  ON public.webhook_subscriptions FOR UPDATE
  USING (
    tenant_id = (SELECT get_user_tenant_id(auth.uid()))
    AND has_role(auth.uid(), 'admin'::app_role)
  );

CREATE POLICY "Admins can delete webhooks"
  ON public.webhook_subscriptions FOR DELETE
  USING (
    tenant_id = (SELECT get_user_tenant_id(auth.uid()))
    AND has_role(auth.uid(), 'admin'::app_role)
  );

-- Audit log
CREATE TABLE public.audit_log (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id),
  user_id UUID NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their tenant audit log"
  ON public.audit_log FOR SELECT
  USING (tenant_id = (SELECT get_user_tenant_id(auth.uid())));

CREATE POLICY "System can insert audit log"
  ON public.audit_log FOR INSERT
  WITH CHECK (tenant_id = (SELECT get_user_tenant_id(auth.uid())));

-- Index for fast lookups
CREATE INDEX idx_audit_log_tenant_created ON public.audit_log (tenant_id, created_at DESC);
CREATE INDEX idx_audit_log_resource ON public.audit_log (resource_type, resource_id);
