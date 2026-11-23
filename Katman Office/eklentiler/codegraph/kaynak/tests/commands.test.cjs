const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../ui/commands.js');

test('parseCommand komutu ve argümanı ayırır',async()=>{
  const {parseCommand}=await load();
  assert.deepEqual(parseCommand('/plan giriş ekranını düzelt'),{name:'plan',arg:'giriş ekranını düzelt'});
  assert.deepEqual(parseCommand('/yeni'),{name:'yeni',arg:''});
  assert.deepEqual(parseCommand('  /DURDUR  '),{name:'durdur',arg:''});
  assert.deepEqual(parseCommand('/yardım'),{name:'yardim',arg:''});
});

test('parseCommand düz metni ve yolları komut saymaz',async()=>{
  const {parseCommand}=await load();
  assert.equal(parseCommand('merhaba'),null);
  assert.equal(parseCommand('/src/app.js dosyasını düzelt'),null);
  assert.equal(parseCommand('/README.md oku'),null);
  assert.equal(parseCommand(''),null);
});

test('parseCommand bilinmeyen komutu ham adıyla döner',async()=>{
  const {parseCommand}=await load();
  assert.deepEqual(parseCommand('/xyz bir şey'),{name:'',raw:'xyz'});
});

test('commandQuery yalnız boşluksuz /kelime iken öneri sorgusu verir',async()=>{
  const {commandQuery}=await load();
  assert.equal(commandQuery('/pl'),'pl');
  assert.equal(commandQuery('/'),'');
  assert.equal(commandQuery('/plan metin'),null);
  assert.equal(commandQuery('selam'),null);
});

test('filterCommands önek ile süzer, Türkçe ı/i farkını yok sayar',async()=>{
  const {filterCommands}=await load();
  assert.deepEqual(filterCommands('d').map(c=>c.name),['durdur']);
  assert.deepEqual(filterCommands('YARDIM').map(c=>c.name),['yardim']);
  assert.equal(filterCommands('').length,5);
});

test('helpText tüm komutları listeler',async()=>{
  const {helpText,COMMANDS}=await load();
  const text=helpText();
  for(const c of COMMANDS)assert.match(text,new RegExp('/'+c.name));
});
