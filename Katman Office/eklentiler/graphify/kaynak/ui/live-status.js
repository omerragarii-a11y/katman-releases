// Adım kartı / CLI olayı → Görev 3 durum etiketi (285 etiket + resmi CLI olayları + animasyon türü).
// Girdi collectSteps() adımıdır: {type, kind, title, target, rest, tool?, event?, text?}. live: adım şu an sürüyor mu.
import { esc } from './shared.js';
import { statusLabel } from './status-labels.js';

const has=(re,s)=>re.test(String(s||''));
const pick=text=>statusLabel(text)||statusLabel('Çalışıyor');

const DOC=/(^|\/)(readme|changelog|docs?\/)|\.(md|mdx|txt|rst)$/i;
const RULES=/(^|\/)(claude|agents|gemini)\.md$/i;
const CONFIG=/(^|\/)(\.env[^/]*|[^/]*rc|[^/]*\.(json|toml|ya?ml|ini|cfg|conf))$/i;
const IMAGE=/\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const UI_FILE=/\.(css|scss|html?|jsx|tsx|vue|svelte)$/i;
const BROWSER_TOOL=/(browser|playwright|puppeteer|chrome|devtools|screenshot|snapshot|navigate|webview)/i;
const SUBAGENT_TOOL=/^(agent|subagent|invoke_subagent|task|collab|delegate|team)/i;
const MEMORY_TOOL=/(memory|second.?brain|kavrix|remember|recall)/i;
const TODO_TOOL=/^(todowrite|todo_list|todo|plan)/i;

