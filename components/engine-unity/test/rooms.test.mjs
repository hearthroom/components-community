import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachRooms } from '../src/rooms.mjs';

import { createPlatformBridge } from '../dist/index.mjs';
import { attachUnityStage } from '../src/platform.mjs';

function setup(caps = {rooms:true,roomAi:true,roomAsk:true}, createTurns) {
  const calls = [], events = [], listeners = new Map();
  let info = {code:'ABCDE23456',self:'p1',host:'p2'}, lead = true, state = 'online';
  const record = key => (...args) => { calls.push([key,...args]); return Promise.resolve({text:'answer'}); };
  const sdk = {capabilities:()=>caps, on(name,fn) {listeners.set(name,fn);return ()=>listeners.delete(name);},
    room:{info:()=>info, pending:()=>null, connection:()=>state, members:()=>[{id:'p1'},{id:'p2'}],
      create:record('create'), join:record('join'), open:record('open'), send:record('send'), leave:record('leave'),
      lead:{get:()=>({self:lead,id:lead?'p1':'p2',term:3}),pass:record('pass')},
      data:{get:()=>({score:4}),version:()=>'v2',set:record('set'),remove:record('remove')},
      ai:{status:()=> 'ready',ask:record('ask'),run:record('run')}}
  };
  const ac=new AbortController(), canvas=new EventTarget();
  const ctx={canvas,signal:ac.signal}, send=e=>events.push(e);
  const transport=attachUnityStage(sdk,ctx,send,createPlatformBridge);
  const request=attachRooms(sdk,ctx,send,createTurns,transport);
  return {sdk,caps,ac,canvas,transport,events,calls,listeners,request:(op,args={})=>request({op,...args}),
    exit(){info=null;listeners.get('room:end')({reason:'left'});},
    pass(){lead=false;listeners.get('room:lead')(sdk.room.lead.get());},
    disconnect(){state='reconnecting';listeners.get('room:change')({});}};
}

test('an old page stays single-player and never requires a room API', async()=>{
  const f=setup({});delete f.sdk.room;
  assert.equal((await f.request('watch')).room.available,false);
  await assert.rejects(f.request('create',{capacity:2}),{code:'NOT_SUPPORTED'});
  assert.deepEqual([...f.listeners.keys()].filter(name=>name.startsWith('room:')),[]);
  f.ac.abort();
  assert.equal(f.listeners.size,0);
});

test('a tap calls the SDK before yielding and pending rejoin omits the code', async()=>{
  const f=setup();f.exit();f.sdk.room.pending=()=> 'rejoin';
  const pending=f.request('join',{code:'OUTDATED'});
  assert.deepEqual(f.calls,[['join']]);await pending;
  f.sdk.room.pending=()=>null;
  await f.request('join',{code:' abcde23456 '});
  await f.request('create',{capacity:2});
  assert.deepEqual(f.calls.slice(1),[['join',{code:'ABCDE23456'}],['create',{capacity:2}]]);
});

test('room-scoped data, events, leader and version checks survive handover', async()=>{
  const f=setup();
  const snap=(await f.request('watch')).room;
  assert.equal(snap.members.length,2);assert.equal(snap.lead.self,true);
  await f.request('invite'); await f.request('text',{text:'hello'});
  await f.request('action',{json:'{"pick":1}',to:'lead'});
  const item=await f.request('read',{key:'score'});
  assert.equal(item.version,'v2');assert.equal(JSON.parse(item.json).score,4);
  await f.request('write',{key:'score',version:item.version,json:'{"score":5}'});
  await f.request('write',{key:'new',json:'true'});
  await f.request('pass',{member:'p2'});f.pass();
  assert.deepEqual(f.calls,[['open','invite'],['send',{text:'hello',to:'everyone'}],
    ['send',{data:{pick:1},to:'lead'}],['set','score',{score:5},{ifVersion:'v2'}],
    ['set','new',true,{ifVersion:null}],['pass','p2']]);
  assert.equal(f.events.at(-1).room.lead.self,false);
  f.listeners.get('room:data')({key:'score',removed:true});
  assert.equal(JSON.parse(f.events.at(-1).json).removed,true);
  f.disconnect();await assert.rejects(f.request('text',{text:'late'}),{code:'OFFLINE'});
  f.ac.abort();assert.equal(f.listeners.size,0);
});

