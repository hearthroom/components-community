import {game,points} from './simulation.mjs'

const canvas=document.querySelector('canvas')
const ctx=canvas.getContext('2d')
const text=(id,value)=>{document.getElementById(id).textContent=value}
const colors=['#76ead8','#ffc17e']
let sim=game(), paused=false

function draw(){
  const {units,counts,scores,plan,hard,tick}=sim.view()
  const w=canvas.clientWidth,h=canvas.clientHeight
  const scale=devicePixelRatio
  canvas.width=Math.round(w*scale)
  canvas.height=Math.round(h*scale)
  ctx.scale(scale,scale)
  ctx.fillStyle='#192b3c'
  ctx.fillRect(0,0,w,h)
  const x=v=>w*(0.09+0.0082*v)
  const y=v=>h*v/100
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  ctx.font='bold 16px system-ui'
  for(const [id,row] of Object.entries(points)){
    ctx.fillStyle='#243c50'
    ctx.fillRect(0,y(row)-h*.135,w,h*.27)
    ctx.strokeStyle=plan===id ? '#fff' : '#7690a6'
    ctx.lineWidth=plan===id ? 2 : 1
    ctx.strokeRect(x(35),y(row)-h*.12,x(65)-x(35),h*.24)
    ctx.fillStyle='#fff'
    ctx.fillText(id,x(28),y(row))
    for(let team=0;team<2;team++){
      ctx.fillStyle=colors[team]
      ctx.fillText(String(counts[id][team]),team?w-15:15,y(row))
    }
  }
  units.forEach((u,i)=>{
    if(!u.target) return
    const col=colors[u.team]
    const left=x(u.x), top=y(u.y+(u.team?5:-5))
    if(i<8){
      ctx.strokeStyle=col
      ctx.lineWidth=1
      ctx.beginPath()
      ctx.moveTo(left,top)
      ctx.lineTo(x(50+u.dx),y(points[u.target]+u.dy-5))
      ctx.stroke()
    }
    ctx.fillStyle=col
    const r=Math.min(5,w*.008,h*.016)
    if(u.team) ctx.fillRect(left-r,top-r,2*r,2*r)
    else {
      ctx.beginPath()
      ctx.arc(left,top,r,0,Math.PI*2)
      ctx.fill()
    }
  })
  for(const b of document.querySelectorAll('[data-point]')) b.setAttribute('aria-pressed',String(b.dataset.point===plan))
  for(const b of document.querySelectorAll('[data-hard]')) b.setAttribute('aria-pressed',String(Boolean(+b.dataset.hard)===hard))
  text('blue','青隊 '+scores[0])
  text('orange','橙隊 '+scores[1])
  const reserve=units.slice(0,8)
  const pending=reserve.filter(u=>!u.target).length
  const split=Object.keys(points).map(id=>id+' '+reserve.filter(u=>u.target===id).length).join('　')
  text('targets','機動隊目標　'+split+(pending?'　待命 '+pending:''))
  const u=units[0]
  text('reason',u.target?'一號 → '+u.target+'　'+(hard?'命令限定 '+plan:'優先 '+plan+' 加 2 分')+'，本次評分 '+u.reason:'一號等待分派')
  text('clock','第 '+tick+' 步')
  text('pause',paused?'繼續':'暫停')
}
for(const button of document.querySelectorAll('nav button')) button.onclick=()=>{
  const {plan,hard}=sim.view()
  sim.order(button.dataset.point??plan,button.dataset.hard===undefined ? hard : Boolean(+button.dataset.hard))
  sim.advance()
  draw()
}
document.getElementById('pause').onclick=()=>{paused=!paused;draw()}
document.getElementById('restart').onclick=()=>{sim=game();sim.advance();draw()}
window.addEventListener('resize',draw)
setInterval(()=>{if(!document.hidden&&!paused){sim.advance();draw()}},200)
sim.advance()
draw()
