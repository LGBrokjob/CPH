import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,cpSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

async function port() {
  const server = createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const n = server.address().port;
  server.close();
  await once(server,'close');
  return String(n);
}

test('CPH • local Worker and D1', {timeout:100000}, async t => {
  const dir = mkdtempSync(join(tmpdir(),'cph-d1-'));
  const config = JSON.parse(readFileSync('wrangler.json','utf8'));
  const cli = resolve('node_modules/wrangler/wrangler-dist/cli.js');
  const code = randomUUID(), admin = randomUUID();
  const options = {cwd:dir, env:{...process.env, WRANGLER_SEND_METRICS:'false'}};
  let proc;
  t.after(async () => {
    if (proc && proc.exitCode == null && !proc.signalCode) {
      const closed = once(proc,'exit');
      proc.kill();
      await closed;
    }
    rmSync(dir,{recursive:true,force:true,maxRetries:4});
  });
  for (const file of ['wrangler.json','src','migrations','public']) {
    cpSync(file,join(dir,file),{recursive:true});
  }
  writeFileSync(join(dir,'.dev.vars'),'MEETING_CODE='+code+'\nADMIN_CODE='+admin+'\n',{mode:0o600});
  execFileSync(process.execPath,[cli,'d1','migrations','apply','DB','--local'],{...options, timeout:45000});
  const p = await port();
  const base = 'http://127.0.0.1:'+p;
  const origin = config.vars.AGENDA_ORIGIN;
  const path = '/api/meeting/'+config.vars.MEETING_ID;
  const manage = '/api/admin/'+config.vars.MEETING_ID;
  proc = spawn(process.execPath,[cli,'dev','--local','--ip','127.0.0.1','--port',p,
    '--inspector-port',await port(),'--show-interactive-dev-session=false'],options);
  proc.stdout.resume();
  proc.stderr.resume();
  let ready = false;
  for (let i=0;i<200 && proc.exitCode==null;i++) {
    try {
      const status = await (await fetch(base+'/api/status')).json();
      if (status.database && status.ready) {ready = true;break;}
    } catch {}
    await delay(150);
  }
  assert.ok(ready,'The isolated local test server should be ready');
  const fetchApi = (url,body,from=origin) => fetch(base+url,{
    method:body?'POST':'GET',headers:{Origin:from,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  });
  const get = async url => (await fetchApi(url)).json();
  const contribution = {code, nonce:randomUUID(), topic:'s01', name:'Å', body:'Første linje\nNeste linje'};
  await t.test('Public read and browser permissions',async()=>{
    const initial = await fetchApi(path);
    assert.equal(initial.headers.get('access-control-allow-origin'),origin);
    assert.deepEqual((await initial.json()).list,[]);
    const preflight = await fetch(base+path,{method:'OPTIONS',headers:{Origin:origin}});
    assert.equal(preflight.status,204);
    assert.equal((await fetchApi(path,contribution,'https://example.invalid')).status,403);
    assert.equal((await fetchApi(manage,{code:admin,action:'list'})).status,403);
  });
  await t.test('Separate codes, closed meetings and format checks',async()=>{
    assert.equal((await fetchApi('/api/check',{role:'member',code},base)).status,200);
    assert.equal((await fetchApi('/api/check',{role:'admin',code},base)).status,403);
    assert.equal((await fetchApi(path,{...contribution,code:randomUUID()})).status,403);
    assert.equal((await fetchApi(path,{...contribution,code:admin})).status,403);
    assert.equal((await fetchApi('/api/meeting/closed-test',contribution)).status,409);
    for (const invalid of [{topic:''},{name:'  '},{body:'x'.repeat(1501)},{body:code},{nonce:null}]) {
      assert.equal((await fetchApi(path,{...contribution,...invalid})).status,400);
    }
    assert.equal((await get(path)).list.length,0);
  });
  await t.test('Saving, retrying, reading and checking for updates',async()=>{
    assert.equal((await fetchApi(path,contribution)).status,201);
    assert.equal((await fetchApi(path,contribution)).status,200);
    const result=await get(path);
    assert.equal(result.list.length,1);
    const entry=result.list[0];
    assert.equal(entry.name,contribution.name);
    assert.equal(entry.body,contribution.body);
    assert.equal(entry.topic,contribution.topic);
    assert.ok(!('nonce' in entry || 'hidden' in entry || 'code' in entry));
    assert.equal((await get(path+'?since='+result.revision)).unchanged,true);
    assert.equal((await get('/api/meeting/closed-test')).list.length,0);
  });
  await t.test('Hide and restore without losing data',async()=>{
    const before = await get(path);
    const cmd={action:'visibility',id:before.list[0].id,hidden:true};
    assert.equal((await fetchApi(manage,{...cmd,code},base)).status,403);
    assert.equal((await fetchApi(manage,{...cmd,code:admin},base)).status,200);
    assert.deepEqual((await get(path+'?since='+before.revision)).list,[]);
    const privateList=await (await fetchApi(manage,{action:'list',code:admin},base)).json();
    assert.equal(privateList.list[0].hidden,1);
    assert.equal((await fetchApi(manage,{...cmd,hidden:false,code:admin},base)).status,200);
    assert.equal((await get(path)).list.length,1);
  });
});
