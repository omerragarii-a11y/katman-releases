import {avatar,btn,describe,esc,icon,idAttr,stamp,registry} from './shared.js';
import {identity} from './chat-settings.js';
import {messageContext,roster,trace,viewToggle} from './composer.js';

const LIVE_DIFF_FILES=8;
export function liveDiff(s,active){
  const d=s.liveDiff;
  if(!active||!d?.files?.length)return '';
  const counts=(a,r)=>`<span class="diff-add">+${a}</span> <span class="diff-del">−${r}</span>`;
  const rows=d.files.slice(0,LIVE_DIFF_FILES).map(f=>`<li><code>${esc(f.name)}</code> <small>${f.binary?'ikili':counts(f.add,f.del)}</small></li>`).join('');
  const more=d.count>LIVE_DIFF_FILES?`<small>+${d.count-LIVE_DIFF_FILES} dosya daha</small>`:'';
  return `<details class="live-diff" open><summary>Canlı değişiklikler · ${d.count} dosya <small>${counts(d.add,d.del)} · ${stamp(d.time)}</small></summary><ul>${rows}</ul>${more}</details>`;
}

const starters={
  team:[
    ['list-checks','Plan çıkar','Bu iş için bir plan çıkar. Görevleri ekibe dağıt ve her adımın kabul ölçütünü yaz: '],
    ['git-pull-request','Değişiklikleri incele','Projedeki son değişiklikleri ekipçe inceleyin. Bulguları önem sırasıyla özetleyin.'],
    ['clipboard-check','Teslimi doğrula','Mevcut işi doğrulayın. Yapabildiğiniz kontrolleri çalıştırın ve sonuçları raporlayın.']
  ],
  agent:[
    ['compass','Projeyi tanı','Projenin yapısını ve başlıca bileşenlerini özetle.'],
    ['search','Bir konuyu araştır','Şu konuyu incele ve bulgularını dayanaklarıyla özetle: '],
    ['lightbulb','Yaklaşım öner','Şu iş için uygulanabilir bir yaklaşım öner ve riskleri belirt: ']
  ]
};

