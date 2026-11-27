// Sol panel: Ferah birleşik oturum listesi (Normal CLI + Bireysel + Ekip), Yeni (+) oturum türü seçici, arama-filtre ve satır içi yönetim.
import {esc,icon,btn,stamp,avatar,mark,registry,teamOf,memberDisplay} from './shared.js';
import {visibleRows,groupVisibleRows,unreadOf,NORMAL_TARGET} from './session-list.js';
import {quotaDockHtml} from './quota-dock.js';

const FILTER_LABELS={all:'Tümü',active:'Aktif',done:'Biten'};
const STATUS_LABELS={running:'Çalışıyor',question:'Soru',approval:'Onay bekliyor',done:'Bitti',error:'Hata',idle:''};
const BADGE_LABELS={question:'Soru',approval:'Onay',done:'Bitti',error:'Hata'};

const rowAttrs=row=>`data-target="${esc(row.target)}" data-session="${esc(row.id)}"`;

function newPicker(s,mode,subMode=''){
  const activeSub=subMode==='team'||subMode==='individual'?subMode:(mode==='team'?'team':'individual');
  const soloAgents=s.agents.filter(a=>a.enabled!==false&&!teamOf(s,a.id));
  const teamList=s.teams||[];
  const defaultEngine=s.normalChatDefaults?.engine||Object.keys(registry).find(k=>s.engines?.[k]?.installed)||'claude';
  const defaultProviderName=registry[defaultEngine]?.name||defaultEngine;

  const agentItems=soloAgents.map(a=>{
    const disp=memberDisplay(s,a);
    return btn('newSession',avatar(a)+'<span class="new-item-copy"><b>'+esc(a.name)+'</b><small>'+esc(disp.roleTitle+' · '+(registry[a.engine]?.name||a.engine))+'</small></span>','','listbtn','data-target="'+esc(a.id)+'"');
  }).join('');
  const teamItems=teamList.map(t=>btn('newSession','<span class="session-team-ico is-mini">'+icon('users')+'</span><span class="new-item-copy"><b>'+esc(t.name)+'</b><small>'+t.members.length+' üye</small></span>','','listbtn','data-target="'+esc(t.id)+'"')).join('');

  return `<details class="session-new"><summary class="primary mini" aria-label="Yeni sohbet oluştur">${icon('plus')}Yeni</summary>
    <div class="session-new-menu is-type-picker" role="menu">
      <div class="pop-head"><span>Yeni oturum türü</span></div>
      <button type="button" class="new-type-card is-normal" data-action="newNormalChat" role="menuitem">
        <span class="new-type-ico">${icon('terminal')}</span>
        <span class="new-type-copy">
          <strong>Normal Sohbet</strong>
          <small>Ajansız, bağımsız CLI oturumu · ${esc(defaultProviderName)}</small>
        </span>
        <span class="new-type-arrow">${icon('arrow-right')}</span>
      </button>
      <div class="new-type-divider"><span>Ajan / Takım</span></div>
      <div class="new-agent-section">
        <div class="new-subtabs" role="tablist" aria-label="Ajan veya takım seç">
          <button type="button" role="tab" class="new-subtab${activeSub==='individual'?' active':''}" data-new-sub="individual" aria-selected="${activeSub==='individual'}">${icon('user')}Bireysel <small>${soloAgents.length}</small></button>
          <button type="button" role="tab" class="new-subtab${activeSub==='team'?' active':''}" data-new-sub="team" aria-selected="${activeSub==='team'}">${icon('users')}Ekip <small>${teamList.length}</small></button>
        </div>
        <div class="new-sublist" data-sub-panel="individual"${activeSub==='individual'?'':' hidden'}>
          ${agentItems||'<div class="new-sub-empty"><small>Bağımsız ajan yok. Takımda olmayan bir ajan oluştur.</small>'+btn('agent','Bağımsız ajan oluştur','user-plus','mini subtle')+'</div>'}
        </div>
        <div class="new-sublist" data-sub-panel="team"${activeSub==='team'?'':' hidden'}>
          ${teamItems||'<div class="new-sub-empty"><small>Henüz takım yok.</small>'+btn('roomAdd','Takım kur','users','mini subtle')+'</div>'}
        </div>
      </div>
    </div>
  </details>`;
}