test('shared and personal AI use distinct capabilities and a private reply is never an event', async()=>{
  const f=setup(); const args={context:'hint',step:'round1',json:'{"choice":1}'};
  await f.request('run',args);f.pass();f.caps.roomAi=false;
  const before=f.events.length;
  assert.equal(JSON.parse((await f.request('ask',args)).json).text,'answer');
  assert.equal(f.events.length,before);
  for (const [, , , opts] of f.calls) {
    assert.ok(opts.signal instanceof AbortSignal);
    assert.equal(opts.signal.aborted,false);
  }
  assert.deepEqual(f.calls.map(([op,id,vars,{signal,...options}])=>[op,id,vars,options]),[['run','hint',{choice:1},{step:'round1',to:'everyone'}],['ask','hint',{choice:1},{step:'round1'}]]);
  f.caps.roomAsk=false;
  await assert.rejects(f.request('ask',args),{code:'NOT_SUPPORTED'});
  assert.equal(f.calls.length,2);
});

test('late personal answer is discarded once this room ends', async()=>{
  const f=setup();const q=Promise.withResolvers(); f.sdk.room.ai.ask=()=>q.promise;
  const result=f.request('ask',{context:'guide',step:'a',json:'{}'});
  f.exit();q.resolve({text:'private'});
  await assert.rejects(result,{code:'ROOM_CHANGED'});
  assert.equal(JSON.stringify(f.events).includes('private'),false);
});

test('explicit empty recipients cannot turn private content into a broadcast', async()=>{
  const f=setup();
  for(const [op,args] of [['text',{text:'hello',members:[]}],['text',{text:'hello',to:''}],
      ['run',{json:'{}',step:'s',context:'guide',members:[]}],['action',{json:'{}',members:[]}],
      ['write',{key:'card',json:'{}',readers:[]}]]){
    await assert.rejects(f.request(op,args),{code:'INVALID_ARGS'});
  }
  assert.equal(f.calls.length,0);
  await f.request('text',{text:'hello',members:['p2']});
  await f.request('write',{key:'card',json:'{}',readers:['p1']});
  assert.deepEqual(f.calls,[['send',{text:'hello',to:['p2']}],['set','card',{},{ifVersion:null,readers:['p1']}]]);
});

test('only a departed actor allows replacing the open turn, not a disconnected member', async()=>{
  const starts=[];
  const f=setup(undefined,()=>({
    snapshot:()=>({status:'open',actors:['p1','p2'],lastResolution:{picks:{p1:1,p2:2}}}),
    startStep:async step=>starts.push(step),
    destroy(){}
  }));
  f.sdk.room.members=()=>[{id:'p1'},{id:'p2',presence:'offline'}];
  await assert.rejects(f.request('startTurn',{members:['p1','p2']}),{code:'CONFLICT'});
  f.sdk.room.members=()=>[{id:'p1'},{id:'p3'}];
  const snap=(await f.request('watch')).room;
  assert.equal(snap.turn.actorLeft,true);
  assert.deepEqual(snap.turn.picks,[]);
  await f.request('startTurn',{members:['p1','p3']});
  assert.deepEqual(starts,[{mode:'simultaneous',actors:['p1','p3']}]);
});

test('resuming an old room client refreshes a turn changed by a data-only update',async()=>{
  let status='open';
  const f=setup(undefined,()=>({
    snapshot:()=>({status,actors:['p1','p2']}),
    destroy(){}
  }));
  assert.equal((await f.request('watch')).room.turn.status,'open');
  f.transport.pause();
  status='resolved';
  f.listeners.get('room:data')({key:'turns.public'});
  assert.equal(f.events.length,0);
  await f.transport.resume();
  assert.equal(f.events.at(-1)?.room.turn.status,'resolved');
  f.ac.abort();
});
