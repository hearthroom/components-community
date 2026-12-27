import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pick, step, resolvePlan} from '../dist/index.mjs'

const a = (id, score, legal = true) => ({id, score, legal})
const moves = [a('wait', 3), a('aid', 2), a('rush', 100, false)]
const actor = (id, wake = false) => ({id, actions: moves, wake})
const chosen = result => result.choices.filter(c => c.evaluated).map(c => c.actor)

test('a required action cannot be outbid, held over, or replaced by an illegal fallback', () => {
  const request = {current:'wait', margin:500, order:{allow:['aid','rush'],prefer:{wait:999}},debug:true}
  const seen = []
  const result = pick(moves,{...request,scoreFn: m => {seen.push(m.id); return -8}})
  assert.equal(result.id,'aid')
  assert.deepEqual(seen,['aid'])
  assert.deepEqual(result.trace.map(x=>x.reason),['excluded','selected','illegal'])
  for (const allow of [[], ['rush'], ['missing'], null]) assert.equal(pick(moves,{order:{allow}}).id,null)
  assert.equal(pick(moves,{order:{prefer:{aid:2}}}).id,'aid')
  assert.throws(()=>pick([a('same',1),a('same',2)]), /duplicate/i)
  assert.equal(pick([{id:'no',score:3}]).id,null)
  assert.equal(pick([a('__proto__',-1),a('toString',0)]).id,'toString')
})

test('retain the incumbent through a tie or a small improvement',()=>{
  const opts = {current:'aid',margin:1}
  assert.equal(pick(moves,opts).id,'aid')
  assert.equal(pick(moves,{...opts,margin:0.99}).id,'wait')
  assert.equal(pick([a('b',0),a('a',0)]).id,'b')
  assert.equal(pick([a('b',0),a('a',0)],{current:'a'}).id,'a')
  assert.equal(pick(moves).trace,undefined)
})

test('finite fallback, expired asynchronous estimate, synchronous plug-in and rejected async function',async()=>{
  const invalid = [NaN,Infinity,-Infinity,undefined,'2']
  assert.equal(pick(invalid.map((s,i)=>a(String(i),s))).id,null)
  assert.equal(pick([a('x',Number.MAX_VALUE)],{order:{prefer:{x:Number.MAX_VALUE}}}).id,null)
  for(const scoreFn of [()=>NaN,()=>{throw Error('offline')},async()=>{throw Error('gpu')}]) {
    const choice = pick(moves,{scoreFn,debug:true})
    assert.equal(choice.id,'wait')
    assert.equal(choice.trace[0].source,'fallback')
  }
  assert.equal(pick(moves,{observation:{need:7},scoreFn:(m,o)=>m.id==='aid'?o.need:m.score}).id,'aid')
  const cached = [moves[0],{...moves[1],estimate:{score:10,expiresAt:8}}]
  assert.equal(pick(cached,{tick:7}).id,'aid')
  assert.equal(pick(cached,{tick:8}).id,'wait')
  assert.equal(pick(cached).id,'wait')
})

test('seeded slips choose only near and top-ranked alternatives, obeying orders',()=>{
  const actions = [a('x',99),a('y',98),a('z',97),a('bad',1),a('forbidden',100)]
  const options = {seed:'lamp',order:{allow:['x','y','z','bad']},mistake:{chance:1,top:2,gap:3}}
  const trials = opt=>Array.from({length:120},(_,tick)=>pick(actions,{...opt,tick}).id)
  assert.deepEqual(new Set(trials(options)),new Set(['y']))
  const mixed={...options,mistake:{chance:0.5,top:4,gap:2}}
  assert.deepEqual(new Set(trials(mixed)),new Set(['x','y','z']))
  assert.deepEqual(trials(mixed),trials(mixed))
  assert.notDeepEqual(trials(mixed),trials({...mixed,seed:'fog'}))
  assert.equal(pick(actions,{...options,mistake:{chance:1,top:2,gap:0}}).id,'x')
  assert.throws(()=>pick(actions,{mistake:{chance:2,top:2,gap:1}}))
  const ties=Array.from({length:30},(_,tick)=>pick([a('a',1),a('b',1)],{tick,tie:'seeded',seed:'s'}).id)
  assert.deepEqual(new Set(ties),new Set(['a','b']))
})

