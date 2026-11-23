// Optional isolated git worktree per chat session: tasks run on a private branch, merged back on request.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');

const git=(cwd,args)=>execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true,timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
const fail=(e,fallback)=>Error((String(e?.stderr||'').trim().split(/\r?\n/).pop())||fallback);

function slug(id){return String(id||'genel').replace(/[^a-z0-9]/gi,'').slice(0,12)||'genel'}

// Creates .katman/worktrees/<slug> on branch katman/<slug>; returns {path,branch,base}.
function create(project,sessionId){
  try{git(project,['rev-parse','--is-inside-work-tree'])}catch{throw Error('Proje bir git deposu değil; yalıtılmış çalışma için önce git init gerekir.')}
  try{git(project,['rev-parse','--verify','HEAD'])}catch{throw Error('Depoda henüz commit yok; yalıtılmış çalışma için ilk commit gerekir.')}
  const name=slug(sessionId),dir=path.join(project,'.katman','worktrees',name),branch='katman/'+name;
  // Keep worktrees out of the main checkout's status.
  try{
    const exclude=path.join(git(project,['rev-parse','--absolute-git-dir']),'info','exclude');
    const cur=fs.existsSync(exclude)?fs.readFileSync(exclude,'utf8'):'';
    if(!/^\/?\.katman\/worktrees\/?$/m.test(cur)){fs.mkdirSync(path.dirname(exclude),{recursive:true});fs.appendFileSync(exclude,(cur&&!cur.endsWith('\n')?'\n':'')+'/.katman/worktrees/\n')}
  }catch{}
  if(fs.existsSync(dir))throw Error('Bu oturum için çalışma ağacı zaten var.');
  const base=git(project,['rev-parse','--abbrev-ref','HEAD']);
  try{git(project,['worktree','add','-b',branch,dir])}catch(e){throw fail(e,'Çalışma ağacı oluşturulamadı.')}
  return {path:dir,branch,base};
}

function dirty(dir){return git(dir,['status','--porcelain']).length>0}

// Commits pending work, merges branch into the current branch of the main checkout, then removes the worktree.
function merge(project,wt,message='Katman oturumu'){
  if(!wt?.path||!fs.existsSync(wt.path))throw Error('Çalışma ağacı bulunamadı.');
  if(dirty(project))throw Error('Ana çalışma klasöründe kaydedilmemiş değişiklik var; birleştirmeden önce commit edin.');
  if(dirty(wt.path)){git(wt.path,['add','-A']);git(wt.path,['-c','user.name=Katman','-c','user.email=katman@local','commit','-m',message.slice(0,120)])}
  const ahead=Number(git(project,['rev-list','--count','HEAD..'+wt.branch]))||0;
  if(ahead){
    try{git(project,['-c','user.name=Katman','-c','user.email=katman@local','merge','--no-ff','-m','Birleştir: '+message.slice(0,100),wt.branch])}
    catch(e){
      const files=(()=>{try{return git(project,['diff','--name-only','--diff-filter=U']).split(/\r?\n/).filter(Boolean)}catch{return []}})();
      try{git(project,['merge','--abort'])}catch{}
      throw Error('Birleştirme çakıştı, geri alındı'+(files.length?': '+files.slice(0,5).join(', '):'.'));
    }
  }
  remove(project,wt);
  return {merged:ahead};
}

function remove(project,wt){
  try{git(project,['worktree','remove','--force',wt.path])}catch{try{fs.rmSync(wt.path,{recursive:true,force:true});git(project,['worktree','prune'])}catch{}}
  try{git(project,['branch','-D',wt.branch])}catch{}
}

module.exports={create,merge,remove,dirty,slug};
