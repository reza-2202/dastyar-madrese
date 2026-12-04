import test from "node:test";
import assert from "node:assert/strict";
import { PWA_RPC_CONTRACT } from "../src/live-api-contract.js";
import {
  PWA_RPC_CAPABILITIES,
  PWA_RPC_CAPABILITY_SUMMARY
} from "../src/pwa-rpc-capabilities.js";

test("the capability registry exactly tracks the live PWA RPC signatures", () => {
  assert.deepEqual(Object.keys(PWA_RPC_CAPABILITIES).sort(), Object.keys(PWA_RPC_CONTRACT).sort());
  for (const [name, args] of Object.entries(PWA_RPC_CONTRACT)) {
    const capability = PWA_RPC_CAPABILITIES[name];
    assert.deepEqual(capability.sourceArgs, args, name);
    assert.equal(capability.sourceSignatureVerified, true, name);
    assert.equal(capability.authorizationParityVerified, false, name);
  }
});

test("every PWA RPC remains fail-closed and rejects legacy browser credentials", () => {
  for (const [name, capability] of Object.entries(PWA_RPC_CAPABILITIES)) {
    assert.equal(capability.status, "disabled", name);
    assert.ok(capability.reasonCode, name);
    assert.equal(capability.workerSessionRequired, true, name);
    assert.equal(capability.legacyBrowserCredentialsAccepted, false, name);
    assert.ok(capability.sourceArgs.includes("p_username"), name);
    assert.ok(capability.sourceArgs.includes("p_password"), name);
  }
});

test("RPC capability summary cannot report readiness while authorization parity is absent", () => {
  assert.deepEqual(PWA_RPC_CAPABILITY_SUMMARY, {
    total: 14,
    enabled: 0,
    disabled: 14,
    sourceSignatureVerified: 14,
    authorizationParityVerified: 0
  });
});
