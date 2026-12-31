const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('custom_components/nc_cookbook/panel/index.html', 'utf8');
const source = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const calls = [];
const hass = {
  language:'en',
  fetchWithAuth: async (...args) => { calls.push(args); return {ok:true}; },
  callWS: async msg => { calls.push(msg); return {path:'/signed-image'}; }
};
const element = () => ({addEventListener(){}, style:{}, classList:{add(){}, remove(){}}, value:'', querySelectorAll(){return [];}});
const context = {console, URL, navigator:{language:'en'}, setTimeout, clearTimeout, setInterval, clearInterval,
  window:{parent:{document:{querySelector:()=>({hass})}},addEventListener(){}},
  document:{addEventListener(){}, getElementById:element, querySelectorAll:()=>[], documentElement:{style:{setProperty(){}}}}
};
vm.createContext(context);
vm.runInContext(source, context);
(async()=>{
  await context.proxyFetch('recipes');
  assert.equal(calls[0][0], '/api/nc_cookbook/recipes');
  await context.proxyWrite('recipes', 'POST', {name:'Soup'});
  assert.equal(calls[1][1].method, 'POST');
  assert.equal(JSON.parse(calls[1][1].body).name, 'Soup');
  const img = {isConnected:true,style:{}};
  await context.setRecipeImage(img, 'test-id');
  assert.equal(calls[2].type, 'auth/sign_path');
  assert.equal(img.src, '/signed-image');
  await context.setRecipeImage({isConnected:true,style:{}}, 'test-id');
  assert.equal(calls.length, 3, 'a photo shown twice is signed once');
  let answer; const slow = {isConnected:true,style:{}};
  hass.callWS = msg => msg.path.includes('step-images/old') ? new Promise(done=>{answer=done;}) : Promise.resolve({path:'/signed-new'});
  const late = context.setStepImage(slow, 'old');
  await context.setStepImage(slow, 'new');
  answer({path:'/signed-old'}); await late;
  assert.equal(slow.src, '/signed-new', 'a late answer does not replace the photo of the current step');
  const collected = context.collectSteps([{text:'Cut',photo:'a'},{text:'',photo:''},{text:'Cook\n\n Stir ',photo:'b'},{text:'Eat',photo:''}]);
  assert.deepEqual([Array.from(collected.steps), Array.from(collected.photos)], [['Cut','Cook','Stir','Eat'],['a','b','','']]);
  const times = text => Array.from(context.timesIn(text));
  assert.deepEqual(times('Mischen und ca. 5 min kochen.'), [300]);
  assert.deepEqual(times('Alles für 40 – 60 Minuten köcheln, dann 1,5 Stunden ruhen.'), [2400, 5400]);
  assert.deepEqual(times('1/2 Stunde quellen lassen, 3 Minzblätter, 200 ml, 2 Handvoll'), []);
  assert.deepEqual(times('Bake 1 hour, rest 10 mins'), [3600, 600]);
  assert.deepEqual(Array.from(context.ingredientsIn('Bohnen, Tofu, Linsen reingeben.', ['500g frische Bohnen','1 Dose Berglinsen','250g Tofu','1 Zwiebel'])), ['500g frische Bohnen','1 Dose Berglinsen','250g Tofu']);
  assert.deepEqual(Array.from(context.ingredientsIn('Zwiebeln und Knoblauch in etwas Öl anbraten, Paprika oder Pilze dazu, zu Pulver mahlen.', ['3 Zwiebel(n)','2 Knoblauchzehe(n)','3 EL Agavendicksaft (oder andere Süße)','etwas Öl zum Braten','1 Paprikaschote(n)','1 EL Paprikapulver','200 ml Brühe'])), ['3 Zwiebel(n)','2 Knoblauchzehe(n)','etwas Öl zum Braten','1 Paprikaschote(n)']);
  assert.ok(!source.includes('fetch(api('));
  assert.ok(!source.includes('config.json'));
  console.log('Frontend: authenticated reads/writes, signed images and syntax OK');
})().catch(e=>{console.error(e); process.exitCode=1;});
