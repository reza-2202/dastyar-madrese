import test from "node:test";
import assert from "node:assert/strict";
import { createPwaStandbySessionBridge } from "../src/pwa-standby-session-bridge.js";

function fakeAuth(initialRole = "manager", mustResetPassword = false) {
  let session = null;
  let logoutCalls = 0;
  return {
    get logoutCalls() { return logoutCalls; },
    async login(username, password) {
      assert.equal(username, "sample-user");
      assert.equal(password, "sample-password");
      session = {
        user: { id: "u-1", username, full_name: "کاربر نمونه", role: initialRole,
          class_scope: ["class-1"], must_reset_password: mustResetPassword },
        expires_at: "2026-12-04T12:00:00.000Z"
      };
      return session;
    },
    getSession() { return session; },
    async restore() { return session; },
    async logout() { logoutCalls++; session = null; },
    clear() { session = null; }
  };
}

test("maps Worker manager role to the legacy PWA admin role without changing teacher role", async () => {
  const auth = fakeAuth("manager");
  const bridge = createPwaStandbySessionBridge(auth);
  const session = await bridge.login("admin", "sample-user", "sample-password");
  assert.equal(session.user.role, "admin");
  assert.equal(session.user.full_name, "کاربر نمونه");
  assert.deepEqual(session.user.class_scope, ["class-1"]);
  assert.deepEqual(session.user.class_ids, ["class-1"]);
  assert.equal(session.expires_at, "2026-12-04T12:00:00.000Z");

  const teacherAuth = fakeAuth("teacher");
  const teacherBridge = createPwaStandbySessionBridge(teacherAuth);
  assert.equal((await teacherBridge.login("teacher", "sample-user", "sample-password")).user.role, "teacher");
});

test("rejects role mismatch and revokes the just-issued session", async () => {
  const auth = fakeAuth("teacher");
  const bridge = createPwaStandbySessionBridge(auth);
  await assert.rejects(() => bridge.login("admin", "sample-user", "sample-password"), /standby_role_mismatch/);
  assert.equal(auth.logoutCalls, 1);
});

test("adapts restored and current sessions and returns null when no session exists", async () => {
  const auth = fakeAuth("manager");
  const bridge = createPwaStandbySessionBridge(auth);
  assert.equal(bridge.getSession(), null);
  assert.equal(await bridge.restore(), null);
  await bridge.login("admin", "sample-user", "sample-password");
  assert.equal(bridge.getSession().user.role, "admin");
  assert.equal((await bridge.restore()).user.role, "admin");
});

test("rejects malformed auth clients and unsupported roles", async () => {
  assert.throws(() => createPwaStandbySessionBridge({}), /invalid_standby_auth_client/);
  const auth = fakeAuth("owner");
  const bridge = createPwaStandbySessionBridge(auth);
  await assert.rejects(() => bridge.login("admin", "sample-user", "sample-password"), /unsupported_standby_role/);
  assert.equal(auth.logoutCalls, 1);
  await assert.rejects(() => bridge.login("unknown", "sample-user", "sample-password"), /invalid_pwa_login_role/);
});


test("rejects standby PWA entry when the account requires a password reset and revokes session", async () => {
  const auth = fakeAuth("teacher", true);
  const bridge = createPwaStandbySessionBridge(auth);
  await assert.rejects(() => bridge.login("teacher", "sample-user", "sample-password"), /standby_password_reset_required/);
  assert.equal(auth.logoutCalls, 1);
});
