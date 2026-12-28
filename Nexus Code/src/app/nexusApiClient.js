import {
  NEXUS_CODE_APP_ID,
  NEXUS_CODE_CHANNEL,
  classifyControlBootstrapIssue,
  normalizeControlErrorCode,
} from "./controlStatus.js";
import {
  ACCOUNT_AUTH_MODES,
  normalizeAccountSession,
  normalizeNexusApiEndpoint,
  normalizeNexusUserTier,
} from "./accountSession.js";

const CONNECTION_TEST_TIMEOUT_MS = 4_500;
const LOGIN_TIMEOUT_MS = 8_000;
const CODE_DEVICE_LABEL = "Nexus Code";
const CODE_DEVICE_ID_STORAGE_KEY = "nexus-code.device-id.v1";

const toConnectionMode = (errorCode) => {
  const mode = classifyControlBootstrapIssue(errorCode);
  return mode === "fatal" ? "degraded" : mode;
};

const withAbortTimeout = async (url, init, timeoutMs = CONNECTION_TEST_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: "error",
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
};

const isRecord = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));

const createCodeDeviceId = () => {
  if (!globalThis.crypto?.getRandomValues) {
    return `nx-code-${Date.now().toString(36)}`;
  }
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `nx-code-${suffix}`;
};

export const getNexusCodeDeviceId = () => {
  if (typeof window === "undefined") return "nx-code-device";
  try {
    const existing = window.localStorage.getItem(CODE_DEVICE_ID_STORAGE_KEY);
    if (existing) return existing;
    const generated = createCodeDeviceId();
    window.localStorage.setItem(CODE_DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `nx-code-${Date.now().toString(36)}`;
  }
};

const readJsonResponse = async (response) => {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
};

const buildApiErrorMessage = (payload, fallback) => {
  if (isRecord(payload)) {
    if (typeof payload.message === "string" && payload.message.trim()) {
      return payload.message.trim();
    }
    if (Array.isArray(payload.details) && payload.details.length > 0) {
      return payload.details.map((detail) => String(detail)).join(", ");
    }
    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      return payload.errors.map((detail) => String(detail)).join(", ");
    }
    if (typeof payload.error === "string" && payload.error.trim()) {
      return payload.error.trim();
    }
  }
  return fallback;
};

const getPayloadErrorCode = (payload, fallbackCode) => {
  if (!isRecord(payload)) return normalizeControlErrorCode(fallbackCode);
  const code =
    payload.errorCode ||
    payload.code ||
    payload.reason ||
    payload.statusCode ||
    fallbackCode;
  return normalizeControlErrorCode(code);
};

const getHttpFailureFallback = (status, resource) => {
  if (status === 400 || status === 422) {
    return resource === "auth"
      ? "Login-Anfrage wurde von der API als ungueltig abgelehnt."
      : "API-Anfrage wurde als ungueltig abgelehnt.";
  }
  if (status === 401) {
    return "Session oder Login wurde von der API abgelehnt.";
  }
  if (status === 403) {
    return "Der Account hat nicht den noetigen Zugriff.";
  }
  if (status === 429) {
    return "Die API hat zu viele Anfragen erkannt.";
  }
  if (status >= 500) {
    return "Die Nexus API hat mit einem Serverfehler geantwortet.";
  }
  return "Remote API hat die Anfrage abgelehnt.";
};

const buildApiFailureResult = ({ payload, status, resource, fallback }) => {
  const httpCode = normalizeControlErrorCode(`HTTP_${status}`);
  const payloadCode = getPayloadErrorCode(payload, httpCode);
  const message = buildApiErrorMessage(
    payload,
    fallback || getHttpFailureFallback(status, resource),
  );
  return {
    ok: false,
    mode: toConnectionMode(httpCode),
    status,
    message,
    details: [
      `${resource}:${httpCode}`,
      payloadCode !== httpCode ? `${resource}:${payloadCode}` : "",
    ].filter(Boolean),
  };
};

