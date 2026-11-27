import {$,esc,btn,icon,label} from './shared.js';
import {modal} from './forms.js';

const api=(op,p)=>window.katman.do(op,p);
const expanded=new Set();
let logTimer;
let opFilter='all';
let opQuery='';

function opMeta(o){
  const text=`${o?.name||''} ${o?.command||''}`.toLocaleLowerCase('tr');
  if(/\b(test|spec|vitest|jest|pytest|check|lint|typecheck|verify|smoke)\b/.test(text))
    return {icon:'flask-conical',tag:'Doğrulama',tone:'test'};
  if(/\b(build|package|dist|bundle|compile|release|export|installer)\b/.test(text))
    return {icon:'package',tag:'Derleme',tone:'build'};
  if(/\b(docker|compose|db|migrate|seed|redis|postgres|service)\b/.test(text))
    return {icon:'layers',tag:'Servis',tone:'service'};
  if(/\b(start|dev|serve|sunucu|server|watch|preview|runserver|up)\b/.test(text))
    return {icon:'rocket',tag:'Başlatma',tone:'launch'};
  return {icon:'terminal',tag:'Komut',tone:'cmd'};
}

async function copyToClipboard(text,trigger){
  try{
    if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(text);
    else{
      const ta=document.createElement('textarea');
      ta.value=text;ta.style.position='fixed';ta.style.opacity='0';
      document.body.append(ta);ta.select();document.execCommand('copy');ta.remove();
    }
    if(trigger){
      trigger.classList.add('is-copied');
      const prev=trigger.dataset.prevHtml||trigger.innerHTML;
      trigger.dataset.prevHtml=prev;
      const span=trigger.querySelector('span');
      trigger.innerHTML=icon('check')+(span?'<span>Kopyalandı</span>':'');
      clearTimeout(trigger._copyTimer);
      trigger._copyTimer=setTimeout(()=>{
        if(!trigger.isConnected)return;
        trigger.classList.remove('is-copied');
        trigger.innerHTML=prev;
      },1400);
    }
  }catch{}
}

function applyOpsFilter(){
  const grid=$('#opsGrid');
  if(!grid)return;
  const q=opQuery.trim().toLocaleLowerCase('tr');
  let visible=0;
  for(const card of grid.querySelectorAll('.operation-card')){
    const state=card.dataset.opState||'idle';
    const hay=card.dataset.opSearch||'';
    const matchTab=opFilter==='all'||(opFilter==='live'&&state==='live')||(opFilter==='ran'&&(state==='live'||state==='ran'));
    const matchQuery=!q||hay.includes(q);
    const show=matchTab&&matchQuery;
    card.hidden=!show;
    if(show)visible++;
  }
  const emptyBox=$('#opsFilterEmpty');
  if(emptyBox)emptyBox.hidden=visible>0;
}

export function expandOperation(id){
  if(!id)return;
  expanded.add(id);
  const det=document.querySelector(`[data-op-details="${CSS.escape(id)}"]`);
  if(det&&!det.open)det.open=true;
  refreshOperationLogs();
}

export function refreshOperationLogs(){
  if(logTimer)return;
  logTimer=setTimeout(()=>{
    logTimer=null;
    for(const pre of document.querySelectorAll('[data-op-details][open] [data-op-log]')){
      const follow=pre.scrollHeight-pre.scrollTop-pre.clientHeight<80;
      void api('operationOutput',{id:pre.dataset.opLog}).then(output=>{
        if(pre.isConnected){
          pre.textContent=output||'Çıktı bekleniyor…';
          if(follow)pre.scrollTop=pre.scrollHeight;
        }
      }).catch(()=>{});
    }
  },100);
}

