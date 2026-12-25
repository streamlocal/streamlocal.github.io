const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const appRoot = fs.existsSync(path.join(__dirname, '../dist/index.html')) ? path.join(__dirname, '../dist') : path.join(__dirname, '..');
const playback = require(path.join(appRoot, 'playback.js'));

const legacy = playback.defaults.filter(source => source.added === 0).map(({ name, movie, tv }) => ({ name, movie, tv }));
const custom = { name: 'My server', movie: 'https://custom.example/movie/{id}', tv: '' };

test('old saved lists gain the new leaders, retain custom sources and intentional omissions', () => {
  const result = playback.migrateSources([legacy.find(s => s.name === '111Movies'), custom]);
  assert.deepEqual(result.sources.map(s => s.id || s.name),
    ['cinesrc','bingeapi','111movies','vidapi','vidsrc-sh',custom.name]);
  assert.ok(result.removed.includes('vidcore'));
  assert.deepEqual(playback.migrateSources(result.sources, result), result);
});

test('previous catalog upgrades once and drops retired presets with or without IDs', () => {
  const retired = { name: 'MoviesAPI', movie: 'https://moviesapi.to/movie/{id}', tv: 'https://moviesapi.to/tv/{id}/{s}/{e}' };
  const old = playback.defaults.filter(s => s.added !== playback.revision);
  const saved = [old[0], retired, {...custom, id: 'videasy'}, ...old.slice(1)];
  const upgraded = playback.migrateSources(saved, {revision: 20261021});
  assert.deepEqual(upgraded.sources, playback.defaults);
  assert.deepEqual(playback.migrateSources(upgraded.sources, upgraded), upgraded);
  const partial = playback.migrateSources([custom, retired, old[0]], {revision: 20261021, removed: ['111movies']});
  assert.deepEqual(partial.sources.map(s => s.id || s.name), [custom.name,'cinesrc','bingeapi','vidapi','vidsrc-sh']);
  assert.ok(partial.removed.includes('111movies'));
});

test('current user order and deletions survive reloads, and malformed profiles recover', () => {
  const sources = [custom, playback.defaults.find(s => s.id === 'vidapi'), ...legacy];
  const result = playback.migrateSources(sources, { revision: playback.revision, removed: ['cinesrc', 'bingeapi'] });
  assert.deepEqual(result.sources[0], custom);
  assert.equal(result.sources[1].id, 'vidapi');
  assert.equal(result.sources.some(source => source.id === 'cinesrc'), false);
  for (const saved of [null, {}, [], [null, 42, { name: 'broken' }]]) {
    assert.equal(playback.migrateSources(saved).sources[0].id, 'cinesrc');
  }
});

