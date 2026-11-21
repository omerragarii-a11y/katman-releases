const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {fresh}=require('../office.cjs');

module.exports=function seededProfile(prefix){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
 const project=path.join(base,'Stüdyo');fs.mkdirSync(project);
 const key=createHash('sha256').update(project).digest('hex').slice(0,24);
 fs.writeFileSync(path.join(base,'office-'+key+'.json'),JSON.stringify(fresh(project)));
 return base;
};
