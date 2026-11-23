// Canlı yapılacaklar: ajanın CLI'da tuttuğu liste (Claude TodoWrite, Codex todo_list, Gemini write_todos, OpenCode todowrite).
import {esc,icon} from './shared.js';

export const TODO_META=Object.freeze({
  pending:['circle','Bekliyor'],in_progress:['loader-circle','Sürüyor'],completed:['circle-check','Bitti'],cancelled:['circle-x','İptal']
});

export function todoProgress(items=[]){
  const list=items.filter(t=>t.status!=='cancelled');
  return {done:list.filter(t=>t.status==='completed').length,total:list.length};
}

// Bu sohbetteki en güncel listeli görev; çalışan görev önceliklidir.
export function todoTask(s,target,session=''){
  const own=(s.tasks||[]).filter(t=>t.target===target&&(t.session||'')===(session||'')&&t.todos?.items?.length);
  return own.find(t=>(s.running||[]).includes(t.id))||own.sort((a,b)=>(a.todos.time||0)-(b.todos.time||0)).at(-1)||null;
}

function todoRow(t){
  const [ico,label]=TODO_META[t.status]||TODO_META.pending;
  return '<li class="todo-item todo-'+esc(t.status)+'" title="'+label+'">'+icon(ico)+'<span>'+esc(t.text)+'</span></li>';
}

export function todoPanel(s,target,session=''){
  const task=todoTask(s,target,session);
  if(!task)return '';
  const items=task.todos.items,{done,total}=todoProgress(items),running=(s.running||[]).includes(task.id);
  const who=s.agents?.find(a=>a.id===task.todos.agent)?.name||'Ajan',pct=total?Math.round(done/total*100):0;
  const head='<span>'+icon('list-checks')+'Yapılacaklar · '+esc(who)+'</span><small>'+done+'/'+total+'</small>'+
    '<span class="todo-bar" role="progressbar" aria-label="İlerleme" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+done+'"><i style="width:'+pct+'%"></i></span>';
  const body='<ol class="todo-list">'+items.map(todoRow).join('')+'</ol>';
  // Biten ya da durmuş listeler katlanır; sürerken açık kalır.
  return running&&done<total
    ?'<section class="todo-panel is-running" aria-label="Canlı yapılacaklar" aria-live="polite"><header>'+head+'</header>'+body+'</section>'
    :'<details class="todo-panel"><summary>'+head+'</summary>'+body+'</details>';
}
