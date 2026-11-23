// Kart/rapordaki dosya adı → Git sayfasında o dosyanın farkı.
import {esc,icon} from './shared.js';

const slash=p=>String(p||'').replace(/\\/g,'/');

// Mutlak yolu proje köküne göre göreli yapar; proje dışıysa null.
export function projectRel(path,root){
  let p=slash(path).trim().replace(/^["'`]|["'`]$/g,'');
  const r=slash(root).replace(/\/+$/,'');
  if(!p)return null;
  if(/^([a-z]:)?\//i.test(p)){
    if(!r||!p.toLowerCase().startsWith(r.toLowerCase()+'/'))return null;
    p=p.slice(r.length+1);
  }
  p=p.replace(/^\.\//,'');
  return p&&!p.split('/').includes('..')?p:null;
}

export function fileLink(rel,label=rel){
  return '<button type="button" class="file-link" data-action="gitFile" data-name="'+esc(rel)+'" title="Git sayfasında farkı aç">'+
    icon('git-compare')+'<code>'+esc(label)+'</code></button>';
}

const REPORT_FILES_SHOWN=8;
// Rapor kartında görevin düzenlediği dosyalar (en çok 8 bağlantı + kalan sayısı).
export function reportFiles(r){
  const files=r?.files||[];
  if(!files.length)return '';
  const rest=files.length-REPORT_FILES_SHOWN;
  return '<div class="file-links" aria-label="Düzenlenen dosyalar">'+files.slice(0,REPORT_FILES_SHOWN).map(f=>fileLink(f)).join('')+
    (rest>0?'<small>+'+rest+' dosya</small>':'')+'</div>';
}

// Git durum listesinde aynı dosyayı bulur (yol ayıracı ve büyük/küçük harf farkı tolere edilir).
export function findRepoFile(files,rel){
  const want=slash(rel).toLowerCase();
  return (files||[]).find(f=>slash(f.name).toLowerCase()===want)
    ||(files||[]).find(f=>{const n=slash(f.name).toLowerCase();return n.endsWith('/'+want)||want.endsWith('/'+n)})||null;
}
