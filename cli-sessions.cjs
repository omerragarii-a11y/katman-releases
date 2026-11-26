// CLI session listing and import: list native Claude/Codex sessions from project directories.
// Encodes paths, reads session metadata, and validates session IDs.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');

function encodeProjectPath(p){
  return p
    .replace(/ /g,'-')
    .replace(/\\/g,'-')
    .replace(/\//g,'-')
    .replace(/:/g,'--')
    .toLowerCase();
}

function decodeSha256Path(cwd){
  try{
    const stat=fs.statSync(cwd,{throwIfNoEntry:false});
    if(!stat||!stat.isDirectory()){
      return null;
    }
    return encodeProjectPath(path.resolve(cwd));
  }catch{
    return null;
  }
}

function readSessionMetaLine(filePath,maxSize=1024){
  try{
    const stats=fs.statSync(filePath,{throwIfNoEntry:false});
    if(!stats||!stats.isFile()||stats.isSymbolicLink()){
      return null;
    }
    const data=fs.readFileSync(filePath,{encoding:'utf-8',flag:'r'});
    const lines=data.split(/\r?\n/);
    for(const line of lines){
      if(!line.trim())continue;
      try{
        const obj=JSON.parse(line);
        if(obj.type==='session-owner'&&typeof obj.sessionId==='string'){
          return {sessionId:obj.sessionId};
        }
        if(obj.type==='session_meta'&&typeof obj.payload==='object'){
          return {sessionId:obj.payload.session_id,cwd:obj.payload.cwd};
        }
      }catch{
      }
    }
    return null;
  }catch{
    return null;
  }
}

function getFirstUserMessage(filePath,maxSize=4096){
  try{
    const stats=fs.statSync(filePath,{throwIfNoEntry:false});
    if(!stats||!stats.isFile()||stats.isSymbolicLink()){
      return null;
    }
    const data=fs.readFileSync(filePath,{encoding:'utf-8',flag:'r'});
    const lines=data.split(/\r?\n/);
    for(const line of lines){
      if(!line.trim())continue;
      try{
        const obj=JSON.parse(line);
        if(obj.type==='user'&&obj.message&&obj.message.content){
          const content=String(obj.message.content).trim();
          return content.length>240?content.slice(0,237)+'…':content;
        }
      }catch{
      }
    }
    return null;
  }catch{
    return null;
  }
}

function countMessagesEstimate(filePath,maxLines=1000){
  try{
    const stats=fs.statSync(filePath,{throwIfNoEntry:false});
    if(!stats||!stats.isFile()||stats.isSymbolicLink()){
      return 0;
    }
    const data=fs.readFileSync(filePath,{encoding:'utf-8',flag:'r'});
    const lines=data.split(/\r?\n/).filter(l=>l.trim());
    return Math.min(lines.length,maxLines);
  }catch{
    return 0;
  }
}

function isValidSessionId(id){
  if(typeof id!=='string')return false;
  // Kırpma yok: doğrulanan değer, kabuğa/argv'ye giden değerle birebir aynı olmalı.
  if(id.length<20||id.length>160)return false;
  return /^[a-zA-Z0-9-]+$/.test(id);
}

function listClaudeSessions(projectPath,homeDir=null){
  const encoded=decodeSha256Path(projectPath);
  if(!encoded)return [];
  const home=homeDir||os.homedir();
  const claudeHome=path.join(home,'.claude');
  const projectSessionsDir=path.join(claudeHome,'projects',encoded);
  if(!fs.existsSync(projectSessionsDir)){
    return [];
  }
  const sessions=[];
  try{
    const entries=fs.readdirSync(projectSessionsDir,{withFileTypes:true});
    for(const entry of entries){
      if(!entry.isFile()||!entry.name.endsWith('.jsonl')){
        continue;
      }
      const sessionFile=path.join(projectSessionsDir,entry.name);
      const sessionId=entry.name.replace(/\.jsonl$/,'');
      if(!isValidSessionId(sessionId)){
        continue;
      }
      const stat=fs.statSync(sessionFile,{throwIfNoEntry:false});
      if(!stat||stat.isSymbolicLink()){
        continue;
      }
      const title=getFirstUserMessage(sessionFile)||'Başlıksız oturum';
      const count=countMessagesEstimate(sessionFile);
      const mtime=stat.mtimeMs||Date.now();
      sessions.push({
        id:sessionId,
        engine:'claude',
        title,
        mtime,
        messageCount:count
      });
    }
  }catch{
  }
  return sessions.sort((a,b)=>b.mtime-a.mtime);
}

function listCodexSessions(projectPath,homeDir=null){
  const projectRoot=path.resolve(projectPath);
  const home=homeDir||os.homedir();
  const codexHome=path.join(home,'.codex');
  const sessionsDir=path.join(codexHome,'sessions');
  if(!fs.existsSync(sessionsDir)){
    return [];
  }
  const sessions=[];
  try{
    const walkSessions=(dir,depth=0)=>{
      if(depth>5)return;
      try{
        const entries=fs.readdirSync(dir,{withFileTypes:true});
        for(const entry of entries){
          if(entry.isDirectory()){
            walkSessions(path.join(dir,entry.name),depth+1);
          }else if(entry.name.match(/^rollout-.*\.jsonl$/)){
            const sessionFile=path.join(dir,entry.name);
            const stat=fs.statSync(sessionFile,{throwIfNoEntry:false});
            if(!stat||stat.isSymbolicLink()){
              continue;
            }
            const meta=readSessionMetaLine(sessionFile);
            if(!meta||!meta.sessionId){
              continue;
            }
            const sessionCwd=meta.cwd?path.resolve(meta.cwd):'';
            if(sessionCwd===projectRoot||sessionCwd.startsWith(projectRoot+path.sep)){
              const title=getFirstUserMessage(sessionFile)||'Başlıksız oturum';
              const count=countMessagesEstimate(sessionFile);
              const mtime=stat.mtimeMs||Date.now();
              sessions.push({
                id:meta.sessionId,
                engine:'codex',
                title,
                mtime,
                messageCount:count
              });
            }
          }
        }
      }catch{
      }
    };
    walkSessions(sessionsDir);
  }catch{
  }
  return sessions.sort((a,b)=>b.mtime-a.mtime);
}

function listSessions(projectPath,homeDir=null){
  if(!projectPath||typeof projectPath!=='string'){
    return {claude:[],codex:[]};
  }
  return {
    claude:listClaudeSessions(projectPath,homeDir),
    codex:listCodexSessions(projectPath,homeDir)
  };
}

module.exports={listSessions,isValidSessionId,listClaudeSessions,listCodexSessions,encodeProjectPath};
