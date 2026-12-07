-- Dastyar platform control-plane schema.
-- This belongs in a NEW, dedicated control-plane database/project.
-- Do NOT apply to the live school-one Supabase project.
-- This schema stores platform metadata only; it must never store student records.
-- The school application data plane remains separately isolated per deployment.

begin;

create schema if not exists dastyar_control;
revoke all on schema dastyar_control from public;
revoke all on schema dastyar_control from anon, authenticated;
grant usage on schema dastyar_control to service_role;

create table if not exists dastyar_control.tenants (
  id uuid primary key default gen_random_uuid(),
  tenant_key text not null unique
    check (tenant_key ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  display_name text not null check (length(btrim(display_name)) between 2 and 120),
  deployment_mode text not null
    check (deployment_mode in ('dedicated', 'shared', 'hybrid')),
  state text not null default 'provisioning'
    check (state in ('provisioning', 'active', 'suspended', 'archived')),
  academic_year text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists dastyar_control.tenant_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  origin text not null check (origin ~ '^https://[^/]+$'),
  base_path text not null check (base_path ~ '^/(?:[A-Za-z0-9._-]+/)?$'),
  is_canonical boolean not null default false,
  created_at timestamptz not null default now(),
  unique (origin, base_path)
);
create unique index if not exists tenant_domains_one_canonical_per_tenant
  on dastyar_control.tenant_domains(tenant_id) where is_canonical;

create table if not exists dastyar_control.subscription_plans (
  plan_key text primary key check (plan_key ~ '^[a-z0-9][a-z0-9_-]{1,62}$'),
  display_name text not null,
  billing_interval text not null check (billing_interval in ('monthly', 'yearly', 'custom')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  is_active boolean not null default true,
  entitlements jsonb not null default '{}'::jsonb
    check (jsonb_typeof(entitlements) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists dastyar_control.subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  plan_key text not null references dastyar_control.subscription_plans(plan_key) on delete restrict,
  status text not null default 'trial'
    check (status in ('trial', 'active', 'past_due', 'grace', 'suspended', 'cancelled', 'expired')),
  starts_at timestamptz not null default now(),
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_until timestamptz,
  cancel_at_period_end boolean not null default false,
  provider_key text,
  provider_customer_ref text,
  provider_subscription_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_period_end is null or current_period_start is null or current_period_end > current_period_start),
  check (grace_until is null or current_period_end is null or grace_until >= current_period_end),
  unique (tenant_id, id)
);
create index if not exists subscriptions_tenant_status_idx
  on dastyar_control.subscriptions(tenant_id, status, current_period_end);
create unique index if not exists subscriptions_one_current_entitlement
  on dastyar_control.subscriptions(tenant_id)
  where status in ('trial', 'active', 'past_due', 'grace');
create unique index if not exists subscriptions_provider_reference_unique
  on dastyar_control.subscriptions(provider_key, provider_subscription_ref)
  where provider_key is not null and provider_subscription_ref is not null;

create table if not exists dastyar_control.tenant_entitlements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  feature_key text not null check (feature_key ~ '^[a-z0-9][a-z0-9._-]{1,100}$'),
  enabled boolean not null default true,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  source text not null default 'plan'
    check (source in ('plan', 'manual_grant', 'trial', 'promotion')),
  created_at timestamptz not null default now(),
  check (valid_until is null or valid_until > valid_from)
);
create index if not exists tenant_entitlements_lookup_idx
  on dastyar_control.tenant_entitlements(tenant_id, feature_key, valid_until);

create table if not exists dastyar_control.server_nodes (
  id uuid primary key default gen_random_uuid(),
  node_key text not null unique check (node_key ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  node_type text not null check (node_type in ('application', 'standby', 'worker')),
  region text not null,
  endpoint_origin text not null check (endpoint_origin ~ '^https://[^/]+$'),
  state text not null default 'provisioning'
    check (state in ('provisioning', 'healthy', 'degraded', 'draining', 'offline', 'retired')),
  capacity_weight integer not null default 100 check (capacity_weight between 1 and 10000),
  last_health_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists dastyar_control.tenant_server_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  server_node_id uuid not null references dastyar_control.server_nodes(id) on delete restrict,
  assignment_role text not null check (assignment_role in ('primary', 'standby')),
  active_from timestamptz not null default now(),
  active_until timestamptz,
  created_at timestamptz not null default now(),
  check (active_until is null or active_until > active_from)
);
create unique index if not exists tenant_one_active_primary_node
  on dastyar_control.tenant_server_assignments(tenant_id)
  where assignment_role = 'primary' and active_until is null;
create unique index if not exists tenant_one_active_standby_node
  on dastyar_control.tenant_server_assignments(tenant_id)
  where assignment_role = 'standby' and active_until is null;
create index if not exists tenant_server_assignments_node_idx
  on dastyar_control.tenant_server_assignments(server_node_id, active_until);
create unique index if not exists tenant_server_one_active_role_per_node
  on dastyar_control.tenant_server_assignments(tenant_id, server_node_id)
  where active_until is null;

create table if not exists dastyar_control.backup_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  source_node_id uuid references dastyar_control.server_nodes(id) on delete set null,
  state text not null default 'queued'
    check (state in ('queued', 'running', 'succeeded', 'failed', 'verified', 'expired')),
  storage_provider text,
  object_key text,
  encryption_key_ref text,
  checksum_sha256 text check (checksum_sha256 is null or checksum_sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  verified_at timestamptz,
  error_code text,
  retention_until timestamptz,
  created_at timestamptz not null default now(),
  check (completed_at is null or started_at is null or completed_at >= started_at),
  unique (tenant_id, id)
);
create index if not exists backup_jobs_tenant_recent_idx
  on dastyar_control.backup_jobs(tenant_id, requested_at desc);

create table if not exists dastyar_control.restore_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  backup_job_id uuid not null,
  target_node_id uuid references dastyar_control.server_nodes(id) on delete set null,
  state text not null default 'requested'
    check (state in ('requested', 'approved', 'running', 'succeeded', 'failed', 'rolled_back')),
  approved_by text,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  measured_rpo_seconds integer check (measured_rpo_seconds is null or measured_rpo_seconds >= 0),
  measured_rto_seconds integer check (measured_rto_seconds is null or measured_rto_seconds >= 0),
  notes text,
  constraint restore_backup_same_tenant_fk
    foreign key (tenant_id, backup_job_id)
    references dastyar_control.backup_jobs(tenant_id, id) on delete restrict
);
create index if not exists restore_events_tenant_recent_idx
  on dastyar_control.restore_events(tenant_id, requested_at desc);

create table if not exists dastyar_control.billing_events (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null,
  provider_event_ref text not null,
  tenant_id uuid references dastyar_control.tenants(id) on delete restrict,
  subscription_id uuid,
  event_type text not null,
  payload_sha256 text check (payload_sha256 is null or payload_sha256 ~ '^[a-f0-9]{64}$'),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_state text not null default 'pending'
    check (processing_state in ('pending', 'processed', 'ignored', 'failed')),
  unique (provider_key, provider_event_ref),
  check (subscription_id is null or tenant_id is not null),
  constraint billing_event_subscription_same_tenant_fk
    foreign key (tenant_id, subscription_id)
    references dastyar_control.subscriptions(tenant_id, id) on delete restrict
);

create table if not exists dastyar_control.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  subscription_id uuid,
  provider_key text not null,
  provider_invoice_ref text not null,
  invoice_status text not null
    check (invoice_status in ('draft', 'open', 'paid', 'void', 'uncollectible', 'refunded')),
  amount_due_minor bigint not null check (amount_due_minor >= 0),
  amount_paid_minor bigint not null default 0 check (amount_paid_minor >= 0),
  currency char(3) not null,
  period_start timestamptz,
  period_end timestamptz,
  issued_at timestamptz,
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider_key, provider_invoice_ref),
  check (subscription_id is null or tenant_id is not null),
  check (period_end is null or period_start is null or period_end > period_start),
  constraint invoice_subscription_same_tenant_fk
    foreign key (tenant_id, subscription_id)
    references dastyar_control.subscriptions(tenant_id, id) on delete restrict
);

