const test=require('node:test'), assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('node:vm');
const dir=path.join(__dirname,fs.existsSync(path.join(__dirname,'../dist/index.html'))?'../dist':'..');
const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const playback=require(path.join(dir,'playback.js'));
function context(policy){
  const saved=new Map([['sl_remember_source','true'],['sl_auto_skip','true'],['sl_skip_timeout','20000']]);
  const c=vm.createContext({sitePolicy:policy,DEFAULT_SOURCES:playback.defaults,StreamPlayback:playback,SOURCES:[],currentSrc:0,renderSourceSettings(){},localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)}});
  for(const fn of ['orderedSources','readSourceSetting','persistSourceCatalog','loadSources','getSkipTimeout','getAutoSkip','getRememberSource']){
    vm.runInContext(html.match(new RegExp('function '+fn+'\\([\\s\\S]*?\\n}'))[0],c);
  }
  return c;
}
test('shared sources lead the player and restore the original user list when cleared',()=>{
  const c=context({});
  c.loadSources();
  const before=c.localStorage.getItem('aether_v4_sources');
  c.sitePolicy={sources:['vidcore','bingeapi']};c.loadSources();
  assert.equal(c.SOURCES.map(s=>s.id).join(','),'vidcore,bingeapi');
  assert.equal(c.localStorage.getItem('aether_v4_sources'),before);
  c.sitePolicy={};c.loadSources();
  assert.equal(c.SOURCES[0].id,'cinesrc');
});
test('custom servers stay local and follow the managed players',()=>{
  const c=context({sources:['vidapi']});
  const list=c.orderedSources([...playback.defaults,{name:'Custom'}],c.sitePolicy,playback.defaults);
  assert.equal(list.map(x=>x.name).join(','),'VidAPI,Custom');
});
test('explicit false and zero override personal preferences, clearing restores them',()=>{
  const c=context({remember:false,skip:false,timeout:0});
  assert.equal(c.getRememberSource(),false);assert.equal(c.getAutoSkip(),false);assert.equal(c.getSkipTimeout(),0);
  c.sitePolicy={};assert.equal(c.getRememberSource(),true);assert.equal(c.getAutoSkip(),true);assert.equal(c.getSkipTimeout(),20000);
});