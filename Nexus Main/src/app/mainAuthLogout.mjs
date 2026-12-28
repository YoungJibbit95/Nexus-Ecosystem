export async function requestMainLogout({
  baseUrl,
  token,
  deviceId,
  timeoutMs = 9_000,
  fetchImpl = globalThis.fetch,
}) {
  if (!token?.trim()) return false;
  if (typeof fetchImpl !== "function") {
    throw new Error("Logout ist ohne Fetch-Implementierung nicht verfügbar.");
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(
      `${String(baseUrl || "").replace(/\/+$/, "")}/auth/logout`,
      {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          "X-Nexus-Device-Id": deviceId,
          "X-Nexus-Device-Label": "Nexus Main",
        },
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      throw new Error(`Logout wurde von der API abgelehnt (HTTP ${response.status}).`);
    }
    return response.status === 200 && (await response.json())?.ok === true;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

export async function completeMainLogout({ clearLocal, isCurrentSession = () => true, ...request }) {
  let revoked = false;
  try {
    revoked = await requestMainLogout(request);
  } catch {
    // Local credentials must still be removed when the server is unreachable.
  } finally {
    // A replacement session owns its own storage and view state.
    if (isCurrentSession()) clearLocal();
  }
  return { revoked };
}
