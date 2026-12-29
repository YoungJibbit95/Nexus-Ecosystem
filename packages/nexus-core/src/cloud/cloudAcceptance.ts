import './cloudBeta.css'
import { connectDevice, type NativeCloud } from './nativeChannel.ts'
import type { Channel } from './workspaceSync'

// Imported only by the isolated acceptance build. No credentials in the WebView.
// The native host independently enforces build, origin, role and session policy.
export function mountCloudAcceptance(native:NativeCloud, workspace:string, client:Channel['client'],
    start:(channel:Channel,session:{user:{id:string},expiresAt:number})=>()=>void) {
  const panel=document.createElement('details')
  panel.style.cssText='position:fixed;top:max(12px,env(safe-area-inset-top));right:12px;z-index:11000;padding:10px;max-width:90vw;background:#142134;color:#fff;border-radius:12px;max-height:70vh;overflow:auto'
  const title=document.createElement('summary')
  title.textContent='Cloud · Geräteabnahme'
  const body=document.createElement('div')
  const status=document.createElement('p')
  status.setAttribute('role','status')
  panel.append(title,body,status)
  document.body.append(panel)
  let current:AbortController|undefined
  let account='', stop:(()=>void)|undefined, timer:number|undefined
  let disposed=false
  let signingOut=Promise.resolve(true)
  const leave=()=>{
    stop?.()
    stop=undefined
    clearTimeout(timer)
    current?.abort()
    current=undefined
    const id=account
    account=''
    if (id) signingOut=native.signOut({account:id}).then(()=>true,()=>false)
    return signingOut
  }
  const button=(label:string,action:()=>Promise<void>)=>{
    const b=document.createElement('button')
    b.type='button'
    b.textContent=label
    b.style.cssText='display:block;color:inherit;text-decoration:underline;padding:8px;cursor:pointer'
    b.onclick=async()=>{
      if (b.disabled || disposed) return
      b.disabled=true
      try { await action() }
      catch { if (!disposed && b.isConnected) status.textContent='Vorgang nicht bestätigt. Bitte Gerätefreigabe und Verbindung prüfen.' }
      finally { b.disabled=false }
    }
    body.append(b)
  }
  const reset=(message:string)=>{
    const closing=leave()
    void closing.then(ok=>{
      if (!ok && !disposed && !account) status.textContent='Lokal getrennt. Abmeldung beim Server nicht bestätigt.'
    })
    if (disposed) return
    status.textContent=message
    const input=document.createElement('input')
    input.setAttribute('aria-label','Synthetische Konto-ID')
    input.placeholder='Synthetische Konto-ID'
    input.autocomplete='off'
    input.maxLength=128
    input.style.cssText='color:#111;background:white;padding:8px'
    body.replaceChildren(input)
    button('Testkonto nativ bestätigen',async()=>{
      const id=input.value.trim()
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(id)) throw new Error('account')
      await leave()
      if (disposed || !input.isConnected) return
      const op=new AbortController()
      current=op
      account=id
      let auth:Awaited<ReturnType<NativeCloud['authenticate']>>
      try {
        auth=await native.authenticate({account:id})
        if (op.signal.aborted) return
        if (auth.account!==id || !Number.isSafeInteger(auth.expiresAt) || auth.expiresAt<=Date.now()) throw new Error('expired')
      } catch {
        if (!op.signal.aborted) reset('Testkonto oder Rolle nicht bestätigt.')
        return
      }
      timer=window.setTimeout(()=>reset('Sitzung abgelaufen.'),Math.min(2147483647,auth.expiresAt-Date.now()))
      const {items}=await native.workspaces({account:id})
      if (op.signal.aborted) return
      const select=document.createElement('select')
      select.setAttribute('aria-label','Cloud-Testworkspace')
      select.style.cssText='color:#111;background:white;padding:8px;max-width:100%'
      for (const w of items) select.add(new Option(w.name,w.id))
      body.replaceChildren(select)
      status.textContent='Nur synthetische Inhalte. Lokale Änderungen werden nach Zustimmung synchronisiert.'
      button('Testworkspace erstellen',async()=>{
        const created=await native.createWorkspace({account:id,name:'Test '+crypto.randomUUID().slice(0,8)})
        if (!op.signal.aborted) select.add(new Option(created.name,created.id,true,true))
      })
      button('Gerät koppeln und Synchronisierung erlauben',async()=>{
        if (!select.value || op.signal.aborted) throw new Error('scope')
        const linked=await connectDevice(native,workspace,select.value,auth,op.signal,
          ()=>reset('Sitzung oder Gerätefreigabe widerrufen.'),client)
        if (op.signal.aborted) return
        try { stop=start(linked.channel,{user:{id},expiresAt:auth.expiresAt}) }
        catch { await linked.close();throw new Error('storage') }
        body.replaceChildren()
        button('Gerät widerrufen',async()=>{
          stop?.()
          await linked.disconnect()
          reset('Gerät widerrufen. Lokale Daten bleiben erhalten.')
        })
        button('Testkonto abmelden',async()=>reset('Abgemeldet.'))
        status.textContent='Gekoppelt · '+select.selectedOptions[0].text
        panel.open=false
      })
      button('Konto wechseln',async()=>reset('Anderes Testkonto wählen.'))
    })
  }
  if (workspace!=='local') reset('Nur mit synthetischen Testdaten verwenden.')
  else status.textContent='Zuerst einen separaten lokalen Testworkspace anlegen und öffnen.'
  return ()=>{disposed=true;leave();panel.remove()}
}