// Resmi CLI olayları (Claude Code, OpenAI Codex, Gemini CLI / Antigravity, OpenCode) → Görev 3 etiketleri.
export const EVENT_STATUS=Object.freeze({
  // Claude Code resmi hook & stream olayları
  SessionStart:'Başlatılıyor',
  Setup:'Bağlam hazırlanıyor',
  UserPromptSubmit:'İsteği yorumluyor',
  UserPromptExpansion:'Bağlamı işliyor',
  PreToolUse:'Araç çağırıyor',
  PermissionRequest:'İzin istiyor',
  PermissionDenied:'İzin reddedildi',
  PostToolUse:'Araç işlemi başarılı',
  PostToolUseFailure:'Araç işlemi başarısız',
  PostToolBatch:'Paralel araç işlemleri tamamlandı',
  Notification:'Uyarı oluştu',
  MessageDisplay:'Yanıtı iletiyor',
  SubagentStart:'Alt ajan başlatılıyor',
  SubagentStop:'Alt ajan görevini tamamladı',
  TaskCreated:'Plan oluşturuyor',
  TaskCompleted:'Tamamlandı',
  Stop:'Yanıt tamamlandı',
  StopFailure:'Sistem hatası',
  TeammateIdle:'Alt ajan boşta',
  InstructionsLoaded:'Proje talimatlarını yüklüyor',
  ConfigChange:'Yapılandırmayı değiştiriyor',
  CwdChanged:'Projeyi açıyor',
  DirectoryAdded:'Klasörleri tarıyor',
  FileChanged:'Kod düzenliyor',
  WorktreeCreate:'Yeni dal oluşturuluyor',
  WorktreeRemove:'Sürüm kontrol işlemi tamamlandı',
  PreCompact:'Bağlam sıkıştırılıyor',
  PostCompact:'Bağlam sıkıştırıldı',
  PreModelSwitch:'Model değiştiriliyor',
  PostModelSwitch:'Model değiştirildi',
  Elicitation:'Kullanıcıdan bilgi istiyor',
  ElicitationResult:'Kullanıcı yanıtı alındı',
  SessionEnd:'İşlem sonlandırılıyor',
  thinking:'Düşünüyor',
  redacted_thinking:'Derin düşünüyor',
  compact_boundary:'Bağlam sıkıştırıldı',
  rate_limit_event:'API hız sınırına ulaşıldı',
  // OpenAI Codex resmi olayları
  'turn/started':'İsteği yorumluyor',
  'turn.started':'İsteği yorumluyor',
  'turn/completed':'Tamamlandı',
  'turn.completed':'Tamamlandı',
  'turn.failed':'Başarısız',
  inProgress:'Çalışıyor',
  completed:'Tamamlandı',
  interrupted:'Durduruldu',
  failed:'Başarısız',
  'turn/plan/updated':'Planı güncelliyor',
  'turn/diff/updated':'Değişiklikler karşılaştırılıyor',
  'item/started':'Araç çalıştırıyor',
  'item.started':'Araç çalıştırıyor',
  'item/completed':'Araç işlemi başarılı',
  'item.completed':'Araç işlemi başarılı',
  'item/agentMessage/delta':'Yanıt yazıyor',
  'item/reasoning/summaryTextDelta':'Düşünüyor',
  'item/reasoning/textDelta':'Derin düşünüyor',
  'item/plan/delta':'Plan oluşturuyor',
  'item/commandExecution/outputDelta':'Komut çıktısı alınıyor',
  commandExecution:'Komut çalışıyor',
  command_execution:'Komut çalışıyor',
  fileChange:'Kod düzenliyor',
  file_change:'Kod düzenliyor',
  mcpToolCall:'MCP aracı çalıştırıyor',
  mcp_tool_call:'MCP aracı çalıştırıyor',
  dynamicToolCall:'Araç çalıştırıyor',
  collabToolCall:'Alt ajana görev gönderiyor',
  webSearch:'Web araması yapıyor',
  web_search:'Web araması yapıyor',
  imageView:'Görsel inceleniyor',
  image_view:'Görsel inceleniyor',
  enteredReviewMode:'Değişiklikler karşılaştırılıyor',
  exitedReviewMode:'Son doğrulama tamamlandı',
  contextCompaction:'Bağlam sıkıştırılıyor',
  context_compaction:'Bağlam sıkıştırılıyor',
  'hook/started':'Arka plan işlemi başlatılıyor',
  'hook/completed':'Arka plan işlemi tamamlandı',
  'model/rerouted':'Model değiştirildi',
  'thread/tokenUsage/updated':'Token kullanımı hesaplanıyor',
  'serverRequest/resolved':'İzin verildi',
  // Gemini CLI / Antigravity resmi olayları
  init:'Başlatılıyor',
  message:'Yanıt yazıyor',
  tool_use:'Araç çağırıyor',
  tool_result:'Araç sonucunu alıyor',
  error:'Sistem hatası',
  result:'Görev sonuçlandırıldı',
  // OpenCode resmi olayları
  'session.created':'Başlatılıyor',
  'session.execution.started':'Çalışıyor',
  'session.execution.completed':'Tamamlandı',
  'session.execution.failed':'Başarısız',
  'session.step.started':'Sonraki adımı belirliyor',
  step_start:'Sonraki adımı belirliyor',
  'session.step.finished':'Token kullanımı hesaplanıyor',
  step_finish:'Token kullanımı hesaplanıyor',
  'session.reasoning.started':'Düşünüyor',
  'session.reasoning.delta':'Derin düşünüyor',
  'session.reasoning.finished':'Düşünme işlemini tamamlıyor',
  'session.text.started':'Yanıt oluşturuyor',
  'session.text.delta':'Yanıt yazıyor',
  text:'Yanıt yazıyor',
  'session.text.finished':'Yanıt tamamlandı',
  'session.tool.pending':'Araç çağırıyor',
  'session.tool.running':'Araç çalıştırıyor',
  'session.tool.completed':'Araç işlemi başarılı',
  'session.tool.error':'Araç işlemi başarısız',
  'session.retry.scheduled':'Yeniden deneniyor',
  'session.compaction.started':'Bağlam sıkıştırılıyor',
  'session.compaction.completed':'Bağlam sıkıştırıldı',
  'permission.requested':'İzin istiyor',
  'permission.replied':'İzin verildi',
  'session.idle':'Boşta',
  'session.shell.started':'Komut çalıştırılıyor',
  'session.shell.output':'Komut çıktısı alınıyor',
  'session.shell.finished':'Komut başarıyla tamamlandı',
  'filesystem.changed':'Değişiklikleri kaydediyor',
  'session.revert.started':'Oturum geri yükleniyor',
  'session.revert.completed':'Oturum geri yükleniyor',
  'mcp.status.changed':'MCP sunucusuna bağlanıyor',
  'session.skill.activated':'Araç çalıştırıyor',
  'session.usage.updated':'Token kullanımı hesaplanıyor'
});

