'use strict'
const {ipcRenderer}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const style=document.createElement('style')
  style.textContent=':root{color-scheme:dark;font:14px system-ui;background:#111b29;color:#f4f7fc}body{margin:24px}h1{font-size:19px;margin:0}p{color:#b4cadf}input,button{box-sizing:border-box;font:inherit;width:100%;margin:6px 0 10px;padding:8px 12px;border-radius:8px;border:1px solid #506070}button{background:#a2e8c9;color:#142c28;font-weight:600}'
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
    ipcRenderer.send('cloud:private-login',{identifier:user.value,password:secret.value})
    secret.value=''
  })
  document.body.append(form)
  user.focus()
},{once:true})
