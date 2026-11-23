const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {fresh}=require('../office.cjs');

// edit(state) isteğe bağlı: testler kayıttan önce ofis durumunu (ör. mesajları) tohumlayabilir.
module.exports=function seededProfile(prefix,edit=s=>s){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
 const project=path.join(base,'Stüdyo');fs.mkdirSync(project);
 const key=createHash('sha256').update(project).digest('hex').slice(0,24);
 fs.writeFileSync(path.join(base,'office-'+key+'.json'),JSON.stringify(edit(fresh(project))));
 return base;
};
