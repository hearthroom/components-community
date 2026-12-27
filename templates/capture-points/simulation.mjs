import {step, resolvePlan} from '../../components/local-decision/dist/index.mjs'

export const points = {A:18, B:50, C:82}
const plans = Object.keys(points)
const speed = 4
const approach = (x,to) => x + Math.sign(to-x) * Math.min(Math.abs(to-x),speed)

export function game() {
  let tick = 0, round = 0, state = null, queued = null, pending = false
  let plan = 'A', hard = false, changed = false
  const scores = [0,0]
  const units = Array.from({length:48},(_,index)=>{
    const team = Number(index>=24), home = plans[index%3]
    return {id:String(index), team, home, x:team ? 94 : 6, y:points[home],
      dx:(Math.floor(index%24/2)-5.5)*2.4, dy:index%2 ? 2 : -2,
      target:null}
  })
  function count() {
    const result={A:[0,0],B:[0,0],C:[0,0]}
    for(const u of units) for(const id of plans) {
      if(Math.abs(u.x-50)<=15 && Math.abs(u.y-points[id])<=11) result[id][u.team]++
    }
    return result
  }
  function order(id,required) {
    if (!plans.includes(id)) return
    plan=id
    hard=required
    round++
    changed=true
  }
  const current = () => ({epoch:1,round,tick,options:plans.slice(),fallback:'A'})
  function advance() {
    tick++
    if(queued){
      const command=resolvePlan(plan,queued.request,queued.reply,current())
      queued=null
      if(command.reason==='accepted') order(command.id,hard)
    }
    const counts=count()
    const actors=units.map((u,i)=>{
      const reserve=i<8
      return {id:u.id, wake:reserve && changed,
        order:reserve ? hard ? {allow:[plan]} : {prefer:{[plan]:2}} : undefined,
        actions:plans.map(id=>({
          id,legal:true,score:(id===u.home ? 4 : 0) +
            Math.sign(counts[id][1-u.team]-counts[id][u.team]) - Math.abs(points[id]-u.y)/32
        }))}
    })
    const result=step(state,{tick,actors},{seed:'outposts',interval:4,batchSize:12,margin:0.5,debug:true})
    state=result.state
    changed=false
    for(const [i,u] of units.entries()){
      const decision=result.choices[i]
      u.target=decision.id
      if(decision.evaluated) u.reason=decision.trace.find(r=>r.reason==='selected')?.total
      if(!u.target) continue
      u.x=approach(u.x,50+u.dx)
      u.y=approach(u.y,points[u.target]+u.dy)
    }
    for(const [left,right] of Object.values(count())) if(left!==right) scores[Number(right>left)]++
  }
  return {advance, order, current,
    beginRequest(){
      if(pending || queued) return null
      pending=true
      return {...current(),expiresAt:tick+25}
    },
    finishRequest(request,reply){
      pending=false
      queued={request,reply}
    },
    view:()=>({tick,plan,hard,counts:count(),scores:[...scores],units:units.map(u=>({...u}))})}
}

// Optional card-side adapter. Only a player/author event calls ask. A local
// deadline discards the order, never cancels or refunds the platform operation.
export function general(sim,sdk) {
  return async function ask() {
    const request=sim.beginRequest()
    if(!request) return
    let reply=null
    try {
      if(!sdk?.capabilities()?.contexts) return
      reply=await sdk.context.run('general',{
        options:request.options.slice(),summary:JSON.stringify(sim.view().counts)
      })
    } catch { /* Continue under the last plan. */ }
    finally { sim.finishRequest(request,reply) }
  }
}
