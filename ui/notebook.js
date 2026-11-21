import {btn,esc,option} from './shared.js';
import {forms,modal,targets} from './forms.js';

const api=(op,p)=>window.katman.do(op,p);
export async function notebook(state){
  const notes=await api('notebook');
  let current=notes[0]||{kind:'text'},editor,revision=0;
  const dialog=document.querySelector('#modal');
  dialog.addEventListener('close',()=>{revision++;editor?.close()},{once:true});
  async function render(){
    editor?.close();editor=null;
    const token=++revision;
    modal('Proje not defteri',`<div class="notebook-grid">
      <aside><div class="row"><button type="button" data-create="text">+ Not</button><button type="button" data-create="sketch">+ Çizim</button></div>
      <div class="notebook-pages">${notes.map(n=>`<button type="button" data-note-id="${esc(n.id)}" aria-pressed="${n.id===current.id}">${n.kind==='sketch'?'Çizim':'Not'} · ${esc(n.title)}</button>`).join('')}</div></aside>
      <section><input aria-label="Sayfa başlığı" name="noteTitle" maxlength="120" placeholder="Sayfa başlığı" value="${esc(current.title||'')}">
      ${current.kind==='sketch'?'<div id="sketchCanvas" class="sketch-canvas">Çizim alanı yükleniyor…</div>':'<textarea aria-label="Not metni" name="noteBody" maxlength="20000" placeholder="Notunu yaz…">'+esc(current.body||'')+'</textarea>'}</section></div>`,
      '<span id="noteStatus" role="status"></span><button type="button" data-share="board">Kanban’a gönder</button><button type="button" data-share="agent">Ajana gönder</button><button type="button" data-share="team">Ekibe gönder</button><button type="button" data-save-note class="primary">Kaydet</button>',null,{kind:'notebook',glyph:'notebook-pen'});
    const form=document.querySelector('#form');
    const value=()=>({project:state.project,id:current.id,kind:current.kind,title:form.elements.noteTitle.value,body:form.elements.noteBody?.value||'',scene:editor?JSON.stringify(editor.scene()):current.scene||''});
    const keep=()=>{const next=value();if(current.id){const i=notes.findIndex(n=>n.id===current.id);notes[i]=next}return next};
    form.onclick=async e=>{
      const b=e.target.closest('button[data-create],button[data-note-id],button[data-save-note],button[data-share]');if(!b)return;
      b.disabled=true;
      try{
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
          await render();document.querySelector('#noteStatus').textContent='Kaydedildi';return;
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