test('wake interrupts cooldown, preserves skipped wakes, and respects one slot even at high load',()=>{
  const options={batchSize:1,interval:20}
  let {state}=step(null,{tick:0,actors:[actor('a'),actor('b'),actor('c')]},options)
  const run=(tick,actors)=>{
    const r=step(state,{tick,actors},options)
    state=JSON.parse(JSON.stringify(r.state))
    return chosen(r)
  }
  assert.deepEqual(run(1,[actor('a',true),actor('b'),actor('c',true)]),['a'])
  assert.deepEqual(run(2,[actor('a',true),actor('b'),actor('c')]),['b'])
  assert.deepEqual(run(3,[actor('a'),actor('b'),actor('c')]),['c'])
  assert.deepEqual(run(4,[actor('a'),actor('b'),actor('c')]),['a'])
  assert.deepEqual(run(5,[actor('c')]),[])
  assert.deepEqual(run(6,[actor('a'),actor('c')]),['a'])
  assert.throws(()=>run(6,[actor('a')]),/tick/)
})
test('a flood of attacks cannot starve the rest, even with roster changes and snapshot restores',()=>{
  const counts=[0,0,0,0]
  let state=null
  for(let tick=0;tick<80;tick++){
    const actors=counts.map((_,i)=>actor(String(i),!i))
    actors.push(actor('new'+tick))
    if(tick%2) actors.reverse()
    const before=JSON.stringify(state)
    const r=step(state,{tick,actors},{batchSize:1})
    assert.equal(JSON.stringify(state),before)
    assert.equal(chosen(r).length,1)
    const id=chosen(r)[0]
    if(+id>=0) counts[+id]++
    state=r.state
  }
  assert.ok(counts.every(n=>n>=8),counts)
})
test('unserved actors drop invalid actions immediately and never run the scorer',()=>{
  const actors=[actor('x'),actor('y'),actor('z')]
  const {state}=step(null,{tick:0,actors})
  actors[1].order={allow:['aid']}
  actors[2].actions=[a('wait',NaN)]
  let calls=0
  const r=step(state,{tick:1,actors},{batchSize:1,scoreFn:m=>{calls++;return m.score}})
  assert.deepEqual(r.choices.map(c=>c.id),['wait',null,null])
  assert.equal(calls,2)
  assert.throws(()=>step(null,{tick:0,actors:[actor('x'),actor('x')]}),/duplicate/i)
})
test('a replay from JSON includes queue, wake debt, seed and incumbent',()=>{
  const actors=Array.from({length:9},(_,i)=>({id:String(i),actions:moves,wake:i<3}))
  const opt={batchSize:3,interval:3,mistake:{chance:.4,top:2,gap:2}}
  let state=step(null,{tick:0,actors},{...opt,seed:'save'}).state
  for(let tick=1;tick<=50;tick++){
    const x=step(state,{tick,actors},opt)
    const y=step(JSON.parse(JSON.stringify(state)),{tick,actors},opt)
    assert.deepEqual(x,y)
    assert.ok(chosen(x).length<=3)
    state=x.state
  }
})

test('portable decisions and general orders use JSON inputs and expected results',()=>{
  const vectors=JSON.parse(readFileSync(new URL('./vectors.json',import.meta.url)))
  for (const v of vectors.pick) assert.equal(pick(v.actions,v.options).id,v.id)
  for (const v of vectors.plans) assert.equal(resolvePlan(v.previous,v.request,v.reply,v.now).id,v.id)
  let state=null
  for(const v of vectors.schedule){
    const r=step(state,v.frame,v.options)
    assert.deepEqual(chosen(r),v.ids)
    state=r.state
  }
})

test('late, stale, unconfirmed, ambiguous or unauthorized replies never replace a legal plan',()=>{
  const req={epoch:7,round:1,expiresAt:10,options:['A','C']}
  const reply={status:'complete',settled:true,text:'C'}
  const now={epoch:7,round:1,tick:9,options:['A','B','C'],fallback:'B'}
  for (const bad of [null,{},...['','C D','B','D','C\nA',{},42].map(text=>({...reply,text})),
    {...reply,settled:false},{...reply,status:'cancelled'}])
    assert.equal(resolvePlan('A',req,bad,now).id,'A')
  for (const patch of [{epoch:8},{round:2},{tick:10},{options:['A','B']}]){
    assert.equal(resolvePlan('A',req,reply,{...now,...patch}).id,'A')
  }
  assert.equal(resolvePlan('D',req,null,{...now,options:[]}).id,null)
})

test('invalid preference or overflow immediately revokes a held action during cooldown',()=>{
  const unit={id:'npc',actions:[a('x',Number.MAX_VALUE)]}
  const {state}=step(null,{tick:0,actors:[unit]})
  for(const x of [Infinity,NaN,Number.MAX_VALUE]){
    const actors=[{...unit,order:{prefer:{x}}}]
    const choice=step(state,{tick:1,actors},{interval:10}).choices[0]
    assert.equal(choice.evaluated,false)
    assert.equal(choice.id,null)
  }
})