const parseAuthEnvelope = (payload) => {
  const candidate = isRecord(payload) && isRecord(payload.item) ? payload.item : payload;
  if (!isRecord(candidate)) {
    throw new Error("Auth response has no usable object payload.");
  }

  const token = typeof candidate.token === "string" ? candidate.token.trim() : "";
  const expiresAt = Number(candidate.expiresAt || 0);
  const user = isRecord(candidate.user) ? candidate.user : {};

  if (!token) throw new Error("Auth response did not include a session token.");
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new Error("Auth response did not include a valid expiration.");
  }

  const username = typeof user.username === "string" ? user.username : "";
  const userId = typeof user.id === "string" ? user.id.trim() : "";
  if (!username && !userId) {
    throw new Error("Auth response did not include a user identity.");
  }

  return {
    token,
    expiresAt,
    userId,
    username,
    role: typeof user.role === "string" ? user.role : "",
    email: typeof user.email === "string" ? user.email : "",
    userTier: normalizeNexusUserTier(user.requestedTier),
  };
};

const parseSessionEnvelope = (payload) => {
  const candidate =
    isRecord(payload) && isRecord(payload.item)
      ? payload.item
      : isRecord(payload) && isRecord(payload.session)
        ? payload.session
        : payload;

  if (!isRecord(candidate)) return null;
  const username = typeof candidate.username === "string" ? candidate.username : "";
  // Control v1 exposes userId on the profile and id on the login user.
  const userId = [candidate.userId, candidate.id].find(
    (id) => typeof id === "string" && id.trim(),
  )?.trim();
  if (!username && !userId) return null;

  return {
    userId,
    username,
    role: typeof candidate.role === "string" ? candidate.role : "",
    email: typeof candidate.email === "string" ? candidate.email : "",
    userTier: normalizeNexusUserTier(candidate.paymentTier || candidate.requestedTier),
    expiresAt: Number.isFinite(Number(candidate.expiresAt))
      ? Number(candidate.expiresAt)
      : null,
  };
};

const fetchSessionProfile = async (baseUrl, token, deviceId = getNexusCodeDeviceId()) => {
  const response = await withAbortTimeout(
    `${baseUrl}/api/v1/session`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "X-Nexus-App-Id": NEXUS_CODE_APP_ID,
        "X-Nexus-Device-Id": deviceId,
        "X-Nexus-Device-Label": CODE_DEVICE_LABEL,
      },
    },
    LOGIN_TIMEOUT_MS,
  );
  const payload = await readJsonResponse(response);
  if (!response.ok) {
    throw new Error(buildApiErrorMessage(payload, `Session profile failed with HTTP ${response.status}.`));
  }
  return parseSessionEnvelope(payload);
};

export const createNexusCodeLoginPayload = ({
  identifier,
  password,
  rememberSession = true,
  deviceId = getNexusCodeDeviceId(),
  deviceLabel = CODE_DEVICE_LABEL,
} = {}) => {
  const username = String(identifier || "").trim();
  return {
    identifier: username,
    username,
    password: String(password || ""),
    rememberSession: rememberSession === true,
    deviceId,
    deviceLabel,
  };
};

