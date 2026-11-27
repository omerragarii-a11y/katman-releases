const {contextBridge,ipcRenderer,webUtils}=require('electron');
contextBridge.exposeInMainWorld('katman',{
  dropFiles:files=>ipcRenderer.invoke('office','dropAttachments',{paths:files.map(file=>webUtils.getPathForFile(file))}),
  do:(op,p)=>op==='dropAttachments'?Promise.reject(Error('Dosyaları sürükleyip bırak.')):ipcRenderer.invoke('office',op,p),
  onState:fn=>ipcRenderer.on('state',(_e,s)=>fn(s)),
  onLive:fn=>ipcRenderer.on('live',(_e,patch)=>fn(patch)),
  onTerminal:fn=>ipcRenderer.on('terminal',(_e,text)=>fn(text)),
  onCodeRun:fn=>ipcRenderer.on('code-run',(_e,ev)=>fn(ev)),
  onFocusChat:fn=>ipcRenderer.on('focus-chat',(_e,id)=>fn(String(id||''))),
  onAssistantStream:fn=>ipcRenderer.on('assistant-stream',(_e,ev)=>fn(ev)),
  onBrowser:fn=>ipcRenderer.on('browser',(_e,b)=>fn(b))
});

