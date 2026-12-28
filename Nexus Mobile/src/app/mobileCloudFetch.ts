import { Capacitor, CapacitorHttp } from '@capacitor/core'

export function createMobileCloudFetch(baseUrl: string) {
  const origin = new URL(baseUrl).origin

  return async (url: string, init: RequestInit): Promise<Response> => {
    const target = new URL(url)
    if (target.origin !== origin || target.username || target.password) {
      throw new TypeError('Nexus Cloud origin mismatch')
    }

    if (!Capacitor.isNativePlatform()) {
      return fetch(url, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error' })
    }

    // Keep the installed WebView origin and its local workspace storage intact.
    // Only the configured Nexus Cloud client uses this native transport.
    const { signal } = init
    if (signal?.aborted) throw new DOMException('Request aborted', 'AbortError')
    const headers = Object.fromEntries(new Headers(init.headers))
    const request = CapacitorHttp.request({
      url,
      method: init.method,
      headers,
      data: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      disableRedirects: true,
      responseType: 'text',
      connectTimeout: 9_000,
      readTimeout: 9_000,
    })

    const response = await new Promise<Awaited<typeof request>>((resolve, reject) => {
      const abort = () => reject(signal?.reason)
      signal?.addEventListener('abort', abort, { once: true })
      request.then(resolve, reject).finally(() => signal?.removeEventListener('abort', abort))
    })
    const hasBody = init.method !== 'HEAD' && ![204, 205, 304].includes(response.status)
    const body = typeof response.data === 'string' ? response.data : JSON.stringify(response.data)
    return new Response(hasBody ? body : null, { status: response.status, headers: response.headers })
  }
}
