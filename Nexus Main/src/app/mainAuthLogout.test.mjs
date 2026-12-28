import assert from "node:assert/strict";
import test from "node:test";
import { completeMainLogout, requestMainLogout } from "./mainAuthLogout.mjs";

test("Main logout revokes the API session with the device identity", async () => {
  let request;
  const confirmed = await requestMainLogout({
    baseUrl: "https://nexus-api.example/",
    token: "session-token",
    deviceId: "nx-main-device",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });

  assert.equal(request.url, "https://nexus-api.example/auth/logout");
  assert.equal(confirmed, true);
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.credentials, "omit");
  assert.equal(request.options.headers.Authorization, "Bearer session-token");
  assert.equal(request.options.headers["X-Nexus-Device-Id"], "nx-main-device");
});

test("Main logout always clears local credentials when revocation fails", async () => {
  let cleared = false;
  const result = await completeMainLogout({
    baseUrl: "https://nexus-api.example",
    token: "session-token",
    deviceId: "nx-main-device",
    fetchImpl: async () => {
      throw new Error("offline");
    },
    clearLocal: () => {
      cleared = true;
    },
  });

  assert.equal(result.revoked, false);
  assert.equal(cleared, true);
});

test("Main clears local state exactly once and only confirms a positive API receipt", async () => {
  for (const [token, status, body, expected] of [
    ["", 200, { ok: true }, false],
    ["fixture", 401, { ok: true }, false],
    ["fixture", 503, {}, false],
    ["fixture", 202, { ok: true }, false],
    ["fixture", 200, { ok: "true" }, false],
    ["fixture", 200, null, false],
    ["fixture", 200, { ok: true }, true],
  ]) {
    let calls = 0;
    let clears = 0;
    const result = await completeMainLogout({
      baseUrl: "https://fixture.invalid",
      token,
      deviceId: "test-device",
      clearLocal: () => { clears += 1; },
      fetchImpl: async () => {
        calls += 1;
        return { status, ok: status < 300, json: async () => body };
      },
    });
    assert.equal(result.revoked, expected);
    assert.equal(calls, token ? 1 : 0);
    assert.equal(clears, 1);
  }
});

test("late logout results leave a newer Main session intact", async () => {
  for (const status of [200, 401, 503]) {
    let revision = 1;
    let active = "first";
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    let bearer;
    const logout = completeMainLogout({
      baseUrl: "https://fixture.invalid",
      token: active,
      deviceId: "test-device",
      isCurrentSession: () => revision === 1,
      clearLocal: () => { active = null; },
      fetchImpl: (_url, init) => {
        bearer = init.headers.Authorization;
        return pending;
      },
    });
    assert.equal(bearer, "Bearer first");
    active = "second";
    revision++;
    finish({ status, ok: status === 200, json: async () => ({ ok: true }) });
    assert.equal((await logout).revoked, status === 200);
    assert.equal(active, "second");
  }
});
