const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const appRoot = fs.existsSync(path.join(__dirname,'../dist/index.html')) ? path.join(__dirname,'../dist') : path.join(__dirname,'..');
const ui = require(path.join(appRoot,'ui.js'));
const html = fs.readFileSync(path.join(appRoot,'index.html'),'utf8');
function actual(name) {
  const match = html.match(new RegExp(`(?:async )?function ${name}\\([^\\n]*\\)[ \\t]*\\{[\\s\\S]*?\\n}`));
  assert.ok(match,name); return match[0];
}
function element() {
  const el = { style:{}, value:'', textContent:'', children:[], disabled:false, focus(){}, scrollTop:0, scrollLeft:0 };
  const classes = new Set();
  el.classList = {add(...names){names.forEach(n=>classes.add(n));},remove(...names){names.forEach(n=>classes.delete(n));},contains:n=>classes.has(n),toggle(n,on){if(on===undefined)on=!classes.has(n);on?classes.add(n):classes.delete(n);}};
  el.querySelector = () => element();
  el.appendChild = child => el.children.push(child);
  Object.defineProperty(el,'innerHTML',{get(){return el.content||'';},set(value){el.content=value;el.children=[];}});
  return el;
}

test('TV filtering never turns a TV result into a movie; TV genres map correctly',()=>{
  const data=[{id:1,media_type:'movie',genre_ids:[28],release_date:'2026-05-01'},{id:2,media_type:'tv',genre_ids:[10759],first_air_date:'2026-02-01'},{id:3,media_type:'person'}];
  assert.deepEqual(ui.filterResults(data,{type:'tv',genre:'28',year:'2026'}).map(x=>x.id),[2]);
  assert.equal(ui.mediaType({first_air_date:'2026-01-01'}),'tv');
  assert.deepEqual(ui.filterResults(data,{type:'movie'}).map(x=>x.id),[1]);
});
test('query filters honor rating, year and newest sorting',()=>{
  const data=[{id:1,popularity:10,vote_average:9,release_date:'2020-01-01'},{id:2,popularity:20,vote_average:7,release_date:'2026-01-01'}];
  assert.deepEqual(ui.filterResults(data,{sort:'vote_average.desc'}).map(x=>x.id),[1,2]);
  assert.deepEqual(ui.filterResults(data,{sort:'primary_release_date.desc'}).map(x=>x.id),[2,1]);
  assert.deepEqual(ui.filterResults(data,{year:'2020'}).map(x=>x.id),[1]);
});
test('profile parsing rejects malformed data before settings can be written',()=>{
  for(const data of [null,[],{}, {aether_v2_watchlist:'{}'}, {aether_v2_history:'[{}]'}, {sl_search_recents:[{}]}, {aether_v2_theme:'broken'}, {sl_skip_timeout:'-1'}, {streamlocal_sports_sources:[{name:'Unsafe',url:'javascript:alert(1)'}]}]) assert.throws(()=>ui.parseProfile(data));
  const data = ui.parseProfile({aether_v2_watchlist:'[]',aether_v2_theme:'light',aether_v2_style:'modern',sl_skip_timeout:'0',sl_remember_source:'false'});
  assert.equal(data.sl_skip_timeout,'0'); assert.equal(data.aether_v2_watchlist,'[]');
  assert.equal(data.aether_v2_style,'modern');
});
test('legacy profiles and custom sources import, while unrelated keys are ignored',()=>{
  const sources=[{name:'My source',movie:'https://example.com/movie/{id}',tv:''}];
  const parsed=ui.parseProfile({aether_v3_sources:JSON.stringify(sources),sl_sources_revision:'20261021',sl_admin_key:'must not import'});
  assert.deepEqual(JSON.parse(parsed.aether_v3_sources),sources);
  assert.equal(parsed.sl_admin_key,undefined);
});
test('display strings and custom URLs cannot inject markup or executable protocols',()=>{
  assert.equal(ui.escapeHTML('<img src=x onerror="bad()">'), '&lt;img src=x onerror=&quot;bad()&quot;&gt;');
  for(const url of ['javascript:alert(1)','data:text/html,hello','https://user:password@example.com','not a URL']) assert.equal(ui.validURL(url),false);
  assert.equal(ui.validURL('https://example.com/{id}'),true);
});
test('a newer search supersedes an in-flight search and uses the typed TV endpoint',async()=>{
  const elements = Object.fromEntries(['filter-type','filter-genre','filter-year','filter-sort','full-search-grid','view-search','search-load-more','search-summary','search-page-error','clear-search-filters'].map(id=>[id,element()]));
  elements['full-search-grid'].querySelector = () => null;
  elements['full-search-grid'].querySelectorAll = selector => selector === '.media-card' ? elements['full-search-grid'].children : [];
  elements['filter-type'].value='tv'; elements['filter-sort'].value='popularity.desc';
  const requests=[]; const context=vm.createContext({StreamUI:ui,isSearching:false,fullSearchRequestId:0,currentSearchPage:1,browseCategoryMode:'',fullSearchQuery:'old',searchInput:{value:'old'},document:{getElementById:id=>elements[id]},removeInfiniteScroll(){},setupInfiniteScroll(){},createMediaCard:item=>({...item,dataset:{}}),tmdb:(endpoint,params)=>new Promise(resolve=>requests.push({endpoint,params,resolve}))});
  vm.runInContext(actual('applySearchFilters'),context);
  const old=vm.runInContext('applySearchFilters(1)',context);
  context.searchInput.value='new'; context.fullSearchQuery='new';
  const latest=vm.runInContext('applySearchFilters(1)',context);
  assert.equal(requests[1].endpoint,'/search/tv');
  requests[1].resolve({page:1,total_pages:1,results:[{id:2,media_type:'tv'}]}); await latest;
  requests[0].resolve({page:1,total_pages:1,results:[{id:1,media_type:'tv'}]}); await old;
  assert.deepEqual(elements['full-search-grid'].children.map(x=>x.id),[2]);
});
test('closed or replaced title dialogs ignore late metadata and recover from failure',async()=>{
  const elements={}; const get=id=>elements[id] ||= element();
  const requests=[];
  const context=vm.createContext({StreamUI:ui,detailRequestId:0,episodeRequestId:0,detailsReturnFocus:null,TMDB_KEY:'test',document:{activeElement:element(),body:{style:{}},getElementById:get},tmdb:()=>new Promise(resolve=>requests.push(resolve)),alert(){},refreshScrollLock(){}});
  vm.runInContext(actual('showDetails')+'\n'+actual('closeDetails'),context);
  const first=vm.runInContext('showDetails(1,"movie")',context);
  const second=vm.runInContext('showDetails(2,"movie")',context);
  requests[1](null); await second;
  assert.equal(get('modal-title').textContent,'Could not load this title');
  requests[0]({title:'Stale title'}); await first;
  assert.equal(get('modal-title').textContent,'Could not load this title');
  const third=vm.runInContext('showDetails(3,"movie")',context);
  vm.runInContext('closeDetails()',context); requests[2]({title:'Closed title'}); await third;
  assert.equal(get('details-modal').classList.contains('open'),false);
});
test('movie and TV favorites with the same numeric ID remain separate',()=>{
  const elements={}; const get=id=>elements[id] ||= element();
  const context=vm.createContext({StreamUI:ui,watchlist:[{id:1,type:'movie',title:'Movie'}],document:{getElementById:get},localStorage:{setItem(){}},findHistoryItem(){},updateModalWatchlist(){},loadWatchlist(){},syncToServer(){}});
  vm.runInContext(actual('toggleWatchlist'),context);
  vm.runInContext('toggleWatchlist(1,"tv","Show",null)',context);
  assert.equal(context.watchlist.length,2);
  vm.runInContext('toggleWatchlist(1,"movie","Movie",null)',context);
  assert.equal(context.watchlist.length,1); assert.equal(context.watchlist[0].type,'tv');
});
test('an episode ending only finishes a show when its final regular episode is known', () => {
  const finale = { last_episode_to_air: { season_number: 2, episode_number: 7 } };
  const played = { position: 0, progress: 100 };
  assert.equal(ui.watchStatusFromProgress('tv', 2, 7, { ...finale, status: 'Returning Series' }, played), 'watching');
  assert.equal(ui.watchStatusFromProgress('tv', 2, 6, { ...finale, status: 'Ended' }, played), 'watching');
  assert.equal(ui.watchStatusFromProgress('tv', 2, 7, { ...finale, status: 'Ended' }, played), 'finished');
  assert.equal(ui.watchStatusFromProgress('tv', 2, 7, null, { ...played, completed: true }), 'finished');
});
test('sports timeouts respect Off and old iframe callbacks cannot advance sources',()=>{
  const elements={}; const get=id=>elements[id] ||= element();
  const overlay=get('player-overlay');overlay.classList.add('open');
  const old=get('player-iframe'); old.cloneNode=()=>({removeAttribute(){},cloneNode:old.cloneNode,replaceWith:old.replaceWith});old.replaceWith=frame=>elements['player-iframe']=frame;
  const timers=[];let loads=0;
  const context=vm.createContext({mediaRequestId:1,playbackMonitor:{stop(){}},failoverTimer:null,document:{getElementById:get},showPlaybackNotice(){},showSportsPlayerHint(){},SPORTS_SOURCES:[{name:'one',url:'https://one.example'}],StreamUI:ui,triedSportsSources:new Set(),getAutoSkip:()=>true,getSkipTimeout:()=>0,clearTimeout(){},setTimeout:fn=>{timers.push(fn);return timers.length;},renderSportsPlayerPanel(){},loadSportsEmbed(){loads++;}});
  vm.runInContext(actual('loadSportsFrame'),context);
  vm.runInContext('loadSportsFrame("https://one.example","one",true)',context);
  assert.equal(timers.length,0);
  const staleError=get('player-iframe').onerror;
  context.getSkipTimeout=()=>8000;
  vm.runInContext('loadSportsFrame("https://two.example","two",true)',context);
  assert.equal(timers.length,1);
  staleError(); assert.equal(loads,0);
  overlay.classList.remove('open'); timers[0](); assert.equal(loads,0);
});
test('localStorage data merges non-destructively with remote account data on sign-in',()=>{
  const local={
    watchlist:[{id:1,type:'movie',title:'Local Movie',status:'watching'},{id:2,type:'tv',title:'Shared Show',status:'finished',manualStatus:true}],
    history:[{id:2,type:'tv',s:2,e:5,progress:60,position:900,meta:{title:'Shared Show'}},{id:9,type:'movie',s:1,e:1,progress:40,position:500,meta:{title:'Local Progress'}}],
    sports_favorites:['nfl:5','nba:2'],
    searches:['Inception','Dune'],
    sports_sources:[{name:'Custom Sports',url:'https://sports.example/{game_id}'}],
    sources:[{id:'cinesrc',name:'CineSrc',movie:'https://cinesrc.st/embed/movie/{id}',tv:''},{name:'My Custom',movie:'https://my.example/m/{id}',tv:''}],
    theme:'light',style:'modern',avatar:'3',last_source:'CineSrc',remember_source:false,auto_skip:true,skip_timeout:12000
  };
  const remote={
    watchlist:[{id:2,type:'tv',title:'Shared Show',status:'watching'},{id:3,type:'movie',title:'Remote Movie',status:'want'}],
    history:[{id:2,type:'tv',s:2,e:3,progress:20,position:200,meta:{title:'Shared Show'}}],
    sports_favorites:['nfl:5'],
    searches:['dune'],
    sports_sources:[],
    sources:[{id:'cinesrc',name:'CineSrc',movie:'https://cinesrc.st/embed/movie/{id}',tv:''}],
    theme:'dark'
  };
  const {data,needsSync}=ui.mergeAppData(local,remote);
  assert.equal(needsSync,true);
  assert.deepEqual(data.watchlist.map(i=>i.id).sort((a,b)=>a-b),[1,2,3]);
  assert.equal(data.watchlist.find(i=>i.id===2).status,'finished');
  assert.equal(data.watchlist.find(i=>i.id===2).manualStatus,true);
  assert.equal(data.history.length,2);
  assert.equal(data.history.find(i=>i.id===2).e,5);
  assert.deepEqual(data.sports_favorites,['nfl:5','nba:2']);
  assert.deepEqual(data.searches,['dune','Inception']);
  assert.equal(data.sports_sources.length,1);
  assert.equal(data.sources.some(s=>s.name==='My Custom'),true);
  assert.equal(data.theme,'dark');
  assert.equal(data.style,'modern');
  assert.equal(data.skip_timeout,12000);
});
