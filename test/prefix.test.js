const test=require('node:test'),assert=require('node:assert');
test('prefix',async()=>{
  process.env.UPSTASH_REDIS_REST_URL='http://x';process.env.UPSTASH_REDIS_REST_TOKEN='t';
  const sent=[];global.fetch=async(u,o)=>{sent.push(JSON.parse(o.body));return {json:async()=>({result:'OK'})}};
  const st=require('../lib/store');
  await st.setJSON('auction:1',{a:1});await st.sadd('auctions','1');await st.withLock('a',async()=>{});
  assert.deepEqual(sent.map(a=>a[1]),['artauction:auction:1','artauction:auctions','artauction:lock:a','artauction:lock:a']);
});