export const loginNexusCodeSession = async ({
  endpoint,
  identifier,
  password,
  rememberSession = true,
} = {}) => {
  const baseUrl = normalizeNexusApiEndpoint(endpoint);
  const username = String(identifier || "").trim();
  const secret = String(password || "");

  if (!username) throw new Error("Username oder E-Mail fehlt.");
  if (secret.length < 8) throw new Error("Passwort muss mindestens 8 Zeichen haben.");
  const deviceId = getNexusCodeDeviceId();

  try {
    const response = await withAbortTimeout(
      `${baseUrl}/auth/login`,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Nexus-App-Id": NEXUS_CODE_APP_ID,
          "X-Nexus-Device-Id": deviceId,
          "X-Nexus-Device-Label": CODE_DEVICE_LABEL,
        },
        body: JSON.stringify(createNexusCodeLoginPayload({
          identifier: username,
          password: secret,
          rememberSession,
          deviceId,
        })),
      },
      LOGIN_TIMEOUT_MS,
    );
    const payload = await readJsonResponse(response);
    if (!response.ok) {
      return buildApiFailureResult({
        payload,
        status: response.status,
        resource: "auth",
        fallback: "Login wurde von der API abgelehnt.",
      });
    }

    let authSession;
    try {
      authSession = parseAuthEnvelope(payload);
    } catch (error) {
      return {
        ok: false,
        mode: "degraded",
        status: response.status,
        message: error?.message || "Auth response had an invalid payload.",
        details: ["auth:INVALID_PAYLOAD"],
      };
    }

    let profile = null;
    try {
      profile = await fetchSessionProfile(baseUrl, authSession.token, deviceId);
    } catch {
      profile = null;
    }

    if (profile?.userId && authSession.userId && profile.userId !== authSession.userId) {
      return {
        ok: false,
        mode: "degraded",
        status: response.status,
        message: "Das Sitzungsprofil gehört zu einem anderen Konto.",
        details: ["auth:IDENTITY_MISMATCH"],
      };
    }

    const session = normalizeAccountSession({
      endpoint: baseUrl,
      authMode: ACCOUNT_AUTH_MODES.nexus,
      ...authSession,
      ...(profile || {}),
      userId: profile?.userId || authSession.userId || authSession.username,
      username: profile?.username || authSession.username,
      token: authSession.token,
      expiresAt: profile?.expiresAt || authSession.expiresAt,
    });

    return {
      ok: true,
      mode: "online",
      status: response.status,
      message: "Nexus Code Session aktiv.",
      details: [`auth:HTTP_${response.status}`],
      session,
    };
  } catch (error) {
    const errorCode = error?.name === "AbortError" ? "TIMEOUT" : "NETWORK";
    return {
      ok: false,
      mode: toConnectionMode(errorCode),
      status: 0,
      message: error?.message || "Login konnte die Nexus API nicht erreichen.",
      details: [`auth:${errorCode}`],
    };
  }
};

export const testNexusApiConnection = async ({
  endpoint,
  token,
  appId = NEXUS_CODE_APP_ID,
  channel = NEXUS_CODE_CHANNEL,
} = {}) => {
  const baseUrl = normalizeNexusApiEndpoint(endpoint);
  const url = `${baseUrl}/api/v2/releases/current?appId=${encodeURIComponent(appId)}&channel=${encodeURIComponent(channel)}`;
  const headers = {
    Accept: "application/json",
    "X-Nexus-App-Id": appId,
  };
  if (token) {
    headers.Authorization = `Bearer ${String(token).trim()}`;
    headers["X-Nexus-Device-Id"] = getNexusCodeDeviceId();
    headers["X-Nexus-Device-Label"] = CODE_DEVICE_LABEL;
  }

  try {
    const response = await withAbortTimeout(url, {
      method: "GET",
      headers,
    });
    if (response.ok) {
      return {
        ok: true,
        mode: "online",
        status: response.status,
        message: "Connection test succeeded.",
        details: [`release:HTTP_${response.status}`],
      };
    }

    const payload = await readJsonResponse(response);
    const errorCode = normalizeControlErrorCode(`HTTP_${response.status}`);
    return buildApiFailureResult({
      payload,
      status: response.status,
      resource: "release",
      fallback: response.status === 401 || response.status === 403
        ? "Auth fehlt oder wurde abgelehnt."
        : "Remote API hat den Test abgelehnt.",
      errorCode,
    });
  } catch (error) {
    const errorCode = error?.name === "AbortError" ? "TIMEOUT" : "NETWORK";
    return {
      ok: false,
      mode: toConnectionMode(errorCode),
      status: 0,
      message: errorCode === "TIMEOUT"
        ? "Connection test timed out."
        : "Connection test could not reach the API.",
      details: [`release:${errorCode}`],
    };
  }
};

// The caller clears local state synchronously. A late reply must never
// clear or replace a newer session.
export async function revokeNexusCodeSession(session, fetchImpl = globalThis.fetch) {
  if (session?.authMode !== ACCOUNT_AUTH_MODES.nexus || !session.token?.trim()) return false;
  const endpoint = normalizeNexusApiEndpoint(session.endpoint);
  if (endpoint !== session.endpoint || typeof fetchImpl !== "function") return false;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), LOGIN_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${endpoint}/auth/logout`, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${session.token}`,
        "X-Nexus-App-Id": NEXUS_CODE_APP_ID,
        "X-Nexus-Device-Id": getNexusCodeDeviceId(),
        "X-Nexus-Device-Label": CODE_DEVICE_LABEL,
      },
    });
    return response.status === 200 && (await response.json())?.ok === true;
  } catch {
    return false;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