function rowActions(row,ui){
  const isNormal=row.target===NORMAL_TARGET;
  const isRunning=row.status==='running';
  if(ui.confirming===row.key)return `<span class="session-confirm"><small>${isNormal||row.id?'Silinsin mi?':'Temizlensin mi?'}</small>${btn('sessionDelete','Evet','','mini danger',rowAttrs(row))}${btn('sessionCancel','Vazgeç','','mini')}</span>`;
  return `<span class="session-actions">${btn('sessionGroupMove','','folder','icon-btn',rowAttrs(row)+' title="Gruba taşı" aria-label="Gruba taşı"')}${btn('sessionPin','',row.pinned?'pin-off':'pin','icon-btn',rowAttrs(row)+` title="${row.pinned?'Sabitlemeyi kaldır':'Sabitle'}" aria-label="${row.pinned?'Sabitlemeyi kaldır':'Sabitle'}"`)}${btn('sessionRename','','pencil','icon-btn',rowAttrs(row)+' title="Yeniden adlandır" aria-label="Yeniden adlandır"')}${btn('sessionAskDelete','','trash-2','icon-btn session-del-btn',rowAttrs(row)+` data-running="${isRunning?'1':'0'}" title="${isRunning?'Ajanı durdur ve oturumu sil':(isNormal||row.id?'Oturumu sil':'Geçmişi temizle')}" aria-label="${isRunning?'Ajanı durdur ve oturumu sil':(isNormal||row.id?'Oturumu sil':'Geçmişi temizle')}"`)}</span>`;
}

function rowHtml(s,row,current,seen,ui){
  const unread=unreadOf(row,seen,current),active=row.key===current;
  const isNormal=row.target===NORMAL_TARGET;
  const isTeam=!isNormal&&(s.teams||[]).some(t=>t.id===row.target);
  const agent=!isNormal&&!isTeam?s.agents?.find(a=>a.id===row.target):null;
  const face=isNormal
    ?`<span class="session-normal-ico">${mark(row.engine||'claude')}</span>`
    :agent?avatar(agent):`<span class="session-team-ico">${icon('users')}</span>`;
  const typeTag=isNormal?'<span class="session-kind-tag is-cli">CLI</span>':isTeam?'<span class="session-kind-tag is-team">Ekip</span>':'';
  const targetLabel=agent?memberDisplay(s,agent).independentLabel:row.targetName;
  const meta=[targetLabel,row.updated?stamp(row.updated):'Henüz mesaj yok'].map(esc).join(' · ');
  const checked=ui.selectMode&&ui.selected?.has(row.key);
  const checkBox=ui.selectMode?`<label class="record-check session-row-check" title="Toplu işlem için seç"><input type="checkbox" class="session-bulk-cb" value="${esc(row.key)}" ${checked?'checked':''} aria-label="${esc(row.name)} seç"></label>`:'';
  const liveLine=row.status==='running'&&row.liveText
    ?`<span class="session-live-line" title="${esc(row.liveText)}"><i class="session-live-dot" aria-hidden="true"></i><span>${esc(row.liveText)}</span></span>`
    :'';
  const editing=ui.editing===row.key;
  const main=editing
    ?`<form class="session-rename" ${rowAttrs(row)}><input name="name" value="${esc(row.name)}" maxlength="80" aria-label="Oturum adı" required><button type="submit" class="mini primary">Kaydet</button></form>`
    :`<button type="button" class="session-open" data-action="openSession" ${rowAttrs(row)}${active?' aria-current="true"':''}><span class="session-avatar-wrap">${face}<span class="session-dot status-${row.status}" title="${esc(STATUS_LABELS[row.status])}"></span></span><span class="session-text"><strong>${row.pinned?icon('pin'):''}<span class="session-title-clip">${esc(row.name)}</span>${typeTag}</strong><small>${meta}</small>${liveLine}</span>${unread?`<span class="session-badge badge-${unread}">${BADGE_LABELS[unread]}</span>`:''}</button>`;
  return `<div class="session-row${active?' active':''}${checked?' is-selected':''}${isNormal?' is-normal-row':''}" role="listitem" data-session-key="${esc(row.key)}"${editing?'':' draggable="true"'}>${checkBox}${main}${editing||ui.selectMode?'':rowActions(row,ui)}</div>`;
}

function groupHtml(s,{group,rows},current,seen,ui,searching){
  const collapsed=!searching&&Boolean(group.collapsed);
  const hasRunning=rows.some(r=>r.status==='running');
  const body=collapsed
    ?''
    :`<div class="session-group-body">${rows.length?rows.map(row=>rowHtml(s,row,current,seen,ui)).join(''):'<p class="session-group-empty">Oturumu buraya sürükle</p>'}</div>`;
  return `<section class="session-group${collapsed?' is-collapsed':''}" data-group-id="${esc(group.id)}" aria-label="${esc(group.name)} grubu">
    <div class="session-group-head">
      <button type="button" class="session-group-toggle" data-action="sessionGroupToggle" data-group-id="${esc(group.id)}" aria-expanded="${!collapsed}">
        <span class="session-group-chev">${icon(collapsed?'chevron-right':'chevron-down')}</span>
        <span class="session-group-ico">${icon(collapsed?'folder':'folder-open')}</span>
        <span class="session-group-name">${esc(group.name)}</span>
        ${hasRunning?'<i class="session-dot status-running" title="Bu grupta çalışan oturum var"></i>':''}
        <span class="session-group-count">${rows.length}</span>
      </button>
      <span class="session-group-actions">
        ${btn('sessionGroupRename','','pencil','icon-btn',`data-group-id="${esc(group.id)}" title="Grubu yeniden adlandır" aria-label="Grubu yeniden adlandır"`)}
        ${btn('sessionGroupDelete','','trash-2','icon-btn session-del-btn',`data-group-id="${esc(group.id)}" title="Grubu sil (oturumlar korunur)" aria-label="Grubu sil"`)}
      </span>
    </div>
    ${body}
  </section>`;
}