function browserStatus(tool,target){
  if(has(/screenshot/i,tool)||has(/screenshot/i,target))return 'Ekran görüntüsü alınıyor';
  if(has(/navigate|open|new_page|launch/i,tool))return 'Tarayıcı başlatılıyor';
  if(has(/click|type|fill|hover|drag|press/i,tool))return 'Sayfayla etkileşime geçiliyor';
  if(has(/snapshot|style|layout|inspect/i,tool))return 'Arayüz kontrol ediliyor';
  return 'Görsel inceleniyor';
}

function searchStatus(tool,target){
  if(has(/web/i,tool))return 'Web araması yapıyor';
  if(has(/codegraph|graphify|graft/i,tool))return 'Kod tabanını haritalandırıyor';
  if(has(MEMORY_TOOL,tool))return 'Hafıza yükleniyor';
  if(has(/^(ls|list)/i,tool))return 'Klasörleri tarıyor';
  if(has(/^(glob|find)/i,tool))return 'Dosya arıyor';
  if(has(/ref|symbol|call/i,tool))return 'Fonksiyon referanslarını arıyor';
  return 'Dosya içeriğinde arama yapıyor';
}

function readStatus(tool,target){
  if(has(BROWSER_TOOL,tool))return browserStatus(tool,target);
  if(has(MEMORY_TOOL,tool))return 'Hafıza yükleniyor';
  if(has(SUBAGENT_TOOL,tool))return 'Alt ajan çalışıyor';
  if(has(TODO_TOOL,tool))return 'Yapılacaklar listesini hazırlıyor';
  if(has(/fetch|url|http/i,tool))return 'Web sayfasını inceliyor';
  if(has(/^mcp/i,tool))return 'MCP aracı çalıştırıyor';
  if(has(/(^|\/)package\.json$/i,target))return 'Paket bilgilerini inceliyor';
  if(has(RULES,target))return 'Proje talimatlarını yüklüyor';
  if(has(IMAGE,target))return 'Görsel inceleniyor';
  if(has(CONFIG,target))return 'Yapılandırma dosyasını okuyor';
  if(has(DOC,target))return 'Dokümantasyonu inceliyor';
  return 'Dosya okuyor';
}

function editStatus(tool,target){
  if(has(TODO_TOOL,tool))return 'Yapılacaklar listesini hazırlıyor';
  if(has(/^(write|create)/i,tool))return 'Dosya oluşturuyor';
  if(has(/patch/i,tool))return 'Kod yaması uyguluyor';
  if(has(CONFIG,target))return 'Yapılandırmayı değiştiriyor';
  if(has(UI_FILE,target))return 'Arayüz kodunu düzenliyor';
  return 'Kod düzenliyor';
}