export function projectPage(s,ops){
  const current=s.projects.find(p=>p.folder===s.project);
  const button=(action,text,k,id,cl='mini')=>btn(action,text,k,cl,'data-id="'+esc(id)+'"');

  if(!ops){
    const bar=`<div class="page-bar"><div class="page-bar-left"><span class="page-pill">${icon('folder-open')}${s.projects.length} kayıtlı proje</span></div><div class="page-bar-right">${btn('projectEdit','Proje ekle','plus','primary')}</div></div>`;
    $('#main').innerHTML=bar+'<div class="grid-cards">'+s.projects.map(p=>'<article class="panel card'+(p.folder===s.project?' is-current-proj':'')+'"><div class="cardtop"><div class="square">'+icon('folder')+'</div><div class="grow"><h2>'+esc(p.name)+'</h2></div>'+(p.folder===s.project?'<span class="badge tint">Açık</span>':'')+'</div>'+(p.description?'<p class="info-text">'+esc(p.description)+'</p>':'')+'<p class="code">'+esc(p.folder)+'</p><div class="cardfoot">'+(p.folder===s.project?'<span class="badge tint">Aktif çalışma alanı</span>':button('projectOpen','Aç','folder-open',p.id,'mini primary'))+'<div class="row">'+button('projectEdit','Düzenle','pencil',p.id)+button('projectRemove','','trash-2',p.id,'icon-btn danger')+'</div></div></article>').join('')+'</div>';
    return;
  }

  const wasSearchFocused=document.activeElement?.id==='opsSearch';
  const selStart=wasSearchFocused?document.activeElement.selectionStart:null;
  const selEnd=wasSearchFocused?document.activeElement.selectionEnd:null;

  const list=current?.operations||[];
  const termOf=o=>s.terminals.find(x=>x.id==='op-'+o.id);
  const liveOps=list.filter(o=>{const t=termOf(o);return t&&!t.closed});
  const ranOps=list.filter(o=>Boolean(termOf(o)));
  const errOps=list.filter(o=>{const t=termOf(o);return t&&t.closed&&t.exitCode!==0&&t.exitCode!=null});

  if(opFilter==='live'&&!liveOps.length)opFilter='all';
  if(opFilter==='ran'&&!ranOps.length)opFilter='all';

  const statusPill=liveOps.length
    ?`<span class="page-pill is-live"><i class="dot"></i>${liveOps.length} çalışıyor</span>`
    :(list.length?`<span class="page-pill ops-pill-ready"><i class="dot"></i>Hazır</span>`:'');
  const errPill=errOps.length
    ?`<span class="page-pill ops-pill-err">${icon('circle-alert')}${errOps.length} hata</span>`
    :'';

  const filterBar=ranOps.length
    ?`<div class="page-seg ops-seg" role="group" aria-label="İşlem filtresi">
        <button type="button" data-op-filter="all" aria-pressed="${opFilter==='all'}">Tümü <em>${list.length}</em></button>
        ${liveOps.length?`<button type="button" data-op-filter="live" aria-pressed="${opFilter==='live'}">Çalışıyor <em>${liveOps.length}</em></button>`:''}
        <button type="button" data-op-filter="ran" aria-pressed="${opFilter==='ran'}">Çıktılı <em>${ranOps.length}</em></button>
      </div>`
    :'';

  const searchBox=list.length
    ?`<label class="page-search ops-search">${icon('search')}<input id="opsSearch" type="search" value="${esc(opQuery)}" placeholder="İşlem veya komut ara…" autocomplete="off" aria-label="İşlem ara"></label>`
    :'';

  const stopAllBtn=liveOps.length>1
    ?`<button type="button" class="mini ops-stop-all" data-op-stop-all>${icon('square')}Tümünü durdur</button>`
    :'';

  const header=`<section class="ops-header">
    <div class="ops-header-main">
      <div class="ops-workspace-badge">
        <span class="ops-workspace-ico">${icon('terminal')}</span>
        <div class="ops-workspace-copy">
          <div class="ops-workspace-title">
            <strong>${esc(current?.name||'Aktif proje')}</strong>
            <span class="page-pill ops-count-pill">${list.length} işlem</span>
            ${statusPill}${errPill}
          </div>
          ${current?.folder?`<small class="mono ops-workspace-path" title="${esc(current.folder)}">${esc(current.folder)}</small>`:''}
        </div>
      </div>
      <div class="ops-header-controls">
        ${searchBox}
        ${filterBar}
        ${stopAllBtn}
        ${button('projectEdit','İşlemleri düzenle','settings-2',current?.id,'primary ops-edit-cta')}
      </div>
    </div>
  </section>`;

  const cardsHtml=list.length
    ?`<div id="opsGrid" class="ops-grid">${list.map(o=>{
        const t=termOf(o);
        const live=Boolean(t&&!t.closed);
        const isOk=Boolean(t&&!live&&t.exitCode===0);
        const isErr=Boolean(t&&!live&&!isOk);
        const isOpen=Boolean(t&&expanded.has(o.id));
        const meta=opMeta(o);
        const stateKey=live?'live':t?'ran':'idle';
        const stateCls=live?' is-live':isOk?' is-ok':isErr?' is-err':'';
        const badgeHtml=live
          ?`<span class="badge tint op-status is-live"><i class="dot"></i>Çalışıyor</span>`
          :isOk
            ?`<span class="badge op-status is-ok">${icon('circle-check')}Tamamlandı</span>`
            :isErr
              ?`<span class="badge op-status is-err">${icon('circle-alert')}Kapalı · ${esc(t.exitCode??'—')}</span>`
              :`<span class="badge op-status is-idle">Hazır</span>`;

        const actionsHtml=(live
          ?button('opStop','Durdur','square',o.id,'mini op-btn-stop')+button('opRestart','Yeniden başlat','rotate-cw',o.id,'mini op-btn-ghost')
          :button('opStart','Çalıştır','play',o.id,'mini op-btn-run'))
          +(t?button('opTerm','Terminal','terminal',o.id,'mini op-btn-term'):'');

        const detailsHtml=t
          ?`<details class="op-details" data-op-details="${esc(o.id)}" ${isOpen?'open':''}>
              <summary class="op-details-sum">
                <span class="op-sum-left">${icon('chevron-right')}${icon('terminal')}<span>Terminal çıktısı</span>${live?'<span class="op-live-stream"><i class="dot"></i>Canlı</span>':''}</span>
                <span class="op-sum-right"><button type="button" class="op-log-copy" data-op-log-copy="${esc(o.id)}" title="Çıktıyı kopyala">${icon('copy')}<span>Kopyala</span></button></span>
              </summary>
              <pre class="operation-log" data-op-log="${esc(o.id)}"></pre>
            </details>`
          :'';

        return `<section class="panel operation-card is-tone-${meta.tone}${stateCls}${isOpen?' is-expanded':''}" data-op-id="${esc(o.id)}" data-op-state="${stateKey}" data-op-search="${esc((o.name+' '+o.command).toLocaleLowerCase('tr'))}">
          <div class="op-card-head">
            <div class="op-card-id">
              <span class="op-icon-tile">${icon(meta.icon)}</span>
              <div class="op-title-block">
                <div class="op-title-line">
                  <h2>${esc(o.name)}</h2>
                  <span class="op-cat-tag">${meta.tag}</span>
                  ${badgeHtml}
                </div>
              </div>
            </div>
            <div class="op-card-actions row">${actionsHtml}</div>
          </div>
          <div class="op-cmd-well">
            <span class="op-cmd-prompt" aria-hidden="true">$</span>
            <code class="mono op-cmd-code" title="${esc(o.command)}">${esc(o.command)}</code>
            <button type="button" class="op-copy-btn" data-op-copy="${esc(o.command)}" title="Komutu kopyala" aria-label="Komutu kopyala">${icon('copy')}</button>
          </div>
          ${detailsHtml}
        </section>`;
      }).join('')}</div>
      <div id="opsFilterEmpty" class="ops-filter-empty" hidden>
        ${icon('search')}
        <div><strong>Eşleşen işlem bulunamadı</strong><small>Arama metnini temizle veya filtreyi Tümü olarak değiştir.</small></div>
        <button type="button" class="mini" data-op-clear-filter>Filtreyi sıfırla</button>
      </div>`
    :`<section class="ops-empty-hero">
        <span class="ops-empty-emblem">${icon('terminal')}</span>
        <h2>Henüz işlem eklenmedi</h2>
        <p>Projedeki <code>package.json</code>, VS Code veya Docker komutlarını otomatik algıla ya da kendi kabuk komutlarını tanımla.</p>
        <div class="ops-empty-actions">${button('projectEdit','İşlemleri düzenle','settings-2',current?.id,'primary')}</div>
      </section>`;

  $('#main').innerHTML=header+cardsHtml;

  for(const details of document.querySelectorAll('[data-op-details]')){
    details.ontoggle=()=>{
      const card=details.closest('.operation-card');
      card?.classList.toggle('is-expanded',details.open);
      if(details.open){
        expanded.add(details.dataset.opDetails);
        refreshOperationLogs();
      }else{
        expanded.delete(details.dataset.opDetails);
      }
    };
  }

  const searchInput=$('#opsSearch');
  if(searchInput){
    searchInput.oninput=e=>{opQuery=e.target.value;applyOpsFilter()};
    if(wasSearchFocused){
      searchInput.focus();
      if(selStart!=null&&selEnd!=null)searchInput.setSelectionRange(selStart,selEnd);
    }
  }

  for(const b of document.querySelectorAll('[data-op-filter]')){
    b.onclick=()=>{
      opFilter=b.dataset.opFilter||'all';
      for(const x of document.querySelectorAll('[data-op-filter]'))x.setAttribute('aria-pressed',String(x===b));
      applyOpsFilter();
    };
  }

  const clearBtn=document.querySelector('[data-op-clear-filter]');
  if(clearBtn)clearBtn.onclick=()=>{
    opFilter='all';opQuery='';
    if(searchInput)searchInput.value='';
    for(const x of document.querySelectorAll('[data-op-filter]'))x.setAttribute('aria-pressed',String(x.dataset.opFilter==='all'));
    applyOpsFilter();
  };

  for(const b of document.querySelectorAll('[data-op-copy]')){
    b.onclick=()=>copyToClipboard(b.dataset.opCopy||'',b);
  }

  for(const b of document.querySelectorAll('[data-op-log-copy]')){
    b.onclick=e=>{
      e.preventDefault();e.stopPropagation();
      const pre=document.querySelector('[data-op-log="'+CSS.escape(b.dataset.opLogCopy||'')+'"]');
      copyToClipboard(pre?.textContent||'',b);
    };
  }

  const stopAll=document.querySelector('[data-op-stop-all]');
  if(stopAll){
    stopAll.onclick=async()=>{
      stopAll.disabled=true;
      try{
        for(const o of liveOps)await api('operation',{id:o.id,mode:'stop'});
        const st=await api('state');
        projectPage(st,true);
      }finally{
        if(stopAll.isConnected)stopAll.disabled=false;
      }
    };
  }

  applyOpsFilter();
  refreshOperationLogs();
}

