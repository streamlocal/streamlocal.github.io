const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const appRoot = fs.existsSync(path.join(__dirname,'../dist/index.html')) ? path.join(__dirname,'../dist') : path.join(__dirname,'..');
const account = require(path.join(appRoot,'account.js'));
const ui = require(path.join(appRoot,'ui.js'));
const html = fs.readFileSync(path.join(appRoot,'index.html'),'utf8');
function actual(name) { const value = html.match(new RegExp(`(?:async )?function ${name}\\([^\\n]*\\)[ \\t]*\\{[\\s\\S]*?\\n}`)); assert.ok(value,name); return value[0]; }
function fixture(mode='login') {
  const elements = new Map();
  const get=id=>{if (!elements.has(id)) elements.set(id,{value:'',type:'password',disabled:false,hidden:false,textContent:'',style:{},attributes:{},setAttribute(key,value){this.attributes[key]=value;},focus(){this.focused=true;}});return elements.get(id);};
  get('auth-username').value='  TestUser  ';get('auth-password').value='  long passphrase  ';get('auth-confirm').value='  long passphrase  ';
  const calls=[], statuses=[], errors=[];
  const user={id:'test-user',email:'testuser@streamlocal.user'};
  const context=vm.createContext({StreamAccount:account,authMode:mode,authBusy:false,authReady:Promise.resolve(),currentUser:null,document:{getElementById:get},supabaseClient:{auth:{signInWithPassword:async args=>{calls.push(args);return {data:{session:{user}}};},signUp:async args=>{calls.push(args);return {data:{session:{user}}};},signOut:async()=>({error:null})}},showAuthError:message=>errors.push(message),updateAuthUI(){},syncToServer:async()=>{},loadFromServer:async()=>true,setSyncStatus:text=>statuses.push(text)});
  vm.runInContext(['showAuthFieldError','setAuthBusy','clearAuthPasswords','submitAuth','authLogout'].map(actual).join('\n'),context);
  return {context,get,calls,statuses,errors,user};
}
test('signup validation is clear while existing short-password accounts still sign in',()=>{
  assert.equal(Object.keys(account.validate({mode:'login',username:'old',password:'123456'}).errors).length,0);
  assert.ok(account.validate({mode:'signup',username:'a',password:'short',confirm:'other'}).errors.username);
  assert.ok(account.validate({mode:'signup',username:'alex_28',password:'short',confirm:'other'}).errors.password);
  assert.ok(account.validate({mode:'signup',username:'alex_28',password:'long password',confirm:'wrong'}).errors.confirm);
  assert.equal(account.validate({mode:'signup',username:' alex_28 ',password:' long password ',confirm:' long password '}).password,' long password ');
});
test('auth errors distinguish bad credentials, rate limits and network failures',()=>{
  assert.match(account.errorMessage({code:'invalid_credentials'}),/do not match/);
  assert.match(account.errorMessage({status:429}),/Too many/);
  assert.match(account.errorMessage(new TypeError('Failed to fetch')),/connection/);
  assert.match(account.errorMessage({code:'user_already_exists'},'signup'),/already in use/);
});
test('a form submission validates before making an auth request',async()=>{
  const f=fixture('signup');f.get('auth-confirm').value='different';
  await vm.runInContext('submitAuth()',f.context);
  assert.equal(f.calls.length,0);assert.match(f.get('auth-confirm-error').textContent,/do not match/);assert.equal(f.get('auth-confirm').focused,true);
});
test('sign-in normalizes username, keeps password spaces and clears secrets only on success',async()=>{
  const f=fixture();await vm.runInContext('submitAuth()',f.context);
  assert.equal(f.calls[0].email,'testuser@streamlocal.user');assert.equal(f.calls[0].password,'  long passphrase  ');
  assert.equal(f.context.currentUser.id,f.user.id);assert.equal(f.get('auth-password').value,'');assert.equal(f.get('auth-confirm').value,'');assert.equal(f.context.authBusy,false);
});
test('duplicate submits cannot create duplicate requests and errors retain entered work',async()=>{
  const f=fixture();let reject;
  f.context.supabaseClient.auth.signInWithPassword=args=>{f.calls.push(args);return new Promise((_,no)=>reject=no);};
  const first=vm.runInContext('submitAuth()',f.context);await Promise.resolve();
  await vm.runInContext('submitAuth()',f.context);assert.equal(f.calls.length,1);
  reject(new TypeError('Failed to fetch'));await first;
  assert.equal(f.context.authBusy,false);assert.equal(f.get('auth-submit').disabled,false);assert.equal(f.get('auth-password').value,'  long passphrase  ');assert.match(f.errors.at(-1),/connection/);
});
test('signup without a session never claims the account is ready',async()=>{
  const f=fixture('signup');f.context.supabaseClient.auth.signUp=async()=>({data:{user:f.user,session:null}});
  await vm.runInContext('submitAuth()',f.context);assert.equal(f.context.currentUser,null);assert.equal(f.get('auth-success').hidden,true);assert.match(f.errors.at(-1),/did not complete/);
});
test('sync failure after login keeps the valid authenticated session',async()=>{
  const f=fixture();f.context.loadFromServer=async()=>{throw new Error('offline');};await vm.runInContext('submitAuth()',f.context);
  assert.equal(f.context.currentUser.id,f.user.id);assert.match(f.statuses.at(-1),/Could not sync/);assert.equal(f.get('auth-success').hidden,false);
});
test('signout failure does not falsely clear the current account',async()=>{
  const f=fixture();f.context.currentUser=f.user;f.context.supabaseClient.auth.signOut=async()=>({error:new Error('offline')});
  await vm.runInContext('authLogout()',f.context);assert.equal(f.context.currentUser.id,f.user.id);assert.equal(f.get('auth-signout').disabled,false);assert.match(f.get('auth-success').textContent,/Could not sign out/);
});
test('search relevance prioritizes exact titles and ignores accents and punctuation',()=>{
  const values=[{id:1,title:'The Office Games'},{id:2,name:'The Office'},{id:3,title:'At the Office'}];
  assert.equal(ui.rankSearchResults(values,'the office')[0].id,2);
  assert.equal(ui.normalizeSearch('Amélie: The Movie!'),'amelie the movie');
  assert.equal(ui.rankSearchResults([{id:1,title:'Amelie Again'},{id:2,title:'Amélie'}],'amelie')[0].id,2);
});
test('search arrow selection wraps predictably and handles an empty list',()=>{
  assert.equal(ui.nextSearchIndex(-1,1,3),0);assert.equal(ui.nextSearchIndex(-1,-1,3),2);assert.equal(ui.nextSearchIndex(2,1,3),0);assert.equal(ui.nextSearchIndex(0,-1,3),2);assert.equal(ui.nextSearchIndex(0,1,0),-1);
});
test('retired Chill themes migrate to Dark in old exported profiles',()=>{
  assert.deepEqual(ui.themes,['dark','light']);assert.equal(ui.normalizeTheme('chill'),'dark');assert.equal(ui.parseProfile({aether_v2_theme:'chill'}).aether_v2_theme,'dark');assert.equal(ui.normalizeTheme('light'),'light');
});
function pageFixture() {
  const nodes={};
  const get=id=>nodes[id] ||= {value:'',hidden:false,disabled:false,textContent:'',children:[],querySelector:()=>null,querySelectorAll(){return this.children;},appendChild(card){this.children.push(card);},get innerHTML(){return this.html||'';},set innerHTML(value){this.html=value;this.children=[];}};
  get('filter-sort').value='relevance';
  const requests=[];
  const context=vm.createContext({StreamUI:ui,isSearching:false,fullSearchRequestId:0,currentSearchPage:1,fullSearchQuery:'office',browseCategoryMode:'',searchInput:{value:'new unsent query'},document:{getElementById:get},createMediaCard:item=>({...item,dataset:{}}),tmdb:async(endpoint,params)=>{requests.push({endpoint,params});return {page:1,total_pages:2,results:[{id:1,media_type:'tv',name:'Office'}]};},setupInfiniteScroll(){get('search-load-more').hidden=false;},removeInfiniteScroll(){get('search-load-more').hidden=true;}});
  vm.runInContext(actual('applySearchFilters'),context);return {context,get,requests};
}
test('pagination stays with the submitted query and deduplicates matching titles',async()=>{
  const f=pageFixture();await vm.runInContext('applySearchFilters(1)',f.context);
  assert.equal(f.requests[0].params.query,'office');
  f.context.tmdb=async()=>({page:2,total_pages:2,results:[{id:1,media_type:'tv',name:'Office'},{id:1,media_type:'movie',title:'Office'}]});
  await vm.runInContext('applySearchFilters(2)',f.context);
  assert.equal(f.get('full-search-grid').children.length,2);assert.equal(f.context.currentSearchPage,2);assert.equal(f.get('search-load-more').hidden,true);
});
test('failed pagination preserves results and retries the same next page',async()=>{
  const f=pageFixture();await vm.runInContext('applySearchFilters(1)',f.context);f.context.tmdb=async()=>null;
  await vm.runInContext('applySearchFilters(2)',f.context);
  assert.equal(f.get('full-search-grid').children.length,1);assert.equal(f.context.currentSearchPage,1);assert.equal(f.get('search-page-error').hidden,false);assert.equal(f.get('search-load-more').disabled,false);
});
