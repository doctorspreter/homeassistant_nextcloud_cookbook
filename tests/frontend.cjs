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
const elements = {};
const element = () => ({addEventListener(){}, style:{}, classList:{add(){}, remove(){}}, value:'', querySelectorAll(){return [];}});
const context = {console, URL, navigator:{language:'en'}, setTimeout, clearTimeout, setInterval, clearInterval,
  window:{parent:{document:{querySelector:()=>({hass})}},addEventListener(){}},
  document:{addEventListener(){}, getElementById:id=>elements[id]??=element(), querySelectorAll:()=>[], documentElement:{style:{setProperty(){}}}}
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

  // Timers on devices: Kitchen is a voice assistant, Porch is offline.
  const run = code => vm.runInContext(code, context);
  const settle = () => new Promise(done=>setTimeout(done, 5));
  let rings = 0, sent = [], answers = true; const listeners = {}, stopped = [];
  context.ring = () => { rings++; };
  run('beep=ring; renderCookTimers=()=>{}; setRecipeImage=()=>{}; setStepImage=()=>{}; showToast=text=>{lastToast=text;}; var lastToast="";');
  hass.states = {'timer_list.kitchen':{state:'0'}, 'assist_satellite.kitchen':{state:'idle'}, 'timer_list.porch':{state:'0'}, 'assist_satellite.porch':{state:'unavailable'}, 'timer_list.hall':{state:'0'}};
  hass.entities = {'timer_list.kitchen':{device_id:'k'}, 'assist_satellite.kitchen':{device_id:'k'}, 'timer_list.porch':{device_id:'p'}, 'assist_satellite.porch':{device_id:'p'}};
  hass.devices = {k:{name:'Voice', name_by_user:'Kitchen'}, p:{name:'Porch'}};
  hass.callWS = async msg => {
    sent.push([msg.service, msg.target.entity_id, msg.service_data.timer_id]);
    if(!answers) throw new Error('offline');
    return {response:{[msg.target.entity_id]:{timer_id:'id-'+msg.target.entity_id}}};
  };
  hass.connection = {subscribeMessage: async (listener, msg) => { listeners[msg.entity_id]=listener; return ()=>stopped.push(msg.entity_id); }};
  const timer = (status, more={}) => ({timer_id:'id-timer_list.kitchen', name:'Soup step 1', status, created_duration:300, remaining:200, ...more});
  const change = (status, more, entity='timer_list.kitchen') => listeners[entity]({type:'change', event_type:status, timer:timer(status, more)});
  const open = devices => { sent=[]; rings=0; run(`clearInterval(cookTick); cookTick=null; cookTimers=[]; currentRecipeData={name:'Soup'}; cookSteps=['Cook 5 min','Rest 10 min']; timerDevices=${JSON.stringify(devices)}; watchDevices();`); };
  const only = () => run('cookTimers.length===1 && cookTimers[0]');

  open(['timer_list.kitchen']);
  assert.equal(run("deviceName('timer_list.kitchen')"), 'Kitchen');
  run('startCookTimer(0,300)'); change('active'); await settle();
  assert.deepEqual(sent, [['create_timer','timer_list.kitchen',undefined]]);
  assert.equal(only().links['timer_list.kitchen'], 'id-timer_list.kitchen', 'report and answer belong to one timer');
  change('paused', {remaining:150});
  assert.equal(only().left, 150, 'pausing by voice pauses the display');
  change('active', {remaining:150});
  assert.equal(only().left, null);
  assert.equal(sent.length, 1, 'changes made on the only device are not sent back');
  change('finished', {remaining:0});
  assert.deepEqual([only().done, rings], [true, 0], 'the device rings, the browser stays silent');

  open(['timer_list.kitchen']);
  run('startCookTimer(0,300)'); await settle();
  hass.states['assist_satellite.kitchen'].state='unavailable'; change('finished');
  assert.equal(rings, 1, 'a device that went offline cannot ring');
  hass.states['assist_satellite.kitchen'].state='idle';

  open(['timer_list.kitchen']);
  run('startCookTimer(0,300)'); await settle();
  change('cancelled');
  assert.equal(run('cookTimers.length'), 0, 'stopped by voice');
  run('startCookTimer(0,300)'); await settle(); run('removeCookTimer(cookTimers[0])');
  assert.deepEqual(sent.at(-1), ['cancel_timer','timer_list.kitchen','id-timer_list.kitchen']);
  run('startCookTimer(0,300); removeCookTimer(cookTimers[0])'); await settle();
  assert.equal(sent.filter(s=>s[0]==='cancel_timer').length, 2, 'removed before the device answered');

  open(['timer_list.kitchen']);
  listeners['timer_list.kitchen']({type:'timers', timers:[timer('active'), timer('active',{timer_id:'x',name:'Pasta'}), timer('finished',{timer_id:'y',name:'Soup step 2'})]});
  assert.equal(only().step, 0, 'a timer left running reappears, others are ignored');
  listeners['timer_list.kitchen']({type:'timers', timers:[]});
  assert.equal(Object.keys(only().links).length, 0, 'a timer lost by Home Assistant goes on in the browser');
  run('cookTimers[0].end=Date.now()-1; tickCookTimers()');
  assert.equal(rings, 1);

  open(['timer_list.kitchen']);
  run('startCookTimer(0,300)'); await settle();
  run('cookTimers[0].end=Date.now()-1000; tickCookTimers()');
  assert.equal(rings, 0, 'waits for the report of the device');
  run('cookTimers[0].end=Date.now()-4000; tickCookTimers()');
  assert.equal(rings, 1, 'rings itself when no report arrives');

  open(['timer_list.kitchen','timer_list.hall']);
  run('startCookTimer(0,300)'); await settle();
  change('paused', {remaining:100});
  assert.deepEqual(sent.at(-1), ['pause_timer','timer_list.hall','id-timer_list.hall'], 'the other device follows');
  change('paused', {timer_id:'id-timer_list.hall', remaining:100}, 'timer_list.hall');
  assert.equal(sent.length, 3, 'and its report is not sent back');
  change('cancelled');
  assert.deepEqual(sent.at(-1), ['cancel_timer','timer_list.hall','id-timer_list.hall']);

  open(['timer_list.porch']);
  run('startCookTimer(0,300)'); await settle();
  assert.deepEqual([sent.length, run('lastToast')], [0, 'Porch is not reachable, the timer runs here']);
  run('cookTimers[0].end=Date.now(); tickCookTimers()');
  assert.equal(rings, 1);
  open(['timer_list.kitchen']); answers=false;
  run('startCookTimer(0,300)'); await settle();
  assert.equal(Object.keys(only().links).length, 0, 'a failed start leaves a browser timer');
  answers=true; open([]);
  run('startCookTimer(0,300)'); await settle();
  assert.equal(sent.length, 0, 'without devices nothing changes');
  open(['timer_list.kitchen']); await settle(); stopped.length=0;
  run('startCookTimer(0,300)'); await settle(); run('closeCookMode()'); await settle();
  assert.deepEqual([sent.length, stopped], [1, ['timer_list.kitchen']], 'closing cook mode keeps the timer on the device');
  run('clearInterval(cookTick)');
  console.log('Frontend: authenticated reads/writes, signed images and syntax OK');
})().catch(e=>{console.error(e); process.exitCode=1;});
