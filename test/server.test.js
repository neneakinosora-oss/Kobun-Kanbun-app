import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {makeServer} from '../server.js';
import {randomUUID} from 'node:crypto';

test('PostgreSQLで2端末の履歴を統合・再送を除外・別アカウントを分離',async t=>{
  const db=new PGlite();
  const server=await makeServer({db,clientId:'test-client',secure:false,verify:async(token,aud)=>{
    assert.equal(aud,'test-client');
    if(!['A','B'].includes(token)) throw Error('invalid token');
    return {id:token,name:'受験生'};
  }});
  t.after(async()=>{server.close();await db.close()});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const post=(path,body,cookie='')=>fetch(base+'/api/'+path,{method:'POST',
    headers:{'Content-Type':'application/json','X-Koten':'1',cookie},body:JSON.stringify(body)});
  const login=async credential=>(await post('login',{credential})).headers.get('set-cookie').split(';')[0];
  const sync=(cookie,events=[],since=0,owner='A')=>post('sync',{owner,events,since},cookie);
  const a1=await login('A'),a2=await login('A'),b=await login('B');
  assert.equal((await post('login',{credential:'bad'})).status,401);
  assert.equal((await sync('')).status,401);
  assert.equal((await sync(b)).status,401);
  assert.equal((await sync(a1,[{}])).status,400);
  const e={id:randomUUID(),key:'word:k001',ok:true,exam:false,at:Date.now()};
  const first=await sync(a1,[e]);
  assert.equal(first.status,200);
  const page=await first.json();
  assert.deepEqual(page.events,[e]);
  const other={...e,id:randomUUID(),ok:false};
  assert.deepEqual((await (await sync(a2,[other])).json()).events,[e,other]);
  assert.deepEqual((await (await sync(a1,[e],page.since)).json()).events,[other]);
  assert.deepEqual((await (await sync(b,[],0,'B')).json()).events,[]);
  await post('logout',{},a1);
  assert.equal((await sync(a1)).status,401);
  assert.equal((await sync(a2)).status,200);
  for(const url of ['/package.json','/server.js','/.env']) assert.equal((await fetch(base+url)).status,404);
});
