// Likely credentials in note text. Shared by memory capture and the gardener.
const patterns=[
 ['Özel anahtar',/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g],
 ['API anahtarı',/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g],
 ['GitHub token',/\bgh[pousr]_[A-Za-z0-9]{30,}/g],
 ['AWS anahtarı',/\bAKIA[0-9A-Z]{16}\b/g],
 ['Slack token',/\bxox[abpr]-[A-Za-z0-9-]{10,}/g],
 ['Google API anahtarı',/\bAIza[0-9A-Za-z_-]{35}/g],
 ['JWT',/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
 ['Parola/sır',/\b(?:password|passwd|parola|şifre|secret|api[_-]?key|access[_-]?token|token)\s*[:=]\s*["']?(?!\[gizlendi\])[^\s"'`,;]{6,}/giu]
];
const MASK='[gizlendi]';

/** Returns the kinds of secrets found in text (unique, in pattern order). */
function findSecrets(text){const s=String(text||'');return patterns.filter(([,re])=>{re.lastIndex=0;return re.test(s)}).map(([kind])=>kind)}

/** Replaces every detected secret with a mask. Key/value pairs keep their key. */
function redact(text){
 let s=String(text||'');
 for(const [kind,re] of patterns)s=s.replace(re,m=>kind==='Parola/sır'?m.replace(/([:=]\s*["']?).*/u,'$1'+MASK):MASK);
 return s;
}
module.exports={findSecrets,redact,MASK};
