const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');
const root = fs.existsSync(path.join(__dirname, '../dist/index.html')) ? path.join(__dirname, '../dist') : path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ratings = fs.readFileSync(path.join(root, 'movie-ratings.js'), 'utf8');
const ui = require(path.join(root, 'ui.js'));
const actual = name => html.match(new RegExp('(?:async )?function ' + name + '\\([\\s\\S]*?\\n}'))[0];
const listKey = 'aether_v2_watchlist';
const histKey = 'aether_v2_history';
const movie = (id, extra = {}) => ({id, type:'movie', title:'Film '+id, status:'finished', ...extra});
const tv = {id:1, type:'tv', title:'Series 1', status:'finished'};

test('15 minutes for features, final quarter for shorts, no near-end rule for shows', () => {
  for (const [duration, threshold] of [[10800,9900],[7200,6300],[3600,2700],[1200,900],[200,150]]) {
    assert.equal(ui.movieFinished(null, {duration,position:threshold-1}),false);
    assert.equal(ui.movieFinished(null, {duration,position:threshold}),true);
    assert.equal(ui.watchStatusFromProgress('tv',1,1,null,{duration,position:threshold,progress:99}),'watching');
  }
  assert.equal(ui.movieFinished(null,{position:6300,progress:87.5}),true);
  for (const duration of [0,-1,undefined,Infinity,NaN]) {
    assert.equal(ui.movieFinished(null,{duration,position:5}),false);
  }
  assert.equal(ui.movieFinished(null,{duration:600,position:0}),false);
  assert.equal(ui.movieFinished({runtime:90},{duration:7200,position:5300}),false);
});

function memory(list, history = []) {
  const map = new Map([[listKey, JSON.stringify(list)],[histKey, JSON.stringify(history)]]);
  return {getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,String(v)), removeItem:k=>map.delete(k),
    list:()=>JSON.parse(map.get(listKey))};
}

function page(localStorage, playing=false) {
  const nodes = new Map(), events = {};
  const make = () => ({
    children:[], hidden:false, open:false, attrs:{}, focus(){}, setAttribute(k,v){this.attrs[k]=v;},
    removeAttribute(k){delete this.attrs[k];}, append(b){this.children.push(b);},
    querySelector(){return make();}, showModal(){this.open=true;}, close(){this.open=false;},
    classList:{contains:()=>playing}
  });
  const get = id => { if(!nodes.has(id)) nodes.set(id,make()); return nodes.get(id); };
  const c = vm.createContext({StreamUI:ui, localStorage, IMG:'', document:{getElementById:get,createElement:make},
    window:{addEventListener:(event,fn)=>events[event]=fn}, syncToServer(){},
    loadWatchlist(){c.watchlist = c.readWatchlist();}});
  vm.runInContext(['readSourceSetting','readHistory','readWatchlist'].map(actual).join('\n')+'\n'+ratings,c);
  c.loadWatchlist();
  const app = c.window.StreamRatings;
  app.start('viewer');
  const dialog = get('movie-rating');
  return {app, dialog, get, events,
    title:()=>get('movie-rating-title').textContent,
    score:n=>get('movie-rating-scores').children[n-1].onclick({detail:1}),
    closePlayer(id){playing=false; app.prompt(id);}};
}

test('only unrated finished movies enter the queue, most recent first, and valid scores do not repeat', () => {
  const storage = memory([tv,movie(1),movie(2,{manualStatus:true}),movie(3,{userRating:4}),
    movie(4,{status:'watching'}),movie(5,{status:'want'}),movie(1)],
    [{type:'tv',id:1,meta:{}},{type:'movie',id:2,meta:{}}]);
  const f = page(storage);
  assert.equal(f.dialog.open,true);
  assert.equal(f.title(),'Film 2');
  assert.equal(f.get('movie-rating-count').textContent,'1 of 2');
  f.score(10);
  assert.equal(f.title(),'Film 1');
  f.score(1);
  assert.equal(f.dialog.open,false);
  assert.deepEqual(storage.list().map(x=>x.userRating),[undefined,1,10,4,undefined,undefined,1]);
  assert.equal(page(storage).dialog.open,false);
  assert.deepEqual(storage.list()[0],tv);
});

