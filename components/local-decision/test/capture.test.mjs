import test from 'node:test'
import assert from 'node:assert/strict'
import {game, general} from '../../../templates/capture-points/simulation.mjs'

test('same map, preferred C keeps some guards home, required C moves every reserve',()=>{
  const run=hard=>{
    const sim=game()
    for(let i=0;i<20;i++) sim.advance()
    sim.order('C',hard)
    for(let i=0;i<40;i++) sim.advance()
    return sim.view()
  }
  const soft=run(false), required=run(true)
  assert.deepEqual(required,run(true))
  assert.ok(soft.units.slice(0,8).some(u=>u.target!=='C'))
  assert.ok(required.units.slice(0,8).every(u=>u.target==='C'))
  assert.ok(required.counts.C[0]>=8)
  assert.ok(required.scores[0]+required.scores[1]>0)
})
test('one event, one context call, no waiting, no reissue or stale command after player intervention',async()=>{
  const sim=game(), pending=Promise.withResolvers()
  const calls=[]
  const ask=general(sim,{capabilities:()=>({contexts:true}),context:{run(...args){calls.push(args); return pending.promise}}})
  const first=ask()
  await ask()
  assert.equal(calls.length,1)
  assert.equal(calls[0][0],'general')
  sim.advance()
  assert.equal(sim.view().tick,1)
  sim.order('B',true)
  pending.resolve({status:'complete',settled:true,text:'C'})
  await first
  sim.advance()
  assert.equal(sim.view().plan,'B')
})
test('accept only at next simulation step and check the deadline again there',async()=>{
  for(const [text,ticks,expected] of [['C',0,'C'],['C',24,'A'],['C.',0,'A'],['',0,'A']]){
    const sim=game()
    const ask=general(sim,{capabilities:()=>({contexts:true}),context:{run:async()=>({status:'complete',settled:true,text})}})
    const done=ask()
    for(let i=0;i<ticks;i++) sim.advance()
    await done
    assert.equal(sim.view().plan,'A')
    sim.advance()
    assert.equal(sim.view().plan,expected)
  }
})
test('unavailable or interrupted general leaves a working local game',async()=>{
  for (const sdk of [null,{capabilities:()=>({contexts:true}),context:{run:async()=>{throw Error('offline')}}}]){
    const sim=game()
    await general(sim,sdk)()
    sim.advance()
    assert.equal(sim.view().plan,'A')
    assert.ok(sim.view().units.some(u=>u.target))
  }
})

test('a settled order awaiting the next step cannot be overwritten or billed twice',async()=>{
  const sim=game()
  let calls=0
  const sdk={capabilities:()=>({contexts:true}),context:{
    run:async()=>({status:'complete',settled:true,text:++calls===1?'C':'D'})
  }}
  const ask=general(sim,sdk)
  await ask()
  await ask()
  await general(sim,sdk)()
  sim.advance()
  assert.equal(calls,1)
  assert.equal(sim.view().plan,'C')
})
test('an order may need two batches, but no reserve keeps a forbidden destination',()=>{
  const sim=game()
  for(let i=0;i<12;i++) sim.advance()
  sim.order('C',false)
  sim.advance()
  sim.order('C',true)
  sim.advance()
  const first=sim.view().units.slice(0,8)
  assert.ok(first.every(u=>u.target===null || u.target==='C'))
  assert.ok(first.some(u=>u.target===null))
  sim.advance()
  assert.ok(sim.view().units.slice(0,8).every(u=>u.target==='C'))
})

test('different units on the same team still occupy distinct positions at the commanded point',()=>{
  const sim=game()
  sim.order('C',true)
  for(let tick=0;tick<45;tick++) sim.advance()
  const team=sim.view().units.filter(u=>!u.team)
  assert.equal(new Set(team.map(u=>[u.x,u.y].join(','))).size,team.length)
})
