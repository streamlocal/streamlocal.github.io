const test=require('node:test'), assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,fs.existsSync(path.join(__dirname,'../dist/index.html'))?'../dist/index.html':'../index.html'),'utf8');
const code=html.slice(html.indexOf('function pickRules('),html.indexOf('let pendingPicks='));
const {pickRules,matchPick,verifyPicks}=new Function('tmdb',code+';return {pickRules,matchPick,verifyPicks}')(async()=>null);
const r=pickRules('i want a good 1hr 30 min comidy movies, give me like 5.');
const movie={id:12,title:'Test',type:'movie',genre_ids:[35],minutes:90,vote_average:7,vote_count:800};
test('casual wording and typo select five feature comedies around 90 minutes',()=>{
 assert.deepEqual([r.count,r.type,r.genres,r.low,r.high,r.quality],[5,'movie',[35],85,95,true]);
 for(const minutes of [85,90,95])assert.ok(matchPick({...movie,minutes},r,true));
 for(const change of [{minutes:96},{minutes:84},{minutes:null},{type:'tv'},{genre_ids:[878]},{vote_count:4},{vote_average:4}])assert.ok(!matchPick({...movie,...change},r,true));
});
test('time limits and language remain strict',()=>{
 assert.equal(pickRules('under 90 minutes').high,89);
 assert.equal(pickRules('1h30m').high,95);
 assert.equal(pickRules('recommend 3 movies').count,3);
 assert.equal(pickRules('no longer than 2 hrs').high,120);
 assert.ok(!matchPick({...movie,original_language:'fr'},pickRules('English comedy movies'),true));
});
test('duplicate results and unresolved titles cannot fill slots',async()=>{
 const picks=[{index:0,why:'a'},{index:0,why:'b'},{index:-1,title:'Missing',type:'movie',year:2018}];
 const results=await verifyPicks(picks,[{...movie,checked:true}],r,new Set(),'Surprise me');
 assert.equal(results.length,1);assert.equal(results[0].why,'a');
});