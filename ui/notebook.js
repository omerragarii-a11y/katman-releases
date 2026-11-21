import {esc,icon} from './shared.js';
import {forms,modal} from './forms.js';

const api=(op,p)=>window.katman.do(op,p);
export async function notebook(state){
  let notes=await api('notebook');
  let current=notes[0]||{kind:'text'},editor,revision=0;
  const selected=new Set();
  const dialog=document.querySelector('#modal');
  dialog.addEventListener('close',()=>{revision++;editor?.close()},{once:true});
  async function render(statusText=''){
    editor?.close();editor=null;
    const token=++revision;
    const validIds=new Set(notes.map(n=>n.id));
    for(const id of [...selected])if(!validIds.has(id))selected.delete(id);
    const allSel=notes.length>0&&notes.every(n=>selected.has(n.id));
    const someSel=notes.some(n=>selected.has(n.id))&&!allSel;
    const bulkBar=notes.length?`<div class="notebook-bulk-bar">
      <label class="record-select-all"><input type="checkbox" id="noteSelectAll" ${allSel?'checked':''} aria-label="Tüm notları seç"><span>Tümü (${notes.length})</span></label>
      <div class="notebook-bulk-acts">
        ${selected.size?`<button type="button" class="mini danger" data-delete-selected-notes title="Seçili notları sil">${icon('trash-2')}Sil (${selected.size})</button>`:''}
        <button type="button" class="mini subtle-danger" data-delete-all-notes title="Tüm notları sil">${icon('trash-2')}Tümünü sil</button>
      </div>
    </div>`:'';
    modal('Proje not defteri',`<div class="notebook-grid">
      <aside><div class="row"><button type="button" data-create="text">+ Not</button><button type="button" data-create="sketch">+ Çizim</button></div>
      ${bulkBar}
      <div class="notebook-pages">${notes.length?notes.map(n=>`<div class="notebook-page-row${selected.has(n.id)?' is-selected':''}">
        <label class="record-check" title="Toplu silme için seç"><input type="checkbox" class="note-cb" value="${esc(n.id)}" ${selected.has(n.id)?'checked':''} aria-label="${esc(n.title)} seç"></label>
        <button type="button" class="notebook-page-btn" data-note-id="${esc(n.id)}" aria-pressed="${n.id===current.id}">${n.kind==='sketch'?'Çizim':'Not'} · ${esc(n.title)}</button>
        <button type="button" class="icon-btn notebook-del-btn" data-delete-note="${esc(n.id)}" title="Notu sil" aria-label="Notu sil">${icon('trash-2')}</button>
      </div>`).join(''):'<small class="muted" style="padding:8px 4px">Henüz kayıtlı sayfa yok.</small>'}</div></aside>
      <section><input aria-label="Sayfa başlığı" name="noteTitle" maxlength="120" placeholder="Sayfa başlığı" value="${esc(current.title||'')}">
      ${current.kind==='sketch'?'<div id="sketchCanvas" class="sketch-canvas">Çizim alanı yükleniyor…</div>':'<textarea aria-label="Not metni" name="noteBody" maxlength="20000" placeholder="Notunu yaz…">'+esc(current.body||'')+'</textarea>'}</section></div>`,
      `<span id="noteStatus" role="status">${esc(statusText)}</span><button type="button" data-share="board">Kanban’a gönder</button><button type="button" data-share="agent">Ajana gönder</button><button type="button" data-share="team">Ekibe gönder</button><button type="button" data-save-note class="primary">Kaydet</button>`,null,{kind:'notebook',glyph:'notebook-pen'});
    const form=document.querySelector('#form');
    const value=()=>({project:state.project,id:current.id,kind:current.kind,title:form.elements.noteTitle.value,body:form.elements.noteBody?.value||'',scene:editor?JSON.stringify(editor.scene()):current.scene||''});
    const keep=()=>{const next=value();if(current.id){const i=notes.findIndex(n=>n.id===current.id);if(i>=0)notes[i]=next}return next};
    const selAll=form.querySelector('#noteSelectAll');
    if(selAll){
      selAll.indeterminate=someSel;
      selAll.onchange=()=>{keep();if(selAll.checked)notes.forEach(n=>selected.add(n.id));else selected.clear();render()};
    }
    form.querySelectorAll('.note-cb').forEach(cb=>{
      cb.onchange=()=>{keep();if(cb.checked)selected.add(cb.value);else selected.delete(cb.value);render()};
    });
    form.onclick=async e=>{
      const b=e.target.closest('button[data-create],button[data-note-id],button[data-save-note],button[data-share],button[data-delete-note],button[data-delete-selected-notes],button[data-delete-all-notes]');if(!b)return;
      b.disabled=true;
      try{
        if(b.dataset.deleteNote){
          const delId=b.dataset.deleteNote;
          notes=await api('deleteNote',{project:state.project,id:delId});
          selected.delete(delId);
          if(current.id===delId)current=notes[0]||{kind:'text'};
          return await render('Not silindi');
        }
        if(b.hasAttribute('data-delete-selected-notes')){
          const ids=[...selected];if(!ids.length)return;
          notes=await api('deleteNote',{project:state.project,ids});
          selected.clear();
          if(current.id&&!notes.some(n=>n.id===current.id))current=notes[0]||{kind:'text'};
          return await render(ids.length+' not silindi');
        }
        if(b.hasAttribute('data-delete-all-notes')){
          notes=await api('deleteNote',{project:state.project,all:true});
          selected.clear();
          current={kind:'text'};
          return await render('Tüm notlar silindi');
        }
        if(b.dataset.create||b.dataset.noteId){
          const next=keep();
          if(!next.id&&(next.title.trim()||next.body.trim()||JSON.parse(next.scene||'{}').elements?.length)){
            const saved=await api('saveNote',next);notes.unshift(saved);
          }else if(next.id)await api('saveNote',next);
          current=b.dataset.create?{kind:b.dataset.create}:notes.find(n=>n.id===b.dataset.noteId);
          return await render();
        }
        const draft=value();
        if(b.hasAttribute('data-save-note')){
          current=await api('saveNote',draft);
          const i=notes.findIndex(n=>n.id===current.id);if(i<0)notes.unshift(current);else notes[i]=current;
          return await render('Kaydedildi');
        }
        const png=editor?await editor.png():'';
        const files=png?[await api('noteImage',{project:state.project,png})]:[];
        const type=b.dataset.share,modeState=type==='agent'?{...state,teams:[]}:type==='team'?{...state,agents:[]}:state;
        const target=type==='agent'?state.agents.find(a=>a.enabled)?.id:state.teams[0]?.id;
        if(type!=='board'&&!target)throw Error('Kullanılabilir alıcı yok.');
        revision++;editor?.close();editor=null;
        forms('task',modeState,null,1,{target,title:draft.title,description:draft.body||draft.title||(files.length?'Ekli çizimi incele.':''),files,saveOnly:type==='board'});
      }catch(error){form.querySelector('.form-error').textContent=error.message}finally{b.disabled=false}
    };
    if(current.kind==='sketch'){
      const {mountSketch}=await import('./sketch/editor.js');
      if(token!==revision||!dialog.open)return;
      const node=form.querySelector('#sketchCanvas');node.textContent='';editor=mountSketch(node,current.scene);
    }
  }
  await render();
}
