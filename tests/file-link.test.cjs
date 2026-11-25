const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../ui/file-link.js');

test('projectRel mutlak yolu proje köküne göre göreli yapar',async()=>{
  const {projectRel}=await load();
  assert.equal(projectRel('C:\\Proje\\src\\a.js','C:\\Proje'),'src/a.js');
  assert.equal(projectRel('c:/proje/src/a.js','C:/Proje/'),'src/a.js');
  assert.equal(projectRel('./src/a.js','C:/Proje'),'src/a.js');
  assert.equal(projectRel('"src/a.js"','C:/Proje'),'src/a.js');
});

test('projectRel proje dışı ve geri çıkan yolları reddeder',async()=>{
  const {projectRel}=await load();
  assert.equal(projectRel('D:/baska/a.js','C:/Proje'),null);
  assert.equal(projectRel('C:/Proje2/a.js','C:/Proje'),null);
  assert.equal(projectRel('../disari.js','C:/Proje'),null);
  assert.equal(projectRel('src/../../x.js','C:/Proje'),null);
  assert.equal(projectRel('','C:/Proje'),null);
  assert.equal(projectRel('/etc/passwd',''),null);
});

test('fileLink adı kaçışlar ve gitFile eylemi taşır',async()=>{
  const {fileLink}=await load();
  const html=fileLink('src/<x>.js');
  assert.match(html,/data-action="gitFile"/);
  assert.match(html,/data-name="src\/&lt;x&gt;\.js"/);
  assert.doesNotMatch(html,/<x>/);
});

test('reportFiles en çok 8 bağlantı gösterir, kalanı sayar',async()=>{
  const {reportFiles}=await load();
  assert.equal(reportFiles(null),'');
  assert.equal(reportFiles({files:[]}),'');
  const files=Array.from({length:11},(_,i)=>'f'+i+'.js');
  const html=reportFiles({files});
  assert.equal((html.match(/class="file-link"/g)||[]).length,8);
  assert.match(html,/\+3 dosya/);
  assert.doesNotMatch(reportFiles({files:['a.js']}),/dosya<\/small>/);
});

test('findRepoFile ayıraç ve harf farkını tolere eder',async()=>{
  const {findRepoFile}=await load();
  const files=[{name:'src/App.js',code:' M'},{name:'ui/x.css',code:'??'}];
  assert.equal(findRepoFile(files,'src\\app.js').name,'src/App.js');
  assert.equal(findRepoFile(files,'pkg/ui/x.css').name,'ui/x.css');
  assert.equal(findRepoFile(files,'yok.js'),null);
  assert.equal(findRepoFile(null,'a.js'),null);
});

test('renderDiffPreviewHtml eklenen/silinen satırları, başlığı ve Git’te aç düğmesini modern biçimde üretir',async()=>{
  const {renderDiffPreviewHtml,fileLink}=await load();
  assert.match(fileLink('office.cjs'),/data-diff-hover="office\.cjs"/);
  const diff=[
    'diff --git a/office.cjs b/office.cjs',
    'index 1111111..2222222 100644',
    '--- a/office.cjs',
    '+++ b/office.cjs',
    '@@ -10,2 +10,3 @@',
    ' const a = 1;',
    '-const oldLine = true;',
    '+const newLine = true;',
    '+const extra = 2;'
  ].join('\n');
  const html=renderDiffPreviewHtml({name:'office.cjs',diffText:diff,isNew:false},'office.cjs');
  assert.match(html,/<strong>office\.cjs<\/strong>/);
  assert.match(html,/class="is-add">\+2<\/i>/);
  assert.match(html,/class="is-del">-1<\/i>/);
  assert.match(html,/class="hdp-line is-hunk"/);
  assert.match(html,/class="hdp-line is-add">\+const newLine = true;<\/span>/);
  assert.match(html,/class="hdp-line is-del">-const oldLine = true;<\/span>/);
  assert.match(html,/data-action="gitFile"/);
  assert.doesNotMatch(html,/diff --git/);
});
