import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observe } from './observer.ts';

test('passive catalog discovery identifies shared delivery only when explicitly advertised', async () => {
  for (const flag of [undefined, 0, 1, 2]) {
    const script = `
    const readline=require('node:readline'), assert=require('node:assert/strict');
    readline.createInterface({input:process.stdin}).on('line',line=>{
      const m=JSON.parse(line);
      if(m.method==='initialize')assert.equal(m.params._meta['gorynych/requests'],false);
      const result=m.method==='initialize'?{protocolVersion:1,agentCapabilities:{sessionCapabilities:{list:{}},_meta:{'gorynych/sharedRequests':${flag}}}}:{sessions:[]};
      console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
    });`;
    const events: unknown[] = [];
    await observe(
      { agent: 'test', command: process.execPath, args: ['-e', script] },
      { kind: 'list', all: false },
      AbortSignal.timeout(10000),
      (e) => events.push(e.sharedRequests),
    );
    assert.deepEqual(events, [flag === 1 ? true : undefined]);
  }
});

test('only the opted-in session connection advertises forms and answers the scoped request', async () => {
  const script = `
 const readline=require('node:readline'),assert=require('node:assert/strict');
 const owner=process.argv.at(-1)==='owner';
 const send=m=>console.log(JSON.stringify({jsonrpc:'2.0',...m}));
 readline.createInterface({input:process.stdin}).on('line',line=>{
   const m=JSON.parse(line);
   if(m.method==='initialize'){
     assert.equal(m.params._meta?.['gorynych/requests']!==false,owner);
     assert.equal(!!m.params.clientCapabilities.elicitation?.form,owner);
     send({id:m.id,result:{protocolVersion:1,agentCapabilities:{loadSession:true}}});
   }else if(m.method==='session/load'){
     send({id:m.id,result:{}});
     if(owner)send({id:91,method:'elicitation/create',params:{sessionId:'s',mode:'form',message:'Pick',requestedSchema:{type:'object',properties:{}}}});
   }else {
     assert.equal(m.id,91);
     assert.deepEqual(m.result,{action:'decline'});
     send({method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'confirmed'}}}});
   }
 });
 `;
  const seen: string[] = [];
  await Promise.all(
    ['owner', 'observer'].map(async (agent) => {
      const stop = new AbortController();
      const events: string[] = [];
      try {
        await observe(
          { agent, command: process.execPath, args: ['-e', script] },
          {
            kind: 'watch',
            sessionId: 's',
            cwd: process.cwd(),
            inquiry:
              agent === 'owner'
                ? async (method) => {
                    seen.push(method);
                    return { action: 'decline' };
                  }
                : undefined,
          },
          AbortSignal.any([stop.signal, AbortSignal.timeout(10000)]),
          (event) => {
            events.push(String(event.type));
            if (agent === 'observer' || event.type === 'update') setImmediate(() => stop.abort());
          },
        );
      } catch (e) {
        if (!stop.signal.aborted) throw e;
      }
      assert.deepEqual(events, agent === 'owner' ? ['snapshot', 'update'] : ['snapshot']);
    }),
  );
  assert.deepEqual(seen, ['elicitation/create']);
});