function clock() {
  let now = 0, next = 0;
  const timers = new Map();
  return {
    setTimeout(fn, delay) { const id = ++next; timers.set(id, { at: now + delay, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    tick(ms) {
      const until = now + ms;
      while (true) {
        const entry = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!entry) break;
        timers.delete(entry[0]); now = entry[1].at; entry[1].fn();
      }
      now = until;
    }
  };
}

function fixture(host = 'cinesrc.st', config = {}) {
  const timer = clock(), failures = [], states = [], updates = [];
  const frame = { contentWindow: {} };
  const monitor = playback.createMonitor({ ...timer, onProgress: data => updates.push(data), onFailure: reason => failures.push(reason), onState: state => states.push(state) });
  monitor.start({ url: `https://${host}/movie/123`, media: { id: 123 }, frame, timeout: 8000, autoSkip: true, ...config });
  function send(data, overrides = {}) { monitor.message({ source: frame.contentWindow, origin: `https://${host}`, data, ...overrides }); }
  function progress(time) { send({ type: 'cinesrc:timeupdate', currentTime: time, duration: 3600 }); }
  return { timer, failures, states, updates, frame, monitor, send, progress };
}

test('a loaded iframe with no video still times out for an observable provider', () => {
  const f = fixture(); f.monitor.loaded(); f.timer.tick(8000);
  assert.equal(f.failures.length, 1);
  assert.equal(f.states.includes('playing'), false);
});

test('actual advancing media time replaces the startup deadline with stall detection', () => {
  const f = fixture(); f.monitor.loaded(); f.progress(0); f.progress(1);
  f.timer.tick(8000); assert.equal(f.failures.length, 0);
  f.progress(9); f.timer.tick(19000); assert.equal(f.failures.length, 0);
  f.timer.tick(1000); assert.equal(f.failures.length, 1);
  assert.equal(f.failures[0], 'Playback stopped responding.');
});

test('pause and close cancel fallback; a new play without progress can still fail', () => {
  const f = fixture(); f.monitor.loaded(); f.progress(0); f.progress(1);
  f.send({ type: 'cinesrc:pause' }); f.timer.tick(60000);
  assert.equal(f.failures.length, 0);
  f.send({ type: 'cinesrc:play' }); f.monitor.stop(); f.timer.tick(60000);
  assert.equal(f.failures.length, 0);
  f.send({ type: 'cinesrc:error' }); assert.equal(f.failures.length, 0);
});

test('spoofed origins, old frames, events before navigation, and invalid payloads cannot confirm playback', () => {
  const f = fixture(); f.progress(0); f.progress(1); // before load: ignored
  f.monitor.loaded();
  for (const overrides of [{ origin: 'https://other.example' }, { source: {} }]) {
    f.send({ type: 'cinesrc:timeupdate', currentTime: 1 }, overrides);
    f.send({ type: 'cinesrc:timeupdate', currentTime: 2 }, overrides);
  }
  f.send('not json'); f.send(null); f.send({ type: 'cinesrc:timeupdate', currentTime: '2' });
  f.timer.tick(8000); assert.equal(f.failures.length, 1);
});

test('legacy players are not interrupted just because they lack playback events', () => {
  const f = fixture('custom.example'); f.monitor.loaded(); f.timer.tick(30000);
  assert.equal(f.failures.length, 0); assert.ok(f.states.includes('unverified'));
  const missing = fixture('custom.example'); missing.timer.tick(8000);
  assert.equal(missing.failures.length, 1);
});

test('timeout Off and auto-skip Off disable automatic deadlines', () => {
  for (const config of [{ timeout: 0 }, { autoSkip: false }]) {
    const f = fixture('cinesrc.st', config); f.monitor.loaded(); f.timer.tick(60000);
    assert.equal(f.failures.length, 0);
  }
});

test('BingeAPI tracks duration and advancing time, ignores unrelated messages and respects pause', () => {
  const f = fixture('bingeapi.st');
  f.monitor.loaded();
  const send = (event, info) => f.send({source:'bingeapi_player', event, info});
  send('duration', 120);
  send('time', 1);
  f.send({source:'other', event:'time', info:2});
  assert.ok(!f.states.includes('playing'));
  send('time', 3);
  assert.ok(f.states.includes('playing'));
  assert.deepEqual(f.updates, [{type:'timeupdate', time:3, duration:120}]);
  send('pause', null);
  f.timer.tick(60000);
  assert.equal(f.failures.length, 0);
});

test('MoviesAPI and VixSrc event formats are accepted only for the active media', () => {
  const movies = fixture('moviesapi.to'); movies.monitor.loaded();
  for (const currentTime of [0, 1]) movies.send({ source: 'moviesapi-player', event: 'timeupdate', currentTime });
  assert.ok(movies.states.includes('playing'));
  const vix = fixture('vixsrc.to'); vix.monitor.loaded();
  for (const currentTime of [0, 1]) vix.send({ type: 'PLAYER_EVENT', data: { event: 'timeupdate', video_id: 999, currentTime } });
  assert.equal(vix.states.includes('playing'), false);
  for (const currentTime of [0, 1]) vix.send(JSON.stringify({ type: 'PLAYER_EVENT', data: { event: 'timeupdate', video_id: 123, currentTime } }));
  assert.ok(vix.states.includes('playing'));
});

const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
function actualFunction(name) {
  const match = html.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n}`));
  assert.ok(match, name); return match[0];
}

function watchFixture(type) {
  const storage = new Map();
  const events = {};
  const frame = { contentWindow: {} };
  let reloads = 0;
  const context = vm.createContext({
    URL, StreamPlayback: playback, StreamUI: require(path.join(appRoot, 'ui.js')), setTimeout, clearTimeout,
    currentMedia: { id: 123, type, meta: { title: 'Test title' } }, currentSeason: 2, currentEp: 4, currentSrc: 0,
    SOURCES: playback.defaults,
    window: { addEventListener: (event, fn) => { events[event] = fn; } },
    document: { addEventListener: (event, fn) => { events[event] = fn; }, getElementById: () => ({ style: {} }) },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) },
    loadHistory() {}, loadWatchlist() {}, syncToServer() {}, updatePlayPauseIcon() {}, renderPlayerPanel() {},
    isLastEpisode: () => false
  });
  const run = code => vm.runInContext(code, context);
  const monitorSetup = html.slice(html.indexOf('let mediaRequestId = 0;'), html.indexOf('function showPlaybackNotice('));
  run(['readSourceSetting', 'readHistory', 'findHistoryItem', 'saveHistory', 'buildStreamUrl', 'selectEp', 'stopNextEpTracking']
    .map(actualFunction).join('\n') + '\n' + monitorSetup + '\nfunction showPlaybackNotice() {}');
  context.loadEmbed = () => reloads++;
  context.frame = frame;
  run('playbackMonitor.start({ url: buildStreamUrl(SOURCES[0], currentMedia.type, 123, 2, 4), media: currentMedia, frame, timeout: 0 }); playbackMonitor.loaded()');
  const send = (type, fields = {}) => events.message({
    origin: 'https://cinesrc.st', source: frame.contentWindow, data: { type: 'cinesrc:' + type, ...fields }
  });
  return {
    send, run, events, storage,
    tick: (time) => send('timeupdate', { currentTime: time, duration: 1800 }),
    history: () => JSON.parse(storage.get('aether_v2_history') || '[]'),
    embed: (provider = 0, season = 2, episode = 4) => new URL(run(`buildStreamUrl(SOURCES[${provider}], currentMedia.type, 123, ${season}, ${episode})`)),
    reloads: () => reloads
  };
}

test('CineSrc movie positions save during playback, survive page exit, and restore with CineSrc parameters', () => {
  const f = watchFixture('movie');
  f.tick(180); f.tick(181.5);
  assert.equal(f.history()[0].position, 181.5);
  f.tick(183.7);
  f.events.pagehide();
  assert.equal(f.history()[0].position, 183.7);
  assert.equal(f.embed().searchParams.get('t'), '183');
  assert.equal(f.embed().searchParams.get('continueprompt'), 'false');
  assert.equal(f.embed(1).searchParams.has('t'), false);
  f.send('pause');
  f.send('seeked', { currentTime: 60, duration: 1800 });
  assert.equal(f.embed().searchParams.get('t'), '60');
  f.send('ended');
  assert.equal(f.embed().searchParams.has('t'), false);
});

test('observed playback moves saved movies through My List while honoring manual choices', () => {
  const f = watchFixture('movie');
  const key = 'aether_v2_watchlist';
  f.storage.set(key, JSON.stringify([{ id: 123, type: 'movie', title: 'Test title' }, { id: 123, type: 'tv', status: 'want' }]));
  f.tick(180); f.tick(181.5);
  assert.equal(JSON.parse(f.storage.get(key))[0].status, 'watching');
  f.send('ended');
  assert.deepEqual(JSON.parse(f.storage.get(key)).map(item => item.status), ['finished', 'want']);
  f.storage.set(key, JSON.stringify([{ id: 123, type: 'movie', status: 'want', manualStatus: true }]));
  f.send('ended');
  assert.equal(JSON.parse(f.storage.get(key))[0].status, 'want');
});

test('TV resume picks up the exact episode and follows CineSrc’s in-player episode change', () => {
  const f = watchFixture('tv');
  f.tick(400); f.tick(401);
  assert.equal(f.embed().searchParams.get('t'), '401');
  assert.equal(f.embed(0, 2, 5).searchParams.has('t'), false);
  f.send('nextepisode', { season: 2, episode: 5, internalNavigation: true });
  assert.equal(f.reloads(), 0);
  assert.equal(f.history()[0].e, 5);
  assert.equal(f.embed(0, 2, 5).searchParams.has('t'), false);
  f.tick(9); f.tick(10);
  f.send('pause');
  assert.equal(f.embed(0, 2, 5).searchParams.get('t'), '10');
  assert.equal(f.embed().searchParams.has('t'), false);
});

test('real application migration also handles old cloud sync and exports the updated revision', async () => {
  const storage = new Map([['aether_v4_sources', JSON.stringify(legacy)], ['aether_v2_last_source', 'VidEasy']]);
  const context = vm.createContext({
    StreamUI: require(path.join(appRoot, 'ui.js')), StreamPlayback: playback, DEFAULT_SOURCES: playback.defaults, SOURCES: [], currentSrc: 0, currentUser: { id: 'user' },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) },
    renderSourceSettings() {}, updateProfileButton() {}, syncToServer() {}, loadSportsSources() {}, renderSportsSourceSettings() {}, loadHistory() {}, loadWatchlist() {},
    supabaseClient: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { app_data: { sources: [...legacy, custom] } } }) }) }) }) }
  });
  vm.runInContext(['readSourceSetting', 'persistSourceCatalog', 'loadSources', 'getAppData', 'loadFromServer'].map(actualFunction).join('\n'), context);
  vm.runInContext('loadSources()', context);
  assert.equal(storage.has('aether_v2_last_source'), false);
  assert.equal(context.SOURCES[0].id, 'cinesrc');
  await vm.runInContext('loadFromServer()', context);
  assert.equal(context.SOURCES[0].id, 'cinesrc');
  assert.equal(context.SOURCES.at(-1).name, custom.name);
  assert.equal(vm.runInContext('getAppData().sources_revision', context), playback.revision);
});

test('real app preserves timeout Off and compiles every inline script', () => {
  const context = vm.createContext({ localStorage: { getItem: () => '0' } });
  vm.runInContext(actualFunction('getSkipTimeout'), context);
  assert.equal(vm.runInContext('getSkipTimeout()', context), 0);
  for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1]);
});

test('real automatic fallback tries each source once, stops, and does not remember failures', () => {
  const visited = [], writes = [], notices = [];
  const button = {};
  const context = vm.createContext({
    SOURCES: playback.defaults.slice(0, 3), currentSrc: 0, triedPlaybackSources: new Set([0]),
    playbackMonitor: { stop() {} }, stopNextEpTracking() {}, renderPlayerPanel() {},
    localStorage: { setItem: (...args) => writes.push(args) },
    document: { getElementById: () => ({ style: {} }), querySelector: () => button },
    showPlaybackNotice: text => notices.push(text),
    loadEmbed() { visited.push(context.currentSrc); context.triedPlaybackSources.add(context.currentSrc); }
  });
  vm.runInContext(['tryNextPlaybackSource', 'switchSource'].map(actualFunction).join('\n'), context);
  for (let index = 0; index < 3; index++) vm.runInContext('tryNextPlaybackSource("failed")', context);
  assert.deepEqual(visited, [1, 2]);
  assert.equal(writes.length, 0);
  assert.match(notices[0], /No source started/);
  assert.equal(button.textContent, 'Try again');
});

test('renamed/custom endpoints are retained instead of being replaced by a same-name default', () => {
  const source = { ...custom, name: 'VidEasy' };
  const result = playback.migrateSources([source]);
  assert.deepEqual(result.sources[0], source);
});

test('BingeAPI seeks only once after a verified player message',()=>{
  const calls=[], progress=[];
  const frame={contentWindow:{postMessage:(...args)=>calls.push(args)}};
  const monitor=playback.createMonitor({onState(){},onProgress:data=>progress.push(data.time)});
  monitor.start({url:'https://bingeapi.st/embed/movie/13',frame,resume:125.7});
  monitor.loaded();
  function send(event,info,origin='https://bingeapi.st',source=frame.contentWindow){
    monitor.message({source,origin,data:{source:'bingeapi_player',event,info}});
  }
  send('time',0,'https://example.org');
  send('time',0,undefined,{});
  assert.equal(calls.length,0);
  send('duration',900);
  send('time',1);send('time',2);send('time',125);send('time',126);
  assert.deepEqual(calls,[[{source:'bingeapi_player_command',command:'seek',value:125},'https://bingeapi.st']]);
  assert.deepEqual(progress,[126]);
  monitor.stop();
});
test('VidCore starts from the correct episode and ignores another episode',()=>{
  const f=watchFixture('tv');
  f.tick(179); f.tick(180);
  const idx=playback.defaults.findIndex(p=>p.id==='vidcore');
  assert.equal(f.embed(idx).searchParams.get('startAt'),'180');
  assert.equal(f.embed(idx,2,5).searchParams.has('startAt'),false);
});

test('crossing the movie cutoff persists immediately and leaves the resume timestamp intact', () => {
  const f = watchFixture('movie');
  const list = () => JSON.parse(f.storage.get('aether_v2_watchlist') || '[]');
  f.storage.set('sl_synced_uid','viewer');
  f.storage.set('aether_v2_watchlist', JSON.stringify([
    {id:123, type:'movie', title:'Test title', status:'watching', manualStatus:true},
    {id:123, type:'tv', title:'Same ID', status:'watching'}
  ]));
  const progress = currentTime => f.send('timeupdate', { currentTime, duration:7200 });
  progress(6298);
  progress(6299);
  assert.equal(list()[0].status, 'watching');
  progress(6300);
  assert.equal(list()[0].status, 'finished');
  assert.equal(list()[1].status, 'watching');
  assert.equal(f.history()[0].completed, true);
  assert.equal(f.history()[0].duration, 7200);
  assert.equal(f.history()[0].progress, 87.5);
  assert.equal(f.embed().searchParams.get('t'), '6300');
  assert.ok(JSON.parse(f.storage.get('sl_pending_movies:viewer'))[123]);
  progress(6312);
  f.events.pagehide();
  assert.equal(f.history()[0].position, 6312);
  assert.equal(list().length, 2);
});

test('a finished movie without an existing list entry is recorded once even if the tab closes', () => {
  const f = watchFixture('movie');
  f.tick(3); f.tick(4);
  assert.equal(f.storage.has('aether_v2_watchlist'), false);
  f.tick(1350);
  f.events.pagehide();
  const list = () => JSON.parse(f.storage.get('aether_v2_watchlist'));
  assert.deepEqual(list(), [{id:123,type:'movie',title:'Test title',status:'finished'}]);
  f.send('ended');
  assert.equal(list().length,1);
  const show = watchFixture('tv');
  show.tick(1349); show.tick(1350); show.events.pagehide();
  assert.equal(show.history()[0].completed, undefined);
  show.send('ended');
  assert.equal(show.storage.has('aether_v2_watchlist'), false);
});

test('runtime fallback works without a reported duration and unknown runtimes stay incomplete', () => {
  const f = watchFixture('movie');
  f.send('timeupdate',{currentTime:6299});
  f.send('timeupdate',{currentTime:6300});
  assert.equal(f.storage.has('aether_v2_watchlist'),false);
  f.run('currentMedia.meta.runtime = 120');
  f.send('timeupdate',{currentTime:6301});
  assert.equal(f.history()[0].completed,true);
  assert.equal(f.history()[0].duration,7200);
});
