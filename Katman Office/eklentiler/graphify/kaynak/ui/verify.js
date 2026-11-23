// Doğrulama rozeti: görevin son test sonucu (Geçti / Kaldı) ya da teslimde hiç test koşulmadıysa "Çalıştırılmadı".
import {esc,icon} from './shared.js';

export const VERIFY_META=Object.freeze({
  passed:['circle-check','Geçti'],failed:['circle-x','Kaldı'],none:['circle-dashed','Çalıştırılmadı']
});
const FINISHED=new Set(['Bitti','Kontrol']);

export function verifyStatus(task){
  if(!task)return null;
  const v=task.verification?.status;
  if(v==='passed'||v==='failed')return v;
  // A reply that changed nothing (greeting, question) needs no test warning.
  return FINISHED.has(task.status)&&task.edited?.length?'none':null;
}

function tooltip(task,status){
  const v=task.verification;
  if(status==='none')return 'Bu görevde test komutu çalıştırılmadı';
  const who=v.source==='qa'?'QA kararı':'Son test komutu';
  return who+(v.command?': '+v.command:'')+(v.runs>1?' · '+v.runs+' çalıştırma':'');
}

export function verifyBadge(task,{compact=false}={}){
  const status=verifyStatus(task);
  if(!status)return '';
  const [ico,label]=VERIFY_META[status];
  return '<span class="verify-badge verify-'+status+'" title="'+esc(tooltip(task,status))+'">'+icon(ico)+(compact?'':'<span>Test: </span>')+label+'</span>';
}
