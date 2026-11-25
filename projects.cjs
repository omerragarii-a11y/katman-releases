const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
function detect(folder){
 const out=[],seen=new Set(),add=(name,command,source)=>{if(!seen.has(command)){seen.add(command);out.push({name,command,source})}};
 const read=f=>{try{const p=path.join(folder,f);if(fs.statSync(p).size<2097152)return JSON.parse(fs.readFileSync(p,'utf8'))}catch{}return {}};
 const manager=fs.existsSync(path.join(folder,'pnpm-lock.yaml'))?'pnpm':fs.existsSync(path.join(folder,'yarn.lock'))?'yarn':fs.existsSync(path.join(folder,'bun.lock'))?'bun':'npm';
 for(const n of Object.keys(read('package.json')?.scripts||{}))if(/^[\w:./-]+$/.test(n))add(n,manager+' run '+n,'package.json');
 for(const t of read('.vscode/tasks.json')?.tasks||[])if(typeof t.command==='string'&&typeof t.label==='string'&&(!t.args||t.args.every(a=>typeof a==='string')))add(t.label,[t.command,...(t.args||[]).map(a=>"'"+a.replaceAll("'","''")+"'")].join(' '),'.vscode/tasks.json');
 for(const [f,n,c] of [['compose.yaml','Servisleri başlat','docker compose up'],['docker-compose.yml','Servisleri başlat','docker compose up'],['Cargo.toml','Rust çalıştır','cargo run'],['go.mod','Go çalıştır','go run .'],['manage.py','Django başlat','python manage.py runserver']])if(fs.existsSync(path.join(folder,f)))add(n,c,f);
 return out;
}
// Katman'ın takım işinden sonra kendisi çalıştıracağı test komutu; bulunamazsa ''.
const NPM_PLACEHOLDER=/no test specified/i;
function testCommand(folder){
 const has=f=>fs.existsSync(path.join(folder,f));
 let pkg={};try{if(fs.statSync(path.join(folder,'package.json')).size<2097152)pkg=JSON.parse(fs.readFileSync(path.join(folder,'package.json'),'utf8'))}catch{}
 const script=pkg?.scripts?.test;
 if(typeof script==='string'&&script.trim()&&!NPM_PLACEHOLDER.test(script))return has('pnpm-lock.yaml')?'pnpm test':has('yarn.lock')?'yarn test':has('bun.lock')?'bun run test':'npm test';
 if(has('Cargo.toml'))return 'cargo test';
 if(has('go.mod'))return 'go test ./...';
 if(has('pytest.ini')||has('conftest.py')||(has('pyproject.toml')&&/\[tool\.pytest/.test(fs.readFileSync(path.join(folder,'pyproject.toml'),'utf8'))))return 'python -m pytest';
 return '';
}
module.exports={detect,testCommand};

