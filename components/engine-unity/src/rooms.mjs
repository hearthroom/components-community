
// Created on the first C# room request. Only the current mount receives events.
export function attachRooms(sdk, { signal }, send, createTurns, transport) {
  const caps = () => sdk?.capabilities?.() ?? {};
  const room = caps().rooms && sdk.room;
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  const call = transport.legacy;
  let generation = 0, current = '', turns;
  function sync() {
    const info = room && room.info();
    const identity = info ? JSON.stringify([info.code,info.self]) : '';
    if (identity === current) return;
    current = identity;
    generation++;
    turns?.destroy();
    turns = undefined;
    if (info && createTurns) turns = createTurns({sdk,secretPicks:true,hideOffline:false});
  }
  function actorLeft(turn, members) {
    return turn.actors.some(id => !members.some(m => !m.spectator && m.id === id));
  }
  function snapshot() {
    if (!room) return {available:false,connection:'closed'};
    const info = room.info();
    const result = {available:true,pending:room.pending(),connection:room.connection(),
      roomAi:!!caps().roomAi, roomAsk:!!caps().roomAsk};
    if (!info) return result;
    Object.assign(result,{code:info.code,self:info.self,host:info.host,
      members:room.members(),lead:room.lead.get(),aiStatus:room.ai?.status?.()});
    if (turns) {
      const t=turns.snapshot();
      const left=actorLeft(t,result.members);
      const picks=!left && t.status==='resolved' && t.lastResolution?.picks;
      result.turn={actorLeft:left,stepId:t.stepId,round:t.round,status:t.status,canSubmit:t.canSubmit,
        submitted:t.mySubmitted, picks:picks ? Object.entries(picks).map(([id,value]) =>
          ({id,json:JSON.stringify(value)})) : []};
    }
    return result;
  }
  if (room) sync();
  transport.rooms(room ? ['room:change','room:message','room:data','room:lead','room:end','room:ai'] : [],
    (kind,data) => {
      sync();
      send({kind,room:snapshot(),json:JSON.stringify(data)});
    }, () => {
      if (!room) return;
      sync();
      send({kind:'room:change',room:snapshot(),json:'null'});
    });
  signal.addEventListener('abort',()=>{
    generation++;
    turns?.destroy();
  },{once:true});

  return async function request(q) {
    if (signal.aborted) fail('unmounted');
    if (q.op==='watch') return {room:snapshot()};
    if (!room) fail('NOT_SUPPORTED');
    sync();
    const start=generation;
    const enter=q.op==='create'||q.op==='join'||q.op==='leave';
    if (!enter) {
      if (!room.info()) fail('NOT_IN_ROOM');
      if (room.connection()!=='online') fail('OFFLINE');
    }
    const members=q.defaultMembers ? undefined : q.members;
    const readers=q.defaultReaders ? undefined : q.readers;
    const to=members === undefined ? (q.to === undefined ? 'everyone' : q.to) : members;
    const ids=list => Array.isArray(list) && list.length && list.every(id=>typeof id==='string' && id.trim());
    if (['text','action','run'].includes(q.op) && to!=='everyone' && to!=='lead' && !ids(to)) fail('INVALID_ARGS');
    const options={ifVersion:q.version || null};
    let result;
    switch(q.op) {
      case 'create': {
        const settings={capacity:q.capacity};
        if (q.manual) settings.lead='manual';
        result=await call('room.create',{options:settings});
        break;
      }
      case 'join': result=await call('room.join',room.pending() ? {} : {options:{code:q.code.trim().toUpperCase()}}); break;
      case 'invite': result=await call('room.open',{panel:'invite'}); break;
      case 'link': result=await call('room.link',{}); break;
      case 'leave': result=await call('room.leave',{}); break;
      case 'text': result=await call('room.send',{options:{text:q.text,to}}); break;
      case 'action': result=await call('room.send',{options:{data:JSON.parse(q.json),to}}); break;
      case 'messages': result=await call('room.messages',{options:{after:q.after,limit:200}}); break;
      case 'read': return {room:snapshot(),json:JSON.stringify(room.data.get(q.key)),version:room.data.version(q.key)};
      case 'write':
        if (readers !== undefined) {
          if (!ids(readers)) fail('INVALID_ARGS');
          options.readers=readers;
        }
        result=await call('room.data.set',{key:q.key,value:JSON.parse(q.json),options});
        break;
      case 'remove': result=await call('room.data.remove',{key:q.key,options}); break;
      case 'pass': result=await call('room.lead.pass',{memberId:q.member}); break;
      case 'release': result=await call('room.lead.release',{}); break;
      case 'claim': result=await call('room.lead.claim',{}); break;
      case 'run':
      case 'ask': {
        const personal=q.op==='ask';
        if (!(personal ? caps().roomAsk : caps().roomAi)) fail('NOT_SUPPORTED');
        if (!personal && !room.lead.get().self) fail('NOT_ALLOWED');
        const args={step:q.step};
        if (q.retry) args.retry=q.retry;
        if (!personal) args.to=to;
        const vars=JSON.parse(q.json);
        result=await call(personal ? 'room.ai.ask' : 'room.ai.run',{context:q.context,vars,options:args});
        break;
      }
      case 'startTurn': {
        if (!turns) fail('NOT_SUPPORTED');
        const active=turns.snapshot();
        if (active.status==='open' && !actorLeft(active,room.members())) fail('CONFLICT');
        result=await turns.startStep({mode:'simultaneous',actors:q.members});
        break;
      }
      case 'submit':
        if (!turns) fail('NOT_SUPPORTED');
        result=await turns.submit(JSON.parse(q.json),{stepId:q.stepId});
        break;
      default: fail('invalid_message');
    }
    if (signal.aborted) fail('unmounted');
    sync();
    if (!enter && start!==generation) fail('ROOM_CHANGED');
    return {room:snapshot(),json:JSON.stringify(result),version:result?.version};
  };
}
