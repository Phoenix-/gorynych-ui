import test from 'node:test';
import assert from 'node:assert/strict';
import { watchLibrary, changeLibrary } from './catalog.ts';
function fake(mode = 'watch') {
  const script = `
 const mode=${JSON.stringify(mode)},agent=process.argv.at(-1);
 const assert=require('node:assert/strict');
 const send=x=>console.log(JSON.stringify({jsonrpc:'2.0',...x}));
 const group={groupId:'g',instanceId:'first',name:'Group',order:0};
 let pass=0;
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
   const {id,method,params:p}=JSON.parse(line);
   let result={};
   if(method==='initialize'){
    assert.equal(p.clientCapabilities._meta['gorynych/serviceGroups'],true);
    assert.equal(p._meta['gorynych/requests'],false);
    result={protocolVersion:1,agentCapabilities:{sessionCapabilities:{list:{}},_meta:{'gorynych/serviceGroups':true,'gorynych/groups':true,'gorynych/archive':true,'gorynych/sessionAttributes':true,'gorynych/sessionState':1}},_meta:{'gorynych/agents':[{name:'a'},{name:'b'}],'gorynych/serviceId':'svc'}};
   }else if(method==='_gorynych/groups/list')result={groups:[group]};
   else if(method==='session/list'){
     assert.equal(p._meta['gorynych/includeArchived'],true);
     const state=(revision,state)=>({epoch:'e',revision,state});
     if(!p.cursor){
       pass++;
       if(mode==='race'&&agent==='a'&&pass===2)
         send({method:'_gorynych/session_state',params:{sessionId:'s',...state(4,'running')}});
       if(agent==='a'&&pass===1)send({method:'_gorynych/session_state',params:{sessionId:'s',...state(2,'running')}});
       result={sessions:[],nextCursor:'two'};
     }else{
       result={sessions:[{sessionId:'s',title:'pass'+pass,cwd:'/',_meta:{'gorynych/sessionState':state(1,'idle')}}]};
       if(agent==='a'&&pass===1)setTimeout(()=>{
          for(const [rev,status] of [[3,'requires_action'],[2,'idle']]) send({method:'_gorynych/session_state',params:{sessionId:'s',...state(rev,status)}});
          send({method:'_gorynych/groups_changed',params:{}});
          send({method:'_gorynych/sessions_changed',params:{sessionId:'s',change:'updated'}});
       },300);
     }
   }else if(method==='_gorynych/archive'){
     assert.deepEqual(p,{sessionId:'s',archived:mode==='archive'});
   }else if(method==='_gorynych/session_attributes/patch'){
     assert.deepEqual(p,{sessionId:'s',patch:{'gorynych/group':mode==='remove'?null:{groupId:'g'}}});
   }else if(method==='_gorynych/groups/set'){
     assert.equal(p.name,'New');
     if(mode==='rename')assert.equal(p.groupId,'g');
     else assert.ok(p.groupId.length>20);
   }else throw Error(method);
   send({id,result});
 });
 `;
  return { command: process.execPath, args: ['-e', script], agent: 'a' };
}
test('passive catalog merges notifications during pagination, refreshes both scopes and ignores stale revisions', async () => {
  const cancel = new AbortController();
  const events: any[] = [];
  await assert.rejects(
    watchLibrary(fake(), AbortSignal.any([cancel.signal, AbortSignal.timeout(10000)]), (event) => {
      events.push(event);
      if (events.filter((e) => e.type === 'catalog').length === 2) cancel.abort();
    }),
  );
  assert.equal(cancel.signal.aborted, true);
  const [first, second] = events.filter((e) => e.type === 'catalog');
  assert.equal(first.groups[0].name, 'Group');
  const states = (x: any) =>
    Object.fromEntries(
      x.rows.map((r: any) => [r.agent, r.session._meta['gorynych/sessionState'].state]),
    );
  assert.deepEqual(states(first), { a: 'running', b: 'idle' });
  assert.deepEqual(states(second), { a: 'requires_action', b: 'idle' });
  assert.ok(second.rows.every((r: any) => r.session.title === 'pass2'));
});
test('confirmed edits supersede an in-flight catalog and schedule a fresh read', async () => {
  const cancel = new AbortController();
  const titles: string[] = [];
  let reconcile: () => void;
  const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(10000)]);
  await assert.rejects(
    watchLibrary(fake('race'), signal, (event) => {
      if (event.type === 'catalog') {
        reconcile = event.reconcile as () => void;
        titles.push((event.rows as any[])[0].session.title);
        if (titles.length === 2) cancel.abort();
      } else if (event.type === 'activity' && event.state === 'running') reconcile();
    }),
  );
  assert.deepEqual(titles, ['pass1', 'pass3']);
});
test('archive, restore and shared group mutations use scoped methods with minimal patches', async () => {
  const group = { groupId: 'g', name: 'Group', instanceId: 'first' };
  const signal = AbortSignal.timeout(15000);
  for (const archived of [true, false])
    await changeLibrary(
      fake(archived ? 'archive' : 'restore'),
      'svc',
      { kind: 'archive', sessionId: 's', archived },
      signal,
    );
  for (const value of [group, null])
    await changeLibrary(
      fake(value ? 'move' : 'remove'),
      'svc',
      { kind: 'move', sessionId: 's', group: value },
      signal,
    );
  await changeLibrary(fake('rename'), 'svc', { kind: 'rename', name: 'New', group }, signal);
  await changeLibrary(fake('create'), 'svc', { kind: 'create', name: 'New' }, signal);
  await assert.rejects(
    changeLibrary(fake(), 'other', { kind: 'archive', sessionId: 's', archived: true }, signal),
    /Service changed/,
  );
  await assert.rejects(
    changeLibrary(
      fake(),
      'svc',
      { kind: 'move', sessionId: 's', group: { ...group, instanceId: 'old' } },
      signal,
    ),
    /Group changed/,
  );
});