test('skip and rate later defer until the next visit, and editing does not open the rest of the queue', () => {
  const storage = memory([movie(1),movie(2),movie(3,{userRating:7})]);
  const f = page(storage);
  f.get('movie-rating-skip').onclick();
  assert.equal(f.title(),'Film 2');
  f.get('movie-rating-later').onclick();
  f.app.onSync('viewer');
  assert.equal(f.dialog.open,false);
  f.app.control(storage.list()[2]).onclick();
  assert.equal(f.title(),'Film 3');
  f.score(8);
  assert.equal(storage.list()[2].userRating,8);
  assert.equal(f.dialog.open,false);
  assert.equal(page(storage).get('movie-rating-count').textContent,'1 of 2');
});

test('no prompt while playing or after an incomplete movie, then only the just-finished title on exit', () => {
  const storage = memory([movie(1),movie(2,{status:'watching'}),movie(3),tv]);
  const f = page(storage,true);
  assert.equal(f.dialog.open,false);
  f.closePlayer(2);
  assert.equal(f.dialog.open,false);
  f.closePlayer(3);
  assert.equal(f.title(),'Film 3');
  f.score(6);
  assert.equal(f.dialog.open,false);
  f.closePlayer(3);
  assert.equal(f.dialog.open,false);
  assert.equal(page(storage).title(),'Film 1');
});

test('legacy progress can be rated, while a manual override or a newer change from another tab wins', () => {
  const hist = [1,2].map(id=>({id,type:'movie',meta:{},position:6400,progress:6400/7200*100}));
  const storage = memory([movie(1,{status:'watching'}),movie(2,{status:'want',manualStatus:true})],hist);
  const f = page(storage);
  assert.equal(f.title(),'Film 1');
  f.score(5);
  assert.equal(storage.list()[0].status,'finished');
  assert.equal(f.dialog.open,false);
  assert.equal(storage.list()[1].status,'want');
  const newer = memory([movie(6)]);
  const before = page(newer);
  newer.setItem(listKey,JSON.stringify([movie(6,{userRating:8})]));
  before.score(3);
  assert.equal(newer.list()[0].userRating,8);
  assert.equal(before.dialog.open,false);
});

test('only integer scores on finished movies count, and newer account scores survive a merge', () => {
  for (const userRating of [0,11,-2,2.5,'5',null]) assert.equal(ui.movieRating(movie(1,{userRating})),null);
  assert.equal(ui.movieRating({...tv,userRating:7}),null);
  assert.equal(ui.movieRating(movie(1,{status:'watching',userRating:7})),null);
  const old = {watchlist:[movie(1,{userRating:4,ratedAt:10})]};
  const latest = {watchlist:[movie(1,{userRating:9,ratedAt:12})]};
  assert.equal(ui.mergeAppData(old,latest).data.watchlist[0].userRating,9);
  assert.equal(ui.mergeAppData(latest,old).data.watchlist[0].userRating,9);
});

test('an interrupted cloud write recovers only the affected movies and clears the marker after success', async () => {
  const storage = memory([movie(1),movie(2,{userRating:9,ratedAt:12}),movie(3)]);
  const remote = {watchlist:[movie(1,{status:'watching'}),movie(2,{userRating:4,ratedAt:10}),tv,movie(4)]};
  const writes=[];
  let offline = true;
  storage.setItem('sl_synced_uid','viewer');
  for(const id of [1,2]) ui.markMoviePending(storage,id);
  const c = vm.createContext({StreamUI:ui,localStorage:storage,currentUser:{id:'viewer'},syncQueue:Promise.resolve(),
    loadWatchlist(){}, loadHistory(){}, loadSources(){}, loadSportsSources(){},renderSportsSourceSettings(){},
    updateProfileButton(){},setSyncStatus(){},
    supabaseClient:{from:()=>({
      select:()=>({eq:()=>({maybeSingle:async()=>({data:{app_data:remote}})})}),
      upsert:async row=>{writes.push(row.app_data);return {error:offline};}
    })}
  });
  vm.runInContext(['readSourceSetting','getAppData','loadFromServer','syncToServer'].map(actual).join('\n'),c);
  await c.loadFromServer(false);
  const list=storage.list();
  assert.deepEqual(list.map(x=>x.id),[1,2,1,4]);
  assert.equal(list[0].status,'finished');
  assert.equal(list[1].userRating,9);
  assert.deepEqual(list[2],tv);
  assert.ok(storage.getItem('sl_pending_movies:viewer'));
  offline = false;
  await c.syncToServer();
  assert.equal(writes.at(-1).watchlist[1].userRating,9);
  assert.equal(storage.getItem('sl_pending_movies:viewer'),null);
});
