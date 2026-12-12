import { useEffect, useRef } from 'react'

/*
  Lightweight real-time canvas FX (particles/rings/shockwaves).
  Not a full Three.js scene, but real rendered effects driven by game events.
*/
export default function FxCanvas({ event }) {
  const ref = useRef(null)
  const particles = useRef([])
  const rings = useRef([])
  const raf = useRef(0)
  const lastEvent = useRef(null)

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return undefined
    let w=0,h=0
    const resize = () => { w = c.width = window.innerWidth; h = c.height = window.innerHeight }
    resize()
    window.addEventListener('resize', resize)

    const spawnBurst = (x,y,count,color,speed=4,size=3) => {
      if (particles.current.length > 800) particles.current.splice(0, particles.current.length - 800)
      for (let i=0;i<count;i++){
        const a = Math.random()*Math.PI*2
        const v = speed*(0.3+Math.random())
        particles.current.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,life:1,decay:0.008+Math.random()*0.015,size:size*(0.5+Math.random()),color})
      }
      if (particles.current.length > 900) particles.current.splice(0, particles.current.length - 900)
    }
    const spawnRing = (x,y,color,maxR=220) => { rings.current.push({x,y,r:10,maxR,life:1,color}) }
    const tick = () => {
      raf.current = 0
      const active = particles.current.length > 0 || rings.current.length > 0
      if (!active) { ctx.clearRect(0,0,w,h); return }
      ctx.clearRect(0,0,w,h)
      // rings
      rings.current = rings.current.filter(r=>r.life>0)
      for (const r of rings.current){
        r.r += (r.maxR-r.r)*0.08 + 2
        r.life -= 0.015
        ctx.beginPath(); ctx.arc(r.x,r.y,r.r,0,Math.PI*2)
        ctx.strokeStyle = r.color.replace('ALPHA', String(Math.max(0,r.life*0.8)))
        ctx.lineWidth = 3; ctx.stroke()
      }
      // particles
      particles.current = particles.current.filter(p=>p.life>0)
      for (const p of particles.current){
        p.x += p.vx; p.y += p.vy; p.vy += 0.02; p.life -= p.decay
        ctx.globalAlpha = Math.max(0,p.life)
        ctx.fillStyle = p.color
        ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,Math.PI*2); ctx.fill()
        // glow
        ctx.globalAlpha = Math.max(0,p.life*0.25)
        ctx.beginPath(); ctx.arc(p.x,p.y,p.size*3,0,Math.PI*2); ctx.fill()
      }
      ctx.globalAlpha = 1
      if (particles.current.length || rings.current.length) raf.current = requestAnimationFrame(tick)
    }
    const startLoop = () => { if (!raf.current) raf.current = requestAnimationFrame(tick) }

    // expose spawn through element dataset hack? instead use custom event
    const handler = (e) => {
      const d = e.detail || {}
      const x = d.x ?? w/2; const y = d.y ?? h/2
      const power = d.power || 1
      const colors = d.colors || ['#ff2d95','#00e5ff','#ffe600','#7CFF00','#a855f7']
      spawnBurst(x,y, 40*power, colors[0], 3+power, 2+power)
      spawnBurst(x,y, 30*power, colors[1], 4+power, 2+power*0.7)
      spawnBurst(x,y, 20*power, colors[2], 2+power*1.5, 3)
      spawnRing(x,y,'rgba(255,45,149,ALPHA)', 120+power*60)
      spawnRing(x,y,'rgba(0,229,255,ALPHA)', 80+power*50)
      if (power >= 3) spawnRing(x,y,'rgba(255,230,0,ALPHA)', 180+power*40)
      startLoop()
    }
    window.addEventListener('pq-fx', handler)

    return () => { cancelAnimationFrame(raf.current); window.removeEventListener('resize', resize); window.removeEventListener('pq-fx', handler) }
  }, [])

  useEffect(() => {
    if (!event || !event.id || lastEvent.current === event.id) return
    lastEvent.current = event.id
    const power = event.priority >= 90 ? 4 : event.priority >= 75 ? 3 : event.priority >= 55 ? 2 : 1
    const colors = event.type === 'LEGENDARY' ? ['#ffe600','#ffb800','#ff2d95','#00e5ff','#fff']
      : event.type === 'MYSTERY_REVEAL' ? ['#a855f7','#00e5ff','#334','#88f','#fff']
      : ['#ff2d95','#00e5ff','#ffe600','#7CFF00','#a855f7']
    window.dispatchEvent(new CustomEvent('pq-fx', { detail: { power, colors } }))
  }, [event])

  return <canvas ref={ref} style={{position:'fixed',inset:0,zIndex:9997,pointerEvents:'none'}} />
}
