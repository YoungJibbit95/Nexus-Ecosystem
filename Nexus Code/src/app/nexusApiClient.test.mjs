import assert from "node:assert/strict";
import test from "node:test";
import { loginNexusCodeSession, revokeNexusCodeSession } from "./nexusApiClient.js";

const current = Object.freeze({ authMode: "nexus", endpoint: "http://127.0.0.1:4141", token: "fixture" });

test("Code only asks the current session endpoint to revoke that bearer", async () => {
  let request;
  const ok = await revokeNexusCodeSession(current, async (url, init) => {
    request = { url, init };
    return { status: 200, json: async () => ({ ok: true }) };
  });
  assert.equal(ok, true);
  assert.equal(request.url, current.endpoint + "/auth/logout");
  assert.equal(request.init.headers.Authorization, "Bearer fixture");
  assert.equal(request.init.headers["X-Nexus-App-Id"], "code");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.credentials, "omit");
  assert.equal(request.init.redirect, "error");
});

test("Code skips local sessions, missing tokens and noncanonical destinations", async () => {
  let calls = 0;
  for (const fields of [{ authMode: "local" }, { token: "" }, { endpoint: "https://fixture.invalid" }]) {
    assert.equal(await revokeNexusCodeSession({ ...current, ...fields }, async () => { calls++; }), false);
  }
  assert.equal(calls, 0);
});

test("Code treats offline or ambiguous receipts as unconfirmed", async () => {
  for (const send of [
    async () => { throw new Error("offline"); },
    async () => ({ status: 200, json: async () => { throw new Error("malformed"); } }),
    async () => ({ status: 200, json: async () => ({ ok: "true" }) }),
    async () => ({ status: 202, json: async () => ({ ok: true }) }),
    async () => ({ status: 401, json: async () => ({ ok: true }) }),
  ]) assert.equal(await revokeNexusCodeSession(current, send), false);
});

test("Code reports an unconfirmed logout on audit failure without retrying", async () => {
  let calls = 0;
  const revoked = await revokeNexusCodeSession(current, async () => {
    calls++;
    return { status: 503, json: async () => ({ ok: false, error: "LOGOUT_AUDIT_UNAVAILABLE" }) };
  });
  assert.equal(revoked, false);
  assert.equal(calls, 1);
});

test("Code keeps account IDs separate from names across v1 and legacy session profiles", async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  });
  globalThis.window = { setTimeout, clearTimeout, localStorage: { getItem: () => "device" } };
  const expiresAt = Date.now() + 60_000;
  const username = "reader";
  const userId = "u_MixedCase";
  const longId = "u_" + "a".repeat(126);
  const item = { token: current.token, expiresAt, user: { username, id: userId } };
  const replies = [];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([url.slice(current.endpoint.length), init.method, init.redirect]);
    return Response.json(replies.shift());
  });

  for (const [loginId, profile, expected] of [
    [userId, { item: { username, userId } }, userId],
    [userId, { session: { username } }, userId],
    [longId, { session: { username, userId: longId } }, longId],
    [longId, { item: { username, userId: longId.slice(0, -1) + "b" } }, null],
    [undefined, { item: { username, id: userId } }, userId],
    [undefined, { session: { userId } }, userId],
    [undefined, { item: { username } }, username],
    [userId, { item: { username, userId: "u_other" } }, null],
  ]) {
    replies.push({ item: { ...item, user: { username, id: loginId } } }, profile);
    const result = await loginNexusCodeSession({
      endpoint: current.endpoint, identifier: username, password: "fixture-password",
    });
    assert.deepEqual(calls.splice(0), [
      ["/auth/login", "POST", "error"],
      ["/api/v1/session", "GET", "error"],
    ]);
    if (expected === null) {
      assert.equal(result.ok, false);
      assert.equal(result.session, undefined);
      assert.deepEqual(result.details, ["auth:IDENTITY_MISMATCH"]);
    } else {
      assert.equal(result.ok, true);
      assert.equal(result.session.userId, expected);
      assert.equal(result.session.username, username);
      assert.equal(result.session.expiresAt, expiresAt);
    }
  }
});
