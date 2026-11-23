// Kota beklemesi: CLI hata metninden kota/limit dolumunu tanır, her motor için 1 dakikada bir otomatik kontrol planlar.
const MAX_QUOTA_RETRIES=720;            // 12 saate kadar dakikada bir otomatik kontrol
const QUOTA_POLL_MS=60*1000;            // varsayılan kontrol aralığı: 1 dakika
const QUOTA_MARGIN_MS=60*1000;          // uzun beklemeler için referans pay
const QUOTA_FALLBACK_MS=QUOTA_POLL_MS;  // saat bulunamazsa kontrol aralığı: 1 dakika
const QUOTA_MAX_WAIT_MS=6*60*60*1000;   // en uzun tek bekleme sınırı
const MIN=60*1000,HOUR=60*MIN,DAY=24*HOUR;

const QUOTA_RE=/usage limit|rate[ _-]?limit|quota|resource[ _]exhausted|too many requests|\b429\b|\b529\b|overloaded[_ ]error|limit (?:reached|exceeded)|hit your (?:usage )?limit|reached your [^\n]{0,40}limit|out of credits|insufficient[_ ]quota|credit balance is too low|capacity exhausted|tokens per minute|requests per minute/i;
const quotaHit=message=>QUOTA_RE.test(String(message||''));

const UNITS={s:1000,sec:1000,second:1000,m:MIN,min:MIN,minute:MIN,h:HOUR,hr:HOUR,hour:HOUR,d:DAY,day:DAY,sn:1000,saniye:1000,dk:MIN,dakika:MIN,sa:HOUR,saat:HOUR,'gün':DAY};
const unitMs=word=>UNITS[word.toLowerCase().replace(/s$/,'')]??UNITS[word.toLowerCase()];

// "in 2 hours 15 minutes", "Resets in 59m43s", "retry in 23.4s", "retry after 60 seconds"
function relative(text,now){
  const m=text.match(/(?:in|after|within)\s+((?:\d+(?:\.\d+)?\s*[a-zğü]+[\s,and]*)+)/i);
  if(!m)return null;
  let total=0;
  for(const [,n,u] of m[1].matchAll(/(\d+(?:\.\d+)?)\s*([a-zğü]+)/gi)){const ms=unitMs(u);if(ms)total+=Number(n)*ms}
  return total>0?now+total:null;
}

// "at 3:45 PM", "resets 5pm", "reset at 17:30" — bugün geçmişse yarın
function clock(text,now){
  const m=text.match(/(?:at|resets?(?:\s+at)?|after)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if(!m||(!m[2]&&!m[3]))return null;
  let h=Number(m[1]);const min=Number(m[2]||0),ap=m[3]?.toLowerCase();
  if(ap==='pm'&&h<12)h+=12;if(ap==='am'&&h===12)h=0;
  if(h>23||min>59)return null;
  const d=new Date(now);d.setHours(h,min,0,0);
  return d.getTime()<=now?d.getTime()+DAY:d.getTime();
}

// "usage limit reached|1736985600" (Claude) veya JSON'daki resets_at
function epoch(text,now){
  const m=text.match(/(?:\||resets?_?at["':\s]+)(\d{10,13})\b/i);
  if(!m)return null;
  const t=m[1].length===13?Number(m[1]):Number(m[1])*1000;
  return t>now&&t-now<7*DAY?t:null;
}

// CLI'nın bildirdiği dolu pencereler: hepsi sıfırlanınca çalışabilir.
function fromWindows(windows,now){
  const ends=Object.values(windows||{}).filter(w=>w&&w.usedPercent>=99&&Number.isFinite(w.resetsAt)).map(w=>w.resetsAt*1000).filter(t=>t>now);
  return ends.length?Math.max(...ends):null;
}

function resetAt(message,now=Date.now(),windows){
  const text=String(message||'');
  return epoch(text,now)??clock(text,now)??relative(text,now)??fromWindows(windows,now);
}

// Sonraki kontrol: {until, pollMs, resetAt, tries, known} ya da kota hatası değilse null.
// Sağlayıcı 1 dakikadan kısa açık bir süre bildirdiyse o kısa süreyi bekler; aksi halde her 1 dakikada bir kontrol eder.
const MIN_MARGIN_MS=2000;

function nextWait(message,tries=0,now=Date.now(),windows,opts={}){
  if(!quotaHit(message)||tries>=MAX_QUOTA_RETRIES)return null;
  const pollMs=Math.max(100,Number(opts?.pollMs)||QUOTA_POLL_MS);
  const reset=resetAt(message,now,windows);
  const left=reset?Math.max(0,reset-now):null;
  let wait=pollMs;
  if(left!==null&&left<pollMs){
    const margin=Math.min(pollMs,Math.max(MIN_MARGIN_MS,Math.round(left/10)));
    wait=Math.min(pollMs,left+margin);
  }
  const minFloor=Math.min(pollMs,MIN_MARGIN_MS);
  return {
    until:now+Math.min(Math.max(wait,minFloor),QUOTA_MAX_WAIT_MS),
    pollMs,
    resetAt:reset||null,
    tries:tries+1,
    known:!!reset
  };
}

module.exports={quotaHit,resetAt,nextWait,MAX_QUOTA_RETRIES,QUOTA_POLL_MS,QUOTA_MARGIN_MS,QUOTA_FALLBACK_MS,QUOTA_MAX_WAIT_MS};