import {overBudget,totals} from './sessions.js';
export function chatView(s,target,draft,messages,session='',settings={}){ 
  const team=s.teams.find(t=>t.id===target);
  const person=s.agents.find(a=>a.id===target);
  const members=team?team.members.map(id=>s.agents.find(a=>a.id===id)).filter(Boolean):person?[person]:[];
  const name=team?.name||person?.name||'Sohbet seç';
  const leader=members.find(a=>a.id===team?.lead);
  const active=members.filter(a=>s.busy[a.id]).length;
  const running=s.tasks.find(t=>s.running.includes(t.id)&&t.target===target);
  const question=s.decisions.find(d=>d.status==='Yanıt bekleniyor'&&s.tasks.some(t=>t.id===d.task&&t.target===target));
  const pendingPlan=s.decisions.find(d=>d.kind==='plan'&&d.status==='Onay bekliyor'&&s.tasks.some(t=>t.id===d.task&&t.target===target));
  const issue=s.tasks.filter(t=>t.target===target).at(-1)?.error;
  const agentLink=(a)=>btn('channel',identity(s,a,team),'','chat-channel'+(a.id===target?' active':''),idAttr(a.id)+(a.id===target?' aria-current="true"':''));
  const teams=s.teams.map(t=>btn('channel',`<span class="channel-team">${icon('users')}</span><span class="chat-identity"><strong>${esc(t.name)}</strong><small>${t.members.length} üye</small></span>`,'','chat-channel'+(t.id===target?' active':''),idAttr(t.id)+(t.id===target?' aria-current="true"':''))).join('');
  const group=(label,items)=>items?`<section class="chat-group"><h3>${label}</h3>${items}</section>`:'';
  const faces=members.slice(0,4).map(avatar).join('');
  const prompts=starters[team?'team':'agent'].map(([k,label,value])=>btn('chatPrompt',label,k,'chat-starter','data-prompt="'+esc(value)+'"')).join('');
  const welcome=`<div class="chat-welcome"><div class="chat-emblem">${team?'<span class="chat-avatar-stack">'+faces+'</span>':person?avatar(person):icon('messages-square')}</div><h2>${esc(team?team.name+' ile çalış':person?person.name+' ile konuş':'Bir sohbet seç')}</h2><p>${team?'Görevi ekibe ver, ilerlemeyi ve devirleri yan panelden izle.':person?'Bir soru sor veya proje için görev ver.':'Soldan bir takım ya da ajan aç.'}</p>${target?'<div class="chat-starters">'+prompts+'</div>':''}</div>`;
  const modeCards='<div class="chat-mode-cards">'+(s.agents.some(a=>a.enabled)?btn('channel','<b>Bireysel</b><small>Bir ajanla doğrudan çalış</small>','message-square',!team?'active':'',idAttr((person||s.agents.find(a=>a.enabled)).id)):'')+(s.teams.length?btn('channel','<b>Ekip</b><small>Lider görevleri ekibe dağıtır</small>','users',team?'active':'',idAttr(team?.id||s.teams[0].id)):'')+'</div>';
  const recipients=[...s.teams.map(t=>({id:t.id,name:t.name,label:'Ekip · '+t.members.length+' üye'})),...(team?members:s.agents).filter(a=>a.enabled).map(a=>({...a,label:'Bireysel · '+registry[a.engine].name}))];
  const picker='<details class="chat-recipient"><summary aria-label="Alıcı seç">'+icon('at-sign')+' '+esc(name)+'</summary><div class="chat-recipient-pop"><input id="recipientSearch" placeholder="Alıcı ara" aria-label="Alıcı ara"><div class="chat-recipient-list">'+recipients.map(a=>btn('channel',(a.engine?avatar(a):icon('users'))+'<span><b>'+esc(a.name)+'</b><small>'+esc(a.label)+'</small></span>','','listbtn','data-recipient="'+esc(a.name)+'" '+idAttr(a.id))).join('')+'</div></div></details>';
  const history=messages.map(m=>{
    const a=s.agents.find(a=>a.id===m.who),own=m.who==='user';
    return `<article class="conversation-message ${own?'is-user':''}"><div class="message-avatar">${a?avatar(a):icon(own?'user-round':'message-circle')}</div><div class="message-content"><div class="message-meta"><strong>${esc(own?'Sen':a?.name||'Katman')}</strong><time>${stamp(m.time)}</time></div><div class="message-text">${esc(describe(own&&s.tasks.some(t=>t.id===m.task&&m.text===t.title+'\n'+t.description&&t.description.startsWith(t.title))?s.tasks.find(t=>t.id===m.task).description:m.text))}</div>${own?'':'<div class="reply-tools">'+btn('replyCopy','Kopyala','copy','mini',idAttr(m.id))+btn('replyMemory','Havuza ekle','brain','mini',idAttr(m.id))+'</div>'}${own?messageContext(s.tasks.find(t=>t.id===m.task)):''}</div></article>`;
  }).join('');
  const teamLabel=team?`<span class="channel-team">${icon('users-round')}</span><div><h2>${esc(name)}</h2><small>${members.length} üye${leader?' · Lider '+esc(leader.name):''}</small></div>`:person?identity(s,person):esc(name);
  const model=person?registry[person.engine].name+' · '+(person.model||'Varsayılan model'):'Ekip motorları';
  const permissions=[['','Profil izinleri','Ajanların kayıtlı çalışma yetkilerini kullan'],['read','Salt okunur','Dosyaları incele, değişiklik yapma'],['write','Düzenlemelere izin ver','Motorun proje yazma modunu kullan'],['full','Oto onay · Tam erişim','Motor destekliyorsa izin istemlerini atla. Ajanın soruları yine sana gelir.']];
  const approval='<details class="composer-permissions"><summary>'+icon('shield-check')+' '+esc(permissions.find(([v])=>v===(settings.approval||''))[1])+'</summary><div class="permission-pop"><b>Bu görevde çalışma izni</b>'+permissions.map(([key,title,detail])=>'<label><input type="radio" name="approval" value="'+key+'" '+((settings.approval||'')===key?'checked':'')+'><span><strong>'+title+'</strong><small>'+detail+'</small></span></label>').join('')+'</div></details>';
  const handoff=team?'<label class="composer-handoff"><input type="checkbox" name="autoHandoff" '+(settings.autoHandoff!==false?'checked':'')+'>Oto devir</label><label class="composer-handoff" title="Kritik olmayan soruları lider yanıtlar; kritik olanlar sana gelir"><input type="checkbox" name="autoApprove" '+(settings.autoApprove?'checked':'')+'>Oto onay</label>':'';
  return `<div class="conversation-space"><div class="chats conversation-grid">
    <aside class="panel chat-directory" aria-label="Sohbet listesi"><header><h2>Konuşmalar</h2></header>
      ${group('Takımlar',teams)}${team?group('Takım üyeleri',members.map(agentLink).join('')):''}${group(team?'Diğer ajanlar':'Ajanlar',s.agents.filter(a=>!team||!team.members.includes(a.id)).map(agentLink).join(''))}
    </aside>
    <section class="panel chat-main" aria-label="Aktif sohbet">
      <header class="chat-header"><div class="chat-header-identity row">${teamLabel}</div><div class="chat-header-actions">${btn('sessions',esc(s.sessions.find(v=>v.id===session&&v.target===target)?.name||'Genel sohbet'),'messages-square','mini')}${btn('sessionUsage',(overBudget(s)?'⚠ ':'')+totals(s).tokens+' token · '+(totals(s).price==='Bildirilmiyor'?'$ —':totals(s).price),'gauge','mini','title="Maliyet ve kullanım"')}${running?btn('stop','Durdur','square','mini danger',idAttr(running.id)):''}${btn('chatPanel','','panel-right','icon-btn chat-panel-toggle','title="Çalışma ayrıntıları" aria-label="Çalışma ayrıntıları" aria-controls="chatInspector" aria-expanded="false"')}${btn('chatRecords','', 'notebook-text','icon-btn','title="Kararlar ve raporlar" aria-label="Kararlar ve raporlar"')}</div></header>
      <div class="chat-log conversation-log" id="chatLog" aria-label="Mesaj geçmişi"><div class="conversation-thread">${history||modeCards+welcome}${s.reports.some(r=>r.memoryPending)?btn('memoryInbox','Hafızaya eklensin mi? Önerileri incele','brain','chat-question'):''}${Object.entries(s.busy).map(([id,b])=>'<div class="mem-live" role="status">'+icon('activity')+' '+esc(s.agents.find(a=>a.id===id)?.name)+' · '+esc(b.activity||b.stage)+'</div>').join('')}${pendingPlan?btn('plan','Plan onayını bekliyor · '+esc(pendingPlan.title)+' · '+pendingPlan.jobs.length+' iş','list-checks','chat-question',idAttr(pendingPlan.id)):''}${question?btn('answer',esc(question.title),'reply','chat-question',idAttr(question.id)):''}${issue?'<div class="work-error" role="status">'+esc(issue)+'</div>':''}</div></div>
      <form class="ctx-composer conversation-composer" id="composer"><div class="conversation-editor"><div class="composer-scope">${picker}<span title="${esc(s.project)}">${icon('folder-open')} ${esc(s.projects?.find(p=>p.folder===s.project)?.name||s.project.split(/[\\/]/).at(-1))}</span></div>
        <textarea id="chatInput" data-target="${esc(target)}" placeholder="${team?(settings.autoHandoff!==false?'Ekibe yaz · Lider yönlendirir':'Takım liderine yaz'):esc(name)+' için mesaj yaz…'}" aria-label="Mesaj" required rows="2">${esc(draft||'')}</textarea>
        <div class="conversation-toolbar"><div id="chatContext" class="ctx-context"></div><div class="conversation-controls">${approval}${handoff}${btn('notebook','','notebook-pen','icon-btn','aria-label="Not defteri"')}${btn('chatSettings',esc(model),'sliders-horizontal','chat-model','title="Motor, model ve araç ayarları"')}<button type="submit" class="primary conversation-send" ${running||!target?'disabled':''}>${icon('send')}<span>Gönder</span></button></div></div>
      </div><small class="conversation-key"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> ile gönder</small></form>
    </section>
    <aside id="chatInspector" class="panel chat-inspector" aria-label="Çalışma ayrıntıları"><header><h2>${team?'Ekip durumu':'Ajan durumu'}</h2><span class="chat-status"><i class="dot ${active?'warm':'off'}"></i>${active?active+' çalışıyor':'Çalışma yok'}</span></header>${viewToggle()}<div id="ctxRoster">${roster(s,target)}</div><div id="ctxTrace">${trace(s,target)}</div><div id="ctxDiff">${liveDiff(s,active)}</div></aside>
  </div></div>`;
}

