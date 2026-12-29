'use strict'
const {ipcRenderer}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const style=document.createElement('style')
  style.textContent=`
    :root{color-scheme:dark;font:14px/1.35 system-ui,sans-serif;background:#070a10;color:#f5f8ff}
    body{margin:0;padding:14px 18px;background:radial-gradient(ellipse at 2% 0%,#00c9ff1c,transparent 58%),radial-gradient(ellipse at 98% 0%,#9e64ff19,transparent 63%)}
    h1{font-size:20px;letter-spacing:-.03em;margin:0}
    p{display:flex;align-items:center;gap:6px;color:#b9cede;font-size:13px;margin:2px 0 11px}
    p::before{content:"";width:6px;height:6px;border-radius:50%;background:#79edff}
    label{display:block;color:#d4deed;font-size:13px}
    input,button{box-sizing:border-box;font:15px system-ui;width:100%;padding:8px 12px;min-height:40px;border-radius:11px;border:1px solid #ffffff36}
    input{margin:4px 0 9px;background:#06080c}
    button{position:relative;background:linear-gradient(100deg,#06364a,#102f59);border-color:#3ad8fdaa;color:#dbfbff;font-weight:650;cursor:pointer;overflow:hidden}
    button:hover{border-color:#6debff}
    :focus-visible{outline:2px solid #63dfff;outline-offset:1px}
    button:disabled{cursor:wait}
    @media(prefers-reduced-motion:no-preference){
      button:disabled::after{content:"";position:absolute;bottom:0;left:0;width:50%;height:2px;background:#65e8ff;animation:checking 1s ease-in-out infinite alternate}
      @keyframes checking{to{transform:translateX(100%)}}
    }`
  document.head.append(style)
  const form=document.createElement('form')
  form.autocomplete='off'
  const title=document.createElement('h1')
  title.textContent='Mit Nexus anmelden'
  const info=document.createElement('p')
  info.textContent=process.argv.includes('--nexus-daily-login')?'Privates Konto · nexus-api.cloud':'Interne Beta · 127.0.0.1 · Nur Testkonten'
  form.append(title,info)
  function field(text,type,max) {
    const label=document.createElement('label')
    label.textContent=text
    const input=document.createElement('input')
    input.required=true
    input.type=type
    input.maxLength=max
    input.autocomplete='off'
    input.spellcheck=false
    label.append(input)
    form.append(label)
    return input
  }
  const user=field('E-Mail oder Benutzername','text',320)
  const secret=field('Passwort','password',1024)
  const submit=document.createElement('button')
  submit.textContent='Anmelden'
  form.append(submit)
  form.addEventListener('submit',event=>{
    event.preventDefault()
    if(submit.disabled)return
    submit.disabled=true
    submit.textContent='Anmeldung wird geprüft …'
    ipcRenderer.send('cloud:private-login',{identifier:user.value,password:secret.value})
    secret.value=''
  })
  document.body.append(form)
  user.focus()
},{once:true})
