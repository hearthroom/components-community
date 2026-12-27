
const liveClients = new WeakSet();
const leaving = new WeakSet();
function stopRequests(canvas) {
  leaving.add(canvas);
  delete canvas.hearthroomRequest;
  delete canvas.hearthroomStage;
}

// One transport per canvas. All SDK dispatch and authorization stay in the shared bridge and SDK.
export function attachUnityStage(sdk, ctx, send, createBridge, createText) {
  const { canvas, signal } = ctx;
  const starting = new Set();
  const subscribed = new Set(), watched = new Set(), pending = new Map();
  let text, roomEvent, refreshRoom, native = false, next = 0, paused = false;
  const active = () => !signal.aborted;
  function notify(packet) {
    if (!active()) return;
    const {op,id,name,json} = packet;
    // An inline SDK error must not outrun assignment of the returned C# id.
    // Keep the invocation itself synchronous for user gestures.
    if (op === 'done' && starting.has(id)) {
      queueMicrotask(() => notify(packet));
      return;
    }
    if (op === 'event') {
      if (name === 'back' || name === 'stage:close' || name === 'dispose') stopRequests(canvas);
      if (watched.has(name)) roomEvent(name,JSON.parse(json));
      if (subscribed.has(name)) send({kind:'stage:event',name,json});
    } else if (op === 'delta') {
      send({kind:'stage:delta',id,piece:packet.piece,text:packet.text});
    } else if (op === 'done') {
      const job = pending.get(id);
      if (job) {
        pending.delete(id);
        if (packet.ok) job.resolve(JSON.parse(json));
        else job.reject(Object.assign(new Error(packet.code),{
          code:packet.code === 'ROUTE_CHANGED' ? 'ROOM_CHANGED' : packet.code,
        }));
      } else if (typeof id === 'number') {
        send({kind:'reply',id,ok:packet.ok,code:packet.code || '',json,
          data:JSON.stringify(packet.data ?? null)});
      }
    }
  }
  // SDK conversation:switch scopes the shared bridge. The Web adapter also
  // advances ctx.epoch on a local save restore, which must not orphan a batch.
  const bridge = createBridge({sdk,active,notify});
  function subscribe(group, name) {
    if (group.has(name)) return true;
    const first = !watched.has(name) && !subscribed.has(name);
    group.add(name); // Some events replay synchronously.
    if (!first || bridge.subscribe(name)) return true;
    group.delete(name);
    return false;
  }
  function nativeText() {
    return text ??= createText({root:ctx.root,
      onEditing(flag) {
        if (!active()) return;
        canvas.hearthroomEditing = flag;
        send({kind:'stage:editing',flag});
      },
      onEvent({type,value}) {
        if (active()) send({kind:'stage:text',name:type,text:value});
      },
    });
  }
  function request(op,id,key,json,flags) {
    if (!active() || leaving.has(canvas)) return 0;
    switch (op) {
      case 'version': native = true; return bridge.bridgeVersion;
      case 'call':
        if (starting.has(id)) return 0;
        starting.add(id);
        try { return Number(bridge.call(id,key,json,!!(flags & 1),{managed:!!(flags & 2)})); }
        finally { starting.delete(id); }
      case 'cancel': return Number(bridge.cancel(id));
      case 'subscribe': return Number(subscribe(subscribed,key));
      case 'unsubscribe':
        if (!subscribed.delete(key)) return 0;
        return Number(watched.has(key) || bridge.unsubscribe(key));
      case 'open':
      case 'show':
        if (paused) return 0;
        try {
          const options = JSON.parse(json);
          if (op === 'open') nativeText().open(options);
          else nativeText().show(options);
          return 1;
        } catch { return 0; }
      case 'hide': text?.hide(); return 1;
      case 'close': text?.close(); return 1;
      default: return 0;
    }
  }
  liveClients.add(canvas);
  canvas.hearthroomStage = request;
  canvas.addEventListener('click', event => {
    if (!event.isTrusted || !active() || paused) return;
    const r=canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const xy = {x:(event.clientX-r.left)/r.width,y:(event.clientY-r.top)/r.height};
    if (native) send({kind:'stage:tap',...xy});
    if (roomEvent) send({kind:'room:tap',...xy});
  },{capture:true,signal});
  signal.addEventListener('abort',()=>{
    liveClients.delete(canvas);
    delete canvas.hearthroomStage;
    delete canvas.hearthroomEditing;
    pending.clear();
    watched.clear();
    subscribed.clear();
    bridge.clear();
    text?.destroy();
  },{once:true});
  return {
    request,
    rooms(names, receive, refresh) {
      refreshRoom = refresh;
      roomEvent = receive;
      for (const name of names) subscribe(watched,name);
    },
    legacy(method, params) {
      const id = 'room-' + (++next);
      return new Promise((resolve,reject) => {
        pending.set(id,{resolve,reject});
        try {
          if (bridge.call(id,method,JSON.stringify(params))) return;
          throw Object.assign(new Error('NOT_SUPPORTED'),{code:'NOT_SUPPORTED'});
        } catch (error) { pending.delete(id); reject(error); }
      });
    },
    pause() { paused=true; text?.close(); bridge.pause(); },
    async resume() {
      paused=false;
      await bridge.resume();
      // A room:data frame can resolve a turn without any membership change.
      if (active() && !paused && !leaving.has(canvas)) refreshRoom?.();
    },
    reset() { text?.close(); text?.hide(); },
  };
}