// Sıra önemli: ilk eşleşen kazanır.
const COMMANDS=[
  [/\bgit\s+status\b/,'Git durumu kontrol ediliyor'],
  [/\bgit\s+diff\b/,'Değişiklikler karşılaştırılıyor'],
  [/\bgit\s+(log|show|blame)\b/,'Değişiklik geçmişini inceliyor'],
  [/\bgit\s+add\b/,"Değişiklikler Git'e hazırlanıyor"],
  [/\bgit\s+commit\b/,'Commit oluşturuluyor'],
  [/\bgit\s+push\b/,'Değişiklikler gönderiliyor'],
  [/\bgit\s+(pull|fetch)\b/,'Uzak depodan değişiklikler alınıyor'],
  [/\bgit\s+(checkout\s+-b|switch\s+-c|branch\s+\S)/,'Yeni dal oluşturuluyor'],
  [/\bgit\s+(checkout|switch)\b/,'Dal değiştiriliyor'],
  [/\bgit\s+(merge|rebase)\b/,'Dallar birleştiriliyor'],
  [/\bgh\s+pr\s+create\b/,'Pull Request hazırlanıyor'],
  [/\bgh\s+pr\b/,'Pull Request inceleniyor'],
  [/\b(npm|pnpm|yarn|bun)\s+(i|install|ci|add)\b|\bpip\s+install\b/,'Bağımlılıklar yükleniyor'],
  [/\b(npm|pnpm|yarn|bun)\s+(update|upgrade|outdated)\b/,'Paketler güncelleniyor'],
  [/\b(deploy|vercel|netlify|firebase\s+deploy|eas\s+(build|submit|update))\b/,'Dağıtım başlatılıyor'],
  [/\b(tsc|--noEmit|mypy|pyright)\b/,'Tip kontrolü yapılıyor'],
  [/\bnode\s+--check\b|\bsyntax/i,'Sözdizimi kontrol ediliyor'],
  [/\b(eslint|lint|ruff|flake8|clippy)\b/,'Linter çalıştırılıyor'],
  [/\b(prettier|format|black|gofmt|rustfmt)\b/,'Kod biçimlendirmesi yapıyor'],
  [/\b(audit|trivy|semgrep|snyk|bandit)\b/,'Güvenlik testi yapılıyor'],
  [/\b(bench|k6|autocannon|lighthouse)\b/,'Performans testi yapılıyor'],
  [/\b(build|esbuild|webpack|vite\s+build|cargo\s+build|make)\b/,'Proje derleniyor'],
  [/\b(npm|pnpm|yarn|bun)\s+(run\s+)?(start|dev|serve)\b|\bserve\b/,'Sunucu başlatılıyor'],
  [/\b(curl|wget|Invoke-WebRequest|Invoke-RestMethod)\b/,'API isteği gönderiyor'],
  [/\b(cat|type|head|tail|less|Get-Content)\b/,'Terminal günlükleri okunuyor']
];

function commandStatus(target,live){
  const hit=COMMANDS.find(([re])=>re.test(String(target||'')));
  return hit?hit[1]:live?'Komut çalışıyor':'Komut çalıştırılıyor';
}

function testStatus(target){
  if(has(/coverage|--cov|c8|nyc/i,target))return 'Test kapsamı hesaplanıyor';
  if(has(/playwright|cypress|e2e|smoke/i,target))return 'Entegrasyon testi yapılıyor';
  if(has(/security|audit/i,target))return 'Güvenlik testi yapılıyor';
  if(has(/perf|bench|load/i,target))return 'Performans testi yapılıyor';
  return 'Test çalıştırılıyor';
}

const ERRORS=[
  [/timed?\s?out|zaman aşımı|ETIMEDOUT/i,'Zaman aşımı'],
  [/rate.?limit|429|hız sınırı/i,'API hız sınırına ulaşıldı'],
  [/quota|kota|usage limit/i,'Kullanım kotası doldu'],
  [/spend|budget|harcama/i,'Harcama sınırına ulaşıldı'],
  [/context|bağlam|token limit|too long/i,'Bağlam kapasitesi aşıldı'],
  [/output.*limit|max.?tokens|çıktı sınırı/i,'Çıktı sınırı aşıldı'],
  [/401|unauthori[sz]ed|auth|giriş|login/i,'Kimlik doğrulama hatası'],
  [/403|forbidden|permission|yetki/i,'Yetkisiz işlem'],
  [/ENOTFOUND|ECONN|network|ağ /i,'Ağ bağlantı hatası'],
  [/model.*(not found|unavailable|bulunamadı)/i,'Model kullanılamıyor'],
  [/ENOENT|not found|bulunamadı/i,'Kaynak bulunamadı']
];

function errorStatus(text){
  const hit=ERRORS.find(([re])=>re.test(String(text||'')));
  return hit?hit[1]:'Sistem hatası';
}

