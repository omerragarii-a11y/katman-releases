const test=require('node:test');
const assert=require('node:assert/strict');
const {cliInfo}=require('../engine.cjs');

const claude={engine:'claude',model:'opus',effort:'medium'};
const texts=list=>list.map(x=>x.info?x.info.text:x);

test('claude init olayı CLI yükledi ve gerçek model adımlarını üretir', () => {
  const out=texts(cliInfo(claude,{type:'system',subtype:'init',model:'claude-opus-5-5',mcp_servers:[],tools:['Read','mcp__x__y'],plugins:new Array(10).fill({}),skills:new Array(382).fill('s')},{}));
  assert.equal(out[0],'CLI yükledi: 0 MCP sunucusu (1 araç) · 10 plugin · 382 skill');
  assert.match(out[1],/^Gerçek model: claude-opus-5-5 ✓ \(opus takma adı çözüldü\) · effort: medium/);
});

test('ara token satırı aynı mesaj için bir kez yazılır ve birleştirilebilir işaretlenir', () => {
  const state={},e={type:'assistant',message:{id:'m1',usage:{input_tokens:2,output_tokens:8,cache_read_input_tokens:0,cache_creation_input_tokens:26600},content:[]}};
  const first=cliInfo(claude,e,state);
  assert.equal(first[0].info.text,'Token kullanımı: 2 girdi (önbellek: 0 okuma, 26.6k yazma) · 8 çıktı · ara değer');
  assert.equal(first[0].info.merge,true);
  assert.deepEqual(cliInfo(claude,e,state),[]);
});

test('sonuç olayı maliyetli son token satırı üretir', () => {
  const [x]=cliInfo(claude,{type:'result',total_cost_usd:0.2764,usage:{input_tokens:6,output_tokens:1600,cache_read_input_tokens:53400,cache_creation_input_tokens:29100}},{});
  assert.equal(x.info.text,'Token kullanımı: 6 girdi (önbellek: 53.4k okuma, 29.1k yazma) · 1.6k çıktı · $0.276');
});

test('thinking bloğu düşünme etkinliği, hatalı araç sonucu başarısız adım verir', () => {
  assert.deepEqual(cliInfo(claude,{type:'assistant',message:{id:'m2',content:[{type:'thinking',thinking:'...'}]}},{}),['Yanıt hazırlanıyor']);
  const [x]=cliInfo(claude,{type:'user',message:{content:[{type:'tool_result',is_error:true,content:'ENOENT  dosya yok'}]}},{});
  assert.equal(x.info.text,'Araç başarısız: ENOENT dosya yok');
});

test('bozuk veya ilgisiz olaylar sessizce boş döner', () => {
  assert.deepEqual(cliInfo(claude,{type:'system',subtype:'init'},{}).length,1);
  assert.deepEqual(cliInfo({engine:'codex'},{type:'item.started'},{}),[]);
  assert.deepEqual(cliInfo(claude,{type:'result'},{}),[]);
});
