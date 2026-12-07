import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.resolve(here, '../database/control-plane-schema.sql'), 'utf8');
const lower = sql.toLowerCase();

test('control plane creates only platform metadata tables', () => {
  for (const table of [
    'tenants', 'tenant_domains', 'subscription_plans', 'subscriptions',
    'tenant_entitlements', 'server_nodes', 'tenant_server_assignments',
    'backup_jobs', 'restore_events', 'billing_events', 'billing_invoices', 'subscription_status_history', 'audit_events'
  ]) {
    assert.ok(lower.includes('create table if not exists dastyar_control.' + table), 'missing table ' + table);
  }
  assert.equal(/create table if not exists (public|dastyar_private)\.sa_(students|users|attendance|scores)/i.test(sql), false);
  assert.equal(/\b(student_id|parent_id|teacher_id)\b/i.test(sql), false);
});

test('control plane is private and not granted to browser roles', () => {
  assert.ok(lower.includes('revoke all on schema dastyar_control from anon, authenticated'));
  assert.ok(lower.includes('revoke all on table dastyar_control.%i from public, anon, authenticated'));
  assert.ok(lower.includes('grant all on table dastyar_control.%i to service_role'));
  assert.ok(lower.includes('enable row level security'));
});

test('control-plane schema includes subscription states and standby placement', () => {
  for (const state of ['trial', 'active', 'past_due', 'grace', 'suspended', 'cancelled', 'expired']) {
    assert.ok(sql.includes("'" + state + "'"), 'missing subscription state ' + state);
  }
  assert.ok(lower.includes("assignment_role text not null check (assignment_role in ('primary', 'standby'))"));
  assert.ok(lower.includes('tenant_one_active_primary_node'));
  assert.ok(lower.includes('tenant_one_active_standby_node'));
  assert.ok(lower.includes('subscriptions_one_current_entitlement'));
  assert.ok(lower.includes('tenant_server_one_active_role_per_node'));
  assert.ok(lower.includes('restore_backup_same_tenant_fk'));
  assert.ok(lower.includes('billing_event_subscription_same_tenant_fk'));
  assert.ok(lower.includes('invoice_subscription_same_tenant_fk'));
  assert.ok(lower.includes('subscription_history_same_tenant_fk'));
});

test('control-plane SQL is transactional and contains no destructive DDL', () => {
  assert.match(sql.trim(), /^--[\s\S]*?begin;/i);
  assert.match(sql.trim(), /commit;$/i);
  assert.equal(/\bdrop\s+(table|schema|database|role)\b/i.test(sql), false);
});
