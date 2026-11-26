// Ekip sohbetinde üyeye göre akış filtresi: saf yardımcılar (DOM'a dokunmadan test edilebilir).
const ALL='';
const escHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Kullanıcı mesajları bağlam için her zaman görünür; ajan mesajları yalnız seçilen üyeye aitse.
export function memberVisible(who,member){
  if(!member)return true;
  return who==='user'||who===member;
}

// Seçili üye artık ekipte değilse filtre "Tümü"ne düşer.
export function normalizeMember(member,members){
  return member&&members.some(m=>m.id===member)?member:ALL;
}

export function filterBar(members,active){
  if(members.length<2)return '';
  const current=normalizeMember(active,members);
  const chip=(id,label)=>'<button type="button" class="member-filter-chip'+(current===id?' active':'')+'" data-member-filter="'+escHtml(id)+'" aria-pressed="'+(current===id)+'">'+escHtml(label)+'</button>';
  return '<div class="member-filter" role="toolbar" aria-label="Üyeye göre akış">'+chip(ALL,'Tümü')+members.map(m=>chip(m.id,m.name)).join('')+'</div>';
}

// Mesaj öğelerine ve canlı ajan akışlarına filtre uygular; gizlenen mesaj sayısını döndürür.
export function applyMemberFilter(root,member){
  if(!root)return 0;
  let hidden=0;
  for(const el of root.querySelectorAll('.conversation-message[data-who]')){
    const show=memberVisible(el.dataset.who,member);
    el.hidden=!show;if(!show)hidden++;
  }
  for(const el of root.querySelectorAll('.live-stream-preview[data-agent], .summary-live-row[data-agent]')){
    if(!el.dataset?.agent)continue;
    el.hidden=!memberVisible(el.dataset.agent,member);
  }
  return hidden;
}
