const test=require('node:test'),assert=require('node:assert');
test('prefix',async()=>{
  process.env.UPSTASH_REDIS_REST_URL='http://x';process.env.UPSTASH_REDIS_REST_TOKEN='t';
  const sent=[];global.fetch=async(u,o)=>{const a=JSON.parse(o.body);sent.push(a);
    const result=String(a[0]).toUpperCase()==='MGET'?a.slice(1).map(()=>null):'OK';
    return {json:async()=>({result})}};
  const st=require('../lib/store');
  await st.setJSON('auction:1',{a:1});await st.sadd('auctions','1');await st.withLock('a',async()=>{});
  await st.mgetJSON(['auction:1','auction:2']);
  assert.deepEqual(sent.slice(0,2).map(a=>a[1]),['artauction:auction:1','artauction:auctions']);
  // the lock is released with a token check, not a bare DEL, so a lapsed lock cannot drop someone else's
  const rel=sent.find(a=>a[0]==='EVAL');
  assert.ok(rel,'lock release is a compare-and-del EVAL');
  assert.equal(rel[3],'artauction:lock:a');
  assert.equal(rel[4],sent.find(a=>a[0]==='SET'&&a[1]==='artauction:lock:a')[2],'EVAL carries our token');
  // MGET: every key needs the prefix, not just the first one
  const mg=sent.find(a=>a[0]==='MGET');
  assert.deepEqual(mg.slice(1),['artauction:auction:1','artauction:auction:2']);
});