export async function projectAction(action,id,s,openTerm,apply){
  const p=s.projects.find(x=>x.id===id);
  if(action==='projectOpen'){apply(await api('openProject',{id}));return}
  if(action==='projectRemove'){
    modal(
      'Projeyi listeden kaldır',
      `<div class="proj-remove-box"><span class="proj-remove-ico">${icon('trash-2')}</span><div><strong>${esc(p.name)}</strong><p>Proje listesinden kaldırılacak. Klasör ve ofis kayıtları diskte güvenle saklanır.</p></div></div>`,
      btn('close','Vazgeç','','proj-cancel-btn')+'<button type="submit" class="danger">'+icon('trash-2')+'Kaldır</button>',
      async()=>apply(await api('removeProject',{id})),
      {glyph:'trash-2'}
    );
    return;
  }
  if(action.startsWith('op')){
    if(action==='opTerm'){openTerm('op-'+id);return}
    if(action!=='opStop')expanded.add(id);
    await api('operation',{id,mode:action==='opStop'?'stop':action==='opRestart'?'restart':'start'});
    apply(await api('state'));
    return;
  }

  const isCurrent=Boolean(p&&p.folder===s.project);
  const liveOpIds=new Set(
    (s.terminals||[])
      .filter(t=>!t.closed&&String(t.id||'').startsWith('op-'))
      .map(t=>String(t.id).slice(3))
  );
  const ops=structuredClone(p?.operations||[]);
  let suggestions=[];

  const updateCounters=()=>{
    const badge=$('#opCountBadge');
    if(badge)badge.textContent=ops.length+' komut';
    const foot=$('#opFootSummary');
    if(foot){
      const liveCount=ops.filter(o=>o.id&&liveOpIds.has(o.id)).length;
      foot.textContent=ops.length
        ?(ops.length+' işlem tanımlı'+(liveCount?' · '+liveCount+' aktif çalışıyor':''))
        :'Henüz işlem tanımlanmadı';
    }
    const cols=$('#opCols');
    if(cols)cols.hidden=ops.length===0;
  };

  const opsHtml=(focusLast=false)=>{
    const box=$('#opRows');
    if(!box)return;
    box.replaceChildren();
    if(!ops.length){
      const emptyEl=document.createElement('div');
      emptyEl.className='opedit-empty';
      emptyEl.innerHTML=`${icon('terminal')}<div><strong>Henüz komut eklenmedi</strong><small>Yukarıdaki Algıla ile projedeki scriptleri bul veya Komut ekle ile yeni satır aç.</small></div>`;
      box.append(emptyEl);
    }else{
      ops.forEach((o,i)=>{
        const isLive=Boolean(o.id&&liveOpIds.has(o.id));
        const row=document.createElement('div');
        row.className='opedit'+(isLive?' is-live':'');
        row.innerHTML=
          `<span class="opedit-idx">${String(i+1).padStart(2,'0')}</span>`+
          `<input aria-label="İşlem adı" placeholder="İşlem adı">`+
          `<div class="opedit-cmd-wrap"><span class="opedit-dollar" aria-hidden="true">$</span><input class="mono" aria-label="Komut" placeholder="npm run start">${isLive?'<span class="opedit-live-pill" title="Çalışıyor — değiştirmeden önce durdur"><i class="dot"></i>Canlı</span>':''}</div>`+
          `<div class="opedit-acts">`+
            `<button type="button" class="opedit-icon-btn" data-op-move="-1" aria-label="Yukarı taşı" title="Yukarı taşı" ${i===0?'disabled':''}>${icon('arrow-up')}</button>`+
            `<button type="button" class="opedit-icon-btn" data-op-move="1" aria-label="Aşağı taşı" title="Aşağı taşı" ${i===ops.length-1?'disabled':''}>${icon('arrow-down')}</button>`+
            `<button type="button" class="opedit-icon-btn is-del" data-op-remove aria-label="Çıkar" title="Çıkar">${icon('trash-2')}</button>`+
          `</div>`;
        const [n,c]=row.querySelectorAll('input');
        n.value=o.name||'';
        c.value=o.command||'';
        n.oninput=()=>o.name=n.value;
        c.oninput=()=>o.command=c.value;
        row.querySelector('[data-op-remove]').onclick=()=>{ops.splice(i,1);opsHtml()};
        for(const mv of row.querySelectorAll('[data-op-move]')){
          mv.onclick=()=>{
            const dir=Number(mv.dataset.opMove);
            const target=i+dir;
            if(target<0||target>=ops.length)return;
            [ops[i],ops[target]]=[ops[target],ops[i]];
            opsHtml();
          };
        }
        box.append(row);
      });
      if(focusLast){
        const lastInput=box.querySelector('.opedit:last-of-type input');
        lastInput?.focus();
      }
    }

    const sugBox=$('#suggestions');
    const remaining=suggestions.filter(v=>!ops.some(x=>x.command===v.command));
    if(sugBox){
      sugBox.replaceChildren();
      for(const o of remaining){
        const b=document.createElement('button');
        b.type='button';
        b.className='proj-suggest-pill';
        b.innerHTML=`<span class="proj-sug-plus">${icon('plus')}</span><span class="proj-sug-copy"><strong>${esc(o.name)}</strong><code class="mono">${esc(o.command)}</code></span><span class="proj-sug-src">${esc(o.source)}</span>`;
        b.onclick=()=>{ops.push({...o});opsHtml()};
        sugBox.append(b);
      }
    }
    const info=$('#scanInfo');
    if(info&&suggestions.length){
      info.textContent=remaining.length
        ?`${suggestions.length} komut algılandı · eklemek için aşağıdan seç (${remaining.length} yeni)`
        :`${suggestions.length} komut algılandı · hepsi listede`;
    }
    updateCounters();
  };

  const scan=async()=>{
    const detectBtn=$('#form [data-action="detectProjectOps"]');
    const info=$('#scanInfo');
    if(detectBtn)detectBtn.disabled=true;
    if(info)info.textContent='Proje klasörü taranıyor…';
    try{
      suggestions=await api('detectOps',{folder:$('#pFolder').value});
      opsHtml();
      if(info&&!suggestions.length){
        info.textContent='Bu klasörde otomatik algılanan komut bulunamadı.';
      }
    }catch(e){
      if(info)info.textContent=e.message;
    }finally{
      if(detectBtn&&detectBtn.isConnected)detectBtn.disabled=false;
    }
  };

  const body=`<div class="proj-edit-shell">
    <section class="proj-edit-card">
      <div class="proj-card-head">
        <div class="proj-card-title">
          <span class="proj-card-ico">${icon('folder-open')}</span>
          <div>
            <div class="proj-title-line">
              <h3>Proje bilgileri</h3>
              ${isCurrent?'<span class="proj-active-pill"><i class="dot"></i>Aktif çalışma alanı</span>':''}
            </div>
            <small>Çalışma alanının adı, klasör yolu ve kısa özeti</small>
          </div>
        </div>
      </div>
      <div class="proj-identity-grid">
        ${label('Proje adı','<input name="name" required autofocus maxlength="80" placeholder="örn. Katman Stüdyo" value="'+esc(p?.name)+'">')}
        <div class="field proj-folder-field">
          <span>Proje klasörü</span>
          <div class="proj-folder-bar">
            <span class="proj-folder-ico">${icon('folder')}</span>
            <input name="folder" id="pFolder" class="mono" readonly required placeholder="Klasör seçilmedi" value="${esc(p?.folder)}">
            ${btn('pickProjectFolder','Klasör seç','folder-open','mini proj-pick-btn')}
          </div>
        </div>
      </div>
      ${label('Kısa açıklama <small>isteğe bağlı</small>','<textarea name="description" rows="2" placeholder="Bu projenin kapsamını veya ajan takımının odak noktasını yaz…">'+esc(p?.description)+'</textarea>')}
    </section>

    <section class="proj-edit-card proj-ops-card">
      <div class="proj-card-head">
        <div class="proj-card-title">
          <span class="proj-card-ico is-ops">${icon('terminal')}</span>
          <div>
            <div class="proj-title-line">
              <h3>İşlemler</h3>
              <span class="proj-ops-count" id="opCountBadge">0 komut</span>
            </div>
            <small>İşlemler sayfasından tek tıkla başlatabileceğin geliştirme, test ve derleme komutları</small>
          </div>
        </div>
        <div class="proj-ops-tools">
          ${btn('detectProjectOps','Algıla','scan','mini proj-detect-btn')}
          ${btn('addProjectOp','Komut ekle','plus','mini proj-add-btn')}
        </div>
      </div>
      <div class="opedit-cols" id="opCols">
        <span>#</span>
        <span>İşlem adı</span>
        <span>Çalıştırılacak komut</span>
        <span></span>
      </div>
      <div id="opRows" class="opedit-list"></div>
      <div class="proj-suggest-area">
        <small id="scanInfo" class="proj-scan-info"></small>
        <div id="suggestions" class="proj-suggestions"></div>
      </div>
    </section>
  </div>`;

  const foot=`<div class="proj-foot-hint">${icon('terminal')}<span id="opFootSummary"></span></div>${btn('close','Vazgeç','','proj-cancel-btn')}<button type="submit" class="primary">${icon('check')}Kaydet</button>`;

  modal(
    p?'Projeyi düzenle':'Proje ekle',
    body,
    foot,
    async f=>apply(await api('saveProject',{id,...Object.fromEntries(f),operations:ops})),
    {kind:'project-edit',glyph:p?'sliders-horizontal':'folder-open'}
  );

  opsHtml();
  $('#form [data-action="pickProjectFolder"]').onclick=async()=>{
    const dir=await api('pickFolder');
    if(dir){
      $('#pFolder').value=dir;
      if(!$('#form [name="name"]').value)$('#form [name="name"]').value=dir.split(/[\\/]/).pop();
      await scan();
    }
  };
  $('#form [data-action="detectProjectOps"]').onclick=scan;
  $('#form [data-action="addProjectOp"]').onclick=()=>{ops.push({name:'',command:''});opsHtml(true)};
}