function cliStatus(title,rest){
  const t=String(title||''),r=String(rest||'');
  if(EVENT_STATUS[t])return EVENT_STATUS[t];
  if(statusLabel(t))return t;
  if(has(/^Token/i,t))return 'Token kullanımı hesaplanıyor';
  if(has(/sıkıştırıldı|compacted/i,t)||has(/compacted/i,r))return 'Bağlam sıkıştırıldı';
  if(has(/sıkıştır|compact/i,t)||has(/compact/i,r))return 'Bağlam sıkıştırılıyor';
  if(has(/model.*(değiştiriliyor|switch)/i,t))return 'Model değiştiriliyor';
  if(has(/model/i,t))return 'Model değiştirildi';
  if(has(/izin|permission/i,t))return 'İzin istiyor';
  if(has(/alt ajan|subagent/i,t))return 'Alt ajan çalışıyor';
  if(has(/yanıt yaz|stream|delta/i,t))return 'Yanıt yazıyor';
  if(has(/rapor/i,t))return 'Rapor hazırlıyor';
  if(has(/hafıza|memory/i,t))return 'Hafıza yükleniyor';
  if(has(/mcp/i,t))return 'MCP sunucusuna bağlanıyor';
  if(has(/başarısız/i,t))return 'Araç işlemi başarısız';
  if(has(/kurtarma/i,t))return 'İşlem kurtarılmaya çalışılıyor';
  if(has(/yükledi/i,t))return 'Kullanılabilir araçları keşfediyor';
  return 'Başlatılıyor';
}

function otherToolStatus(step,live){
  const tool=String(step?.tool||''),target=String(step?.target||'');
  if(has(BROWSER_TOOL,tool))return browserStatus(tool,target);
  if(has(SUBAGENT_TOOL,tool))return 'Alt ajan çalışıyor';
  if(has(TODO_TOOL,tool))return 'Yapılacaklar listesini hazırlıyor';
  if(has(MEMORY_TOOL,tool))return 'Hafıza yükleniyor';
  if(has(/^mcp/i,tool))return 'MCP aracı çalıştırıyor';
  if(tool)return live?'Araç çalıştırıyor':'Araç çağırıyor';
  return live?'Çalışıyor':'Tamamlandı';
}

const BY_KIND={
  düşünme:st=>has(/derin|deep/i,st?.title||st?.rest)?'Derin düşünüyor':'Düşünüyor',
  başla:()=>'İsteği yorumluyor',
  devir:()=>'Görev başka ajana aktarılıyor',
  soru:()=>'Kullanıcıdan bilgi istiyor',
  plan:(st,live)=>live?'Plan oluşturuyor':'Planı tamamlıyor',
  bitti:()=>'Görev sonuçlandırıldı',
  geçti:()=>'Test başarılı',
  kaldı:()=>'Test başarısız',
  kota:()=>'Kullanım kotası doldu',
  devam:()=>'Önceki oturum sürdürülüyor',
  cli:st=>cliStatus(st.title,st.rest),
  hata:st=>st.type==='turn-recover'?'İşlem yeniden deneniyor':errorStatus(st.rest||st.title),
  arama:st=>searchStatus(st.tool,st.target),
  okuma:st=>readStatus(st.tool,st.target),
  düzenleme:st=>editStatus(st.tool,st.target),
  komut:(st,live)=>commandStatus(st.target,live),
  test:st=>testStatus(st.target),
  diğer:(st,live)=>otherToolStatus(st,live)
};

// 285 etiketin tamamı için ince, kategorisine uygun animasyon + renk tonu eşlemesi.
const GROUP_ANIM=Object.freeze({
  A:['ring','acid'],
  B:['plan','acid'],
  C:['scan','ice'],
  D:['write','amber'],
  E:['gear','acid'],
  F:['gear','mint'],
  G:['check','mint'],
  H:['signal','ice'],
  I:['orbit','violet'],
  J:['warn','amber'],
  K:['ring','acid'],
  L:['pulse','violet'],
  M:['scan','ice'],
  N:['check','mint'],
  O:['gear','amber'],
  P:['write','acid'],
  R:['warn','coral']
});

const WARN_RE=/(hata|başarısız|engellendi|reddedildi|durduruldu|aşıldı|doldu|zaman aşımı|çakışma|kesildi|bulunamadı|kullanılamıyor|riskli|uyarı|iptal)/i;
const DONE_RE=/(tamamlandı|sonuçlandırıldı|başarılı|verildi|kuruldu|giderildi|sıkıştırıldı|değiştirildi|alındı|boşta|başlatılmadı)$/i;
const PULSE_RE=/(derin düşünüyor|sıkıştırılıyor|bekliyor|bekleniyor|hafıza|bağlam|kuyrukta|duraklatıldı)/i;

