// A local display label for a single authorization, never a credential.
// The same domain-separated value is used by the Nexus MCP server.
export async function connectionReference(id:string):Promise<string|undefined> {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return
  const bytes=new TextEncoder().encode('nexus-link-v1:'+id.toLowerCase())
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return 'NX-'+Array.from(new Uint8Array(hash,0,5),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase()
}
