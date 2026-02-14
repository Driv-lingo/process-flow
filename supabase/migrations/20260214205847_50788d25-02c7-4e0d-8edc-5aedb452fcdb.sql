
-- Roles enum
CREATE TYPE public.app_role AS ENUM ('admin', 'member', 'viewer');

-- Tenants
CREATE TABLE public.tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

-- Profiles (user + tenant membership)
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, tenant_id)
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- User roles (separate table per security requirements)
CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  role app_role NOT NULL DEFAULT 'member',
  UNIQUE(user_id, tenant_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- Security definer function for role checks
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role app_role)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

-- Get user's tenant_id
CREATE OR REPLACE FUNCTION public.get_user_tenant_id(_user_id UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT tenant_id FROM public.profiles WHERE user_id = _user_id LIMIT 1
$$;

-- Processes
CREATE TABLE public.processes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.processes ENABLE ROW LEVEL SECURITY;

-- Process versions
CREATE TABLE public.process_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  process_id UUID NOT NULL REFERENCES public.processes(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  input_schema JSONB NOT NULL DEFAULT '{}',
  output_schema JSONB NOT NULL DEFAULT '{}',
  instructions TEXT,
  browser_profile TEXT NOT NULL DEFAULT 'lite',
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(process_id, version)
);
ALTER TABLE public.process_versions ENABLE ROW LEVEL SECURITY;

-- Policies (approval rules)
CREATE TABLE public.policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  process_id UUID NOT NULL REFERENCES public.processes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'approval' CHECK (type IN ('approval', 'retention', 'escalation')),
  config JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.policies ENABLE ROW LEVEL SECURITY;

-- Process runs
CREATE TABLE public.process_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  process_id UUID NOT NULL REFERENCES public.processes(id) ON DELETE CASCADE,
  version_id UUID NOT NULL REFERENCES public.process_versions(id),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
  goal_success BOOLEAN,
  input_data JSONB DEFAULT '{}',
  output_data JSONB,
  tinyfish_run_id TEXT,
  streaming_url TEXT,
  browser_profile TEXT NOT NULL DEFAULT 'lite',
  retry_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.process_runs ENABLE ROW LEVEL SECURITY;

-- Run events
CREATE TABLE public.run_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.process_runs(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.run_events ENABLE ROW LEVEL SECURITY;

-- Evidence artifacts
CREATE TABLE public.evidence_artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.process_runs(id) ON DELETE CASCADE,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN ('screenshot', 'recording', 'streaming_url', 'log', 'file')),
  url TEXT NOT NULL,
  metadata JSONB DEFAULT '{}',
  ttl_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.evidence_artifacts ENABLE ROW LEVEL SECURITY;

-- Approvals
CREATE TABLE public.approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.process_runs(id) ON DELETE CASCADE,
  process_id UUID NOT NULL REFERENCES public.processes(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID NOT NULL REFERENCES auth.users(id),
  decided_by UUID REFERENCES auth.users(id),
  reason TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;

-- Drift tests
CREATE TABLE public.drift_tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  process_id UUID NOT NULL REFERENCES public.processes(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  input_data JSONB NOT NULL DEFAULT '{}',
  expected_json JSONB NOT NULL DEFAULT '{}',
  schedule TEXT,
  last_run_id UUID REFERENCES public.process_runs(id),
  last_status TEXT CHECK (last_status IN ('pass', 'fail', 'running', NULL)),
  last_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.drift_tests ENABLE ROW LEVEL SECURITY;

-- Updated_at trigger function
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Apply updated_at triggers
CREATE TRIGGER update_tenants_updated_at BEFORE UPDATE ON public.tenants FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_processes_updated_at BEFORE UPDATE ON public.processes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_policies_updated_at BEFORE UPDATE ON public.policies FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_process_runs_updated_at BEFORE UPDATE ON public.process_runs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_drift_tests_updated_at BEFORE UPDATE ON public.drift_tests FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- RLS Policies: Tenant-scoped access

-- Tenants: users can see their own tenant
CREATE POLICY "Users can view own tenant" ON public.tenants FOR SELECT
  USING (id = public.get_user_tenant_id(auth.uid()));

-- Profiles: users can see profiles in their tenant
CREATE POLICY "Users can view tenant profiles" ON public.profiles FOR SELECT
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE
  USING (user_id = auth.uid());
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT
  WITH CHECK (user_id = auth.uid());

-- User roles: viewable by tenant members
CREATE POLICY "Users can view tenant roles" ON public.user_roles FOR SELECT
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));

-- Processes: tenant-scoped
CREATE POLICY "Tenant members can view processes" ON public.processes FOR SELECT
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));
CREATE POLICY "Tenant members can create processes" ON public.processes FOR INSERT
  WITH CHECK (tenant_id = public.get_user_tenant_id(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "Tenant members can update processes" ON public.processes FOR UPDATE
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));

