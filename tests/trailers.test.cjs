const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const base = fs.existsSync(__dirname+'/../dist/index.html') ? '../dist/' : '../';
const source = fs.readFileSync(__dirname+'/'+base+'trailers.js','utf8');
function fixture(){
  const nodes = {}, players = [], timers = new Set();
  class Element {
    constructor(text,value){this.text=text; this.value=value; this.parentElement={};}
    setAttribute(k,v){this[k]=v;}
    toggleAttribute(k,v){this[k]=v;}
    focus(){}
    append(el){this.firstChild=el;}
    replaceChildren(...items){this.items=items;this.firstChild=items[0];this.value=items[0]?.value;}
    get selectedOptions(){return this.items.filter(el=>el.value===this.value);}
  }
  class Player {
    constructor(frame,{events}){this.frame=frame;this.events=events;this.actions=[];players.push(this);}
    unMute(){this.actions.push('sound');}
    playVideo(){this.actions.push('play');}
    destroy(){this.actions.push('destroy');}
    ready(){this.events.onReady({target:this});}
  }
  const ctx={window:{YT:{Player},requestIdleCallback:fn=>fn()},navigator:{},location:{origin:'https://example.com'},
    requestAnimationFrame:fn=>fn(),Option:Element,document:{getElementById:id=>nodes[id] ||= new Element(),createElement:()=>new Element()},
    setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)};
  vm.runInNewContext(source,ctx);
  return {api:ctx.StreamTrailers,players,button:nodes['modal-trailer-btn'],select:nodes['trailer-select'],nodes,
    timeout(){for(const fn of [...timers]){timers.delete(fn);fn();}}};
}
const flush = () => new Promise(resolve=>setImmediate(resolve));
const video = (key,name='Official Trailer',type='Trailer')=>({site:'YouTube',type,key,name,official:true,iso_639_1:'en'});
const first=video('aaaaaaaaaaa'), second=video('bbbbbbbbbbb','Trailer 2');
test('button order and no automatic playback during preparation', async()=>{
  const html=fs.readFileSync(__dirname+'/'+base+'index.html','utf8');
  assert.match(html,/id="modal-play-btn"[^\n]+\s+<button [^\n]+id="modal-watchlist-btn"[^\n]+\s+<button [^\n]+id="modal-trailer-btn"[^>]*>🎬<\/button>/);
  const {api,players,button,select}=fixture();
  api.prepare('movie',1,'Film','2026',[video('ccccccccccc','Teaser','Teaser'),first,first,video('invalid')]);
  await flush();
  const p=players[0]; p.ready();
  assert.equal(select.items.length,2); assert.equal(select.value,first.key);
  assert.equal(p.frame.allowFullscreen,true); assert.deepEqual(p.actions,[]);
  button.onclick();assert.deepEqual(p.actions,['sound','play']);
  assert.ok(api.back());assert.equal(p.actions.at(-1),'destroy');
  assert.equal(api.back(),false);
});
test('season selection ignores stale results, prefers season, then falls back to series',async()=>{
  const {api,players,button,select}=fixture();
  api.prepare('tv',2,'Show','2024',[first,video('ccccccccccc','Season 1 Trailer')]);
  api.season(1);api.season(2);api.seasonVideos(1,[first]);api.seasonVideos(2,[second]);
  await flush();assert.equal(select.value,second.key);assert.equal(select.items.length,2);
  button.onclick();players.at(-1).events.onError();await flush();assert.equal(select.value,first.key);
  const p=players.at(-1);api.reset();p.ready();assert.deepEqual(p.actions,['destroy']);
});
test('stall retries once and manual switching cancels old callbacks',async()=>{
  const {api,players,button,select,timeout}=fixture();
  api.prepare('movie',1,'Film','2026',[first,second]);
  await flush();players[0].ready();button.onclick();timeout();await flush();
  assert.equal(select.value,second.key);players[1].ready();timeout();await flush();assert.equal(players.length,2);
  select.value=first.key;select.onchange();await flush();players[1].events.onError();
  assert.equal(select.value,first.key);players[2].ready();players[2].events.onStateChange({data:1});timeout();
  assert.equal(players.length,3);
});
test('missing trailers offer title and year search without touching playback',async()=>{
  const {api,button,nodes,players}=fixture();
  api.prepare('movie',1,'A & B','2026',[],async()=>null);
  button.onclick();await flush();assert.equal(players.length,0);
  assert.equal(new URL(nodes['trailer-link'].href).searchParams.get('search_query'),'A & B 2026 official trailer');
});