export function statusAnimFor(st,{live=true}={}){
  const text=String(st?.text||'');
  const [baseAnim,baseTone]=GROUP_ANIM[st?.group]||['ring','acid'];
  if(WARN_RE.test(text))return {anim:'warn',tone:st?.group==='J'?'amber':'coral'};
  if(!live&&DONE_RE.test(text))return {anim:'done',tone:'mint'};
  if(PULSE_RE.test(text))return {anim:'pulse',tone:st?.group==='J'?'amber':baseTone};
  return {anim:baseAnim,tone:baseTone};
}

// Özet modda yalnız dosya okuma/yazma/düzenleme adımları için temiz kısa dosya adı döner.
const FILE_EXT=/\.[a-z0-9]{1,8}$/i;
const FILE_NAME_SPECIAL=/^(dockerfile|makefile|procfile|gemfile|rakefile|license|readme)$/i;
export function shortFileHint(step){
  if(!step)return '';
  if(step.kind!=='okuma'&&step.kind!=='düzenleme')return '';
  const raw=String(step.target||'').trim();
  if(!raw||/^https?:\/\//i.test(raw)||/\s{2,}/.test(raw))return '';
  const first=raw.split(',')[0].trim().replace(/^["'`]|["'`]$/g,'');
  if(!first||first.includes('&&')||first.includes('|'))return '';
  const base=first.split(/[\\/]/).filter(Boolean).pop()||'';
  if(!base||base.length>48)return '';
  if(!FILE_EXT.test(base)&&!FILE_NAME_SPECIAL.test(base)&&!base.startsWith('.'))return '';
  return base.length>32?base.slice(0,29)+'…':base;
}

// {id, emoji, text, group, anim, tone} döner; resmi olay veya metin eşleşmezse genel "Çalışıyor".
export function statusFor(step,{live=false}={}){
  let labelText='';
  if(step?.event&&EVENT_STATUS[step.event])labelText=EVENT_STATUS[step.event];
  else if(step?.text&&statusLabel(step.text))labelText=step.text;
  else{
    const fn=BY_KIND[step?.kind];
    labelText=fn?fn(step,live):(live?'Çalışıyor':'Tamamlandı');
  }
  const st=pick(labelText);
  const {anim,tone}=statusAnimFor(st,{live});
  return {...st,anim,tone};
}

// Süslü değil, sade ve tatlı mikro animasyon göstergesi (Özet + canlı Detaylı satırlar).
export function statusGlyphHtml(st,{live=true,inline=false}={}){
  const anim=st?.anim||'ring',tone=st?.tone||'acid';
  const cls=`st-anim st-anim-${esc(anim)} st-tone-${esc(tone)}${inline?' is-inline':''}${live?' is-live':''}`;
  if(anim==='write'){
    return `<span class="${cls}" aria-hidden="true"><i></i><i></i><i></i></span>`;
  }
  if(anim==='orbit'||anim==='plan'){
    return `<span class="${cls}" aria-hidden="true"><i></i><i></i><i></i></span>`;
  }
  if(anim==='signal'||anim==='pulse'||anim==='check'||anim==='warn'||anim==='scan'){
    return `<span class="${cls}" aria-hidden="true"><i></i><i></i></span>`;
  }
  if(anim==='done'){
    return `<span class="${cls}" aria-hidden="true"><i></i></span>`;
  }
  // ring & gear: pürüzsüz dairesel yay (Görsel 6 referansı)
  return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 18 18" fill="none"><circle class="st-track" cx="9" cy="9" r="6.5"/><circle class="st-arc" cx="9" cy="9" r="6.5"/></svg></span>`;
}

// Kartlarda kullanılan ortak işaretleme: emoji + metin (+ canlı satırda tatlı mikro animasyon), data-status = Görev 3 sıra no.
export function statusHtml(step,opts){
  const live=Boolean(opts?.live);
  const st=statusFor(step,{live});
  const glyph=live?statusGlyphHtml(st,{live:true,inline:true}):'';
  return '<span class="step-status" data-status="'+st.id+'" data-anim="'+st.anim+'">'+glyph+'<span class="step-emoji" aria-hidden="true">'+st.emoji+'</span>'+esc(st.text)+'</span>';
}