-- Process versions: inherit from process
CREATE POLICY "Tenant members can view versions" ON public.process_versions FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.processes p WHERE p.id = process_id AND p.tenant_id = public.get_user_tenant_id(auth.uid())));
CREATE POLICY "Tenant members can create versions" ON public.process_versions FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.processes p WHERE p.id = process_id AND p.tenant_id = public.get_user_tenant_id(auth.uid())) AND created_by = auth.uid());

-- Policies: inherit from process
CREATE POLICY "Tenant members can view policies" ON public.policies FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.processes p WHERE p.id = process_id AND p.tenant_id = public.get_user_tenant_id(auth.uid())));
CREATE POLICY "Tenant members can manage policies" ON public.policies FOR ALL
  USING (EXISTS (SELECT 1 FROM public.processes p WHERE p.id = process_id AND p.tenant_id = public.get_user_tenant_id(auth.uid())));

-- Process runs: tenant-scoped
CREATE POLICY "Tenant members can view runs" ON public.process_runs FOR SELECT
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));
CREATE POLICY "Tenant members can create runs" ON public.process_runs FOR INSERT
  WITH CHECK (tenant_id = public.get_user_tenant_id(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "Tenant members can update runs" ON public.process_runs FOR UPDATE
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));

-- Run events: inherit from run
CREATE POLICY "Tenant members can view run events" ON public.run_events FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.process_runs r WHERE r.id = run_id AND r.tenant_id = public.get_user_tenant_id(auth.uid())));
CREATE POLICY "Tenant members can create run events" ON public.run_events FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.process_runs r WHERE r.id = run_id AND r.tenant_id = public.get_user_tenant_id(auth.uid())));

-- Evidence artifacts: inherit from run
CREATE POLICY "Tenant members can view evidence" ON public.evidence_artifacts FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.process_runs r WHERE r.id = run_id AND r.tenant_id = public.get_user_tenant_id(auth.uid())));
CREATE POLICY "Tenant members can create evidence" ON public.evidence_artifacts FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.process_runs r WHERE r.id = run_id AND r.tenant_id = public.get_user_tenant_id(auth.uid())));

-- Approvals: tenant-scoped
CREATE POLICY "Tenant members can view approvals" ON public.approvals FOR SELECT
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));
CREATE POLICY "Tenant members can create approvals" ON public.approvals FOR INSERT
  WITH CHECK (tenant_id = public.get_user_tenant_id(auth.uid()) AND requested_by = auth.uid());
CREATE POLICY "Tenant members can update approvals" ON public.approvals FOR UPDATE
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));

-- Drift tests: tenant-scoped
CREATE POLICY "Tenant members can view drift tests" ON public.drift_tests FOR SELECT
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));
CREATE POLICY "Tenant members can create drift tests" ON public.drift_tests FOR INSERT
  WITH CHECK (tenant_id = public.get_user_tenant_id(auth.uid()));
CREATE POLICY "Tenant members can update drift tests" ON public.drift_tests FOR UPDATE
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));

-- Auto-create profile + tenant on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  new_tenant_id UUID;
BEGIN
  -- Create a default tenant for the user
  INSERT INTO public.tenants (name, slug)
  VALUES (COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email), REPLACE(NEW.id::TEXT, '-', ''))
  RETURNING id INTO new_tenant_id;

  -- Create profile
  INSERT INTO public.profiles (user_id, tenant_id, display_name)
  VALUES (NEW.id, new_tenant_id, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email));

  -- Assign admin role
  INSERT INTO public.user_roles (user_id, tenant_id, role)
  VALUES (NEW.id, new_tenant_id, 'admin');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