create table if not exists dastyar_control.subscription_status_history (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references dastyar_control.tenants(id) on delete restrict,
  subscription_id uuid not null,
  from_status text,
  to_status text not null
    check (to_status in ('trial', 'active', 'past_due', 'grace', 'suspended', 'cancelled', 'expired')),
  reason_code text,
  event_source text not null
    check (event_source in ('system', 'provider_webhook', 'admin_action', 'scheduled_job')),
  actor_ref text,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  constraint subscription_history_same_tenant_fk
    foreign key (tenant_id, subscription_id)
    references dastyar_control.subscriptions(tenant_id, id) on delete restrict
);

create table if not exists dastyar_control.audit_events (
  id bigint generated always as identity primary key,
  tenant_id uuid references dastyar_control.tenants(id) on delete set null,
  actor_ref text,
  action text not null,
  resource_type text,
  resource_ref text,
  request_ref text,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists audit_events_tenant_recent_idx
  on dastyar_control.audit_events(tenant_id, created_at desc);

-- This is a private control-plane schema, not a browser/Data API surface.
do $$
declare t record;
begin
  for t in
    select tablename
    from pg_tables
    where schemaname = 'dastyar_control'
  loop
    execute format('alter table dastyar_control.%I enable row level security', t.tablename);
    execute format('revoke all on table dastyar_control.%I from public, anon, authenticated', t.tablename);
    execute format('grant all on table dastyar_control.%I to service_role', t.tablename);
  end loop;
end
$$;

grant usage, select on all sequences in schema dastyar_control to service_role;
revoke all on all sequences in schema dastyar_control from public, anon, authenticated;

commit;