export function sessionDirectory(s,{mode,rows,current,seen,ui}){
  const shown=visibleRows(rows,ui);
  const groups=Array.isArray(s.sessionGroups)?s.sessionGroups:[];
  const groupMap=s.sessionGroupMap&&typeof s.sessionGroupMap==='object'?s.sessionGroupMap:{};
  const searching=Boolean(String(ui.query||'').trim());
  const {grouped,ungrouped}=groupVisibleRows(shown,groups,groupMap,{searching});
  const empty=rows.length?'Aramaya uyan oturum yok.':'Henüz sohbet yok. “+ Yeni” ile Normal Sohbet, Bireysel ajan veya Ekip oturumu başlat.';
  const filters=Object.entries(FILTER_LABELS).map(([key,label])=>`<button type="button" data-action="sessionFilter" data-filter="${key}" class="chip${ui.filter===key?' active':''}" aria-pressed="${ui.filter===key}">${label}</button>`).join('');
  const selCount=ui.selected?shown.filter(r=>ui.selected.has(r.key)).length:0;
  const allSel=shown.length>0&&selCount===shown.length;
  const bulkTools=`<div class="session-dir-manage">
    <button type="button" class="session-manage-btn" data-action="sessionGroupCreate" title="Yeni oturum grubu oluştur">${icon('folder-plus')}</button>
    ${shown.length?`<button type="button" class="session-manage-btn${ui.selectMode?' active':''}" data-action="sessionToggleSelect" title="${ui.selectMode?'Seçim modunu kapat':'Çoklu seçimle yönet'}">${icon('check-square')}<span>${ui.selectMode?'Bitti':'Seç'}</span></button>
    <button type="button" class="session-manage-btn is-danger" data-action="sessionDeleteAll" title="Listelenen tüm oturumları sil">${icon('trash-2')}</button>`:''}
  </div>`;
  const bulkBar=ui.selectMode&&shown.length?`<div class="session-bulk-bar">
    <label class="record-select-all"><input type="checkbox" id="sessionSelectAll" ${allSel?'checked':''} aria-label="Tüm oturumları seç"><span>Tümü</span></label>
    <div class="session-bulk-acts">
      <button type="button" class="mini" data-action="sessionGroupMoveSelected" ${selCount?'':'disabled'}>${icon('folder')}Grupla</button>
      <button type="button" class="mini danger" data-action="sessionDeleteSelected" ${selCount?'':'disabled'}>${icon('trash-2')}Sil (${selCount})</button>
    </div>
  </div>`:'';
  let listBody='';
  if(groups.length){
    const groupsMarkup=grouped.map(item=>groupHtml(s,item,current,seen,ui,searching)).join('');
    const ungroupedRows=ungrouped.map(row=>rowHtml(s,row,current,seen,ui)).join('');
    const ungroupedSection=`<div class="session-ungrouped-zone" data-group-drop="">${ungroupedRows||(grouped.length?'<p class="session-ungrouped-hint">Gruptan çıkarmak için buraya sürükle</p>':'')}</div>`;
    listBody=(groupsMarkup||ungroupedRows)?(groupsMarkup+ungroupedSection):`<p class="session-empty">${empty}</p>`;
  } else {
    listBody=shown.map(row=>rowHtml(s,row,current,seen,ui)).join('')||`<p class="session-empty">${empty}</p>`;
  }
  return `<aside id="chatDirectory" class="panel chat-directory" aria-label="Sohbet listesi">
    <header class="session-head">
      <div class="session-tools"><div class="session-search-wrap">${icon('search')}<input id="sessionSearch" type="search" placeholder="Oturum ara…" aria-label="Oturum ara" value="${esc(ui.query)}"></div>${newPicker(s,mode,ui.newSub)}</div>
      <div class="session-filters" role="group" aria-label="Oturum filtresi">${filters}<span class="session-count-hint">${shown.length}</span>${bulkTools}</div>
      ${bulkBar}
    </header>
    <div class="session-list" role="list">${listBody}</div>
    <div id="dirQuotaDock" class="dir-quota-dock-host">${quotaDockHtml(s,{settingsOpen:!!ui.quotaSettingsOpen,refreshing:!!ui.quotaRefreshing})}</div>
  </aside>`;
}
