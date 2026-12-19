import { useEffect, useRef } from 'react'
import * as THREE from 'three'

/*
  Cinematic 3D FX (Three.js) with:
  - real 3D scene (rings, core, particles, shockwave, 3D number sprite)
  - camera choreography per event
  - lightweight shader pipeline: bright/bloom-like composite + radial motion blur + volumetric-style rays
  Falls back gracefully (reduced motion / small screens -> lower DPR, fewer particles).
*/
export default function ThreeFx({ event, reducedMotion = false, quality = 'auto' }) {
  const mountRef = useRef(null)
  const apiRef = useRef(null)
  const lastId = useRef(null)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const isSmall = window.innerWidth < 700 || (navigator.hardwareConcurrency || 4) <= 4
    const low = reducedMotion || quality === 'low' || (quality === 'auto' && isSmall)
    const dpr = Math.min(window.devicePixelRatio || 1, low ? 1.25 : 2)

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !low, powerPreference: 'high-performance' })
    } catch (error) {
      console.warn('[ThreeFx] WebGL unavailable; using 2D fallback.', error)
      return undefined
    }
    renderer.setPixelRatio(dpr)
    renderer.setClearColor(0x000000, 0)
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100)
    camera.position.set(0, 0.2, 8)

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.7))
    const key = new THREE.PointLight(0xff2d95, 3, 60); key.position.set(4, 3, 6); scene.add(key)
    const fill = new THREE.PointLight(0x00e5ff, 2.5, 60); fill.position.set(-4, -2, 5); scene.add(fill)
    const rim = new THREE.PointLight(0xffe600, 1.8, 60); rim.position.set(0, 4, -3); scene.add(rim)

    const group = new THREE.Group(); scene.add(group)

    // Core "avatar energy" sphere
    const coreGeo = new THREE.SphereGeometry(0.55, low ? 20 : 32, low ? 20 : 32)
    const coreMat = new THREE.MeshStandardMaterial({ color: 0xff2d95, emissive: 0xff2d95, emissiveIntensity: 1.5, metalness: 0.3, roughness: 0.25, transparent: true, opacity: 0.95 })
    const core = new THREE.Mesh(coreGeo, coreMat); group.add(core)

    const ringMat = (color) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, metalness: 0.45, roughness: 0.18, transparent: true, opacity: 0.85 })
    const makeRing = (r, tube, color) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, low ? 12 : 18, low ? 72 : 120), ringMat(color)); group.add(m); return m }
    const r1 = makeRing(1.4, 0.09, 0xff2d95)
    const r2 = makeRing(1.9, 0.06, 0x00e5ff); r2.rotation.x = Math.PI / 3
    const r3 = makeRing(2.5, 0.045, 0xffe600); r3.rotation.y = Math.PI / 4
    const r4 = makeRing(3.1, 0.03, 0x7cff00); r4.rotation.x = -Math.PI / 4; r4.visible = false

    // Shockwave plane
    const shockGeo = new THREE.RingGeometry(0.6, 0.8, low ? 48 : 96)
    const shockMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    const shock = new THREE.Mesh(shockGeo, shockMat); shock.rotation.x = -Math.PI / 2; scene.add(shock)

    // Particles
    const count = low ? 180 : 520
    const pos = new Float32Array(count * 3)
    const vel = new Float32Array(count * 3)
    const col = new Float32Array(count * 3)
    for (let i=0;i<count;i++){ pos[i*3]=(Math.random()-0.5)*2; pos[i*3+1]=(Math.random()-0.5)*2; pos[i*3+2]=(Math.random()-0.5)*2; col[i*3]=1; col[i*3+1]=1; col[i*3+2]=1; }
    const pgeo = new THREE.BufferGeometry()
    pgeo.setAttribute('position', new THREE.BufferAttribute(pos,3))
    pgeo.setAttribute('color', new THREE.BufferAttribute(col,3))
    const pmat = new THREE.PointsMaterial({ size: low ? 0.06 : 0.05, vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    const points = new THREE.Points(pgeo, pmat); scene.add(points)

    // 3D number sprite
    function makeNumberSprite(text, color='#ffe600') {
      const c = document.createElement('canvas'); c.width=256; c.height=256
      const ctx=c.getContext('2d'); if (!ctx) return null; ctx.clearRect(0,0,256,256)
      ctx.font='bold 150px Arial'; ctx.textAlign='center'; ctx.textBaseline='middle'
      ctx.shadowColor=color; ctx.shadowBlur=35; ctx.fillStyle=color; ctx.fillText(String(text),128,140)
      ctx.lineWidth=6; ctx.strokeStyle='rgba(255,255,255,0.35)'; ctx.strokeText(String(text),128,140)
      const tex = new THREE.CanvasTexture(c)
      const mat = new THREE.SpriteMaterial({ map: tex, transparent:true, depthWrite:false, blending: THREE.AdditiveBlending })
      const sp = new THREE.Sprite(mat); sp.scale.set(2.4,2.4,1); sp.position.set(0,0.2,1.8)
      scene.add(sp); return sp
    }
    let numberSprite = null

    // Postprocessing pipeline (shader passes)
    const rtScene = new THREE.WebGLRenderTarget(window.innerWidth * dpr, window.innerHeight * dpr, { depthBuffer: false })
    const rtBright = new THREE.WebGLRenderTarget(Math.max(2, Math.floor(window.innerWidth*dpr*0.5)), Math.max(2, Math.floor(window.innerHeight*dpr*0.5)), { depthBuffer: false })
    const quadScene = new THREE.Scene()
    const quadCam = new THREE.OrthographicCamera(-1,1,1,-1,0,1)
    const quadMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: rtScene.texture },
        tBright: { value: rtBright.texture },
        uTime: { value: 0 },
        uBloom: { value: 0.0 },
        uBlur: { value: 0.0 },
        uRays: { value: 0.0 },
        uFlash: { value: 0.0 },
        uTint: { value: new THREE.Color(0xff2d95) },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform sampler2D tBright; uniform float uTime; uniform float uBloom; uniform float uBlur; uniform float uRays; uniform float uFlash; uniform vec3 uTint;
        varying vec2 vUv;
        void main(){
          vec2 uv = vUv;
          vec2 center = vec2(0.5,0.5);
          vec2 dir = uv - center;
          float dist = length(dir);
          // radial motion blur (sample along direction)
          vec4 base = texture2D(tDiffuse, uv);
          vec3 col = base.rgb;
          float blurAmt = uBlur * 0.035;
          if (blurAmt > 0.0005) {
            vec3 accum = col * 0.4;
            for (int i=1;i<=6;i++){
              float fi = float(i)/6.0;
              accum += texture2D(tDiffuse, uv - dir * blurAmt * fi).rgb;
            }
            col = accum / 3.5;
          }
          // bloom-like add
          vec3 bloom = texture2D(tBright, uv).rgb * (0.8 + uBloom);
          col += bloom;
          // volumetric-style rays
          float rays = 0.0;
          if (uRays > 0.001) {
            for (int i=0;i<10;i++){
              float fi = float(i);
              vec2 suv = uv - dir * (0.02 * fi);
              float m = (1.0 - smoothstep(0.0, 0.7, length(suv - center)));
              rays += m;
            }
            rays = (rays/10.0) * uRays * 0.35;
            col += rays * mix(vec3(1.0), uTint, 0.35);
          }
          // vignette + flash
          col *= (1.0 - smoothstep(0.25, 1.1, dist));
          col += uFlash * vec3(1.0,0.95,0.9);
          gl_FragColor = vec4(col, base.a);
        }`
    })
    quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), quadMat))

    const brightMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: rtScene.texture }, uThreshold: { value: 0.35 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uThreshold; varying vec2 vUv;
        void main(){ vec4 c = texture2D(tDiffuse, vUv); float b = max(max(c.r,c.g),c.b); float m = smoothstep(uThreshold, 1.0, b); gl_FragColor = vec4(c.rgb*m, 1.0); }`
    })
    const brightScene = new THREE.Scene(); brightScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), brightMat))

    // State
    const scheduled = new Set()
    const clearScheduled = () => { for (const id of scheduled) clearTimeout(id); scheduled.clear() }
    const schedule = (fn, delay) => { const id = setTimeout(() => { scheduled.delete(id); fn() }, delay); scheduled.add(id); return id }
    let t=0, raf=0
    let active=0, pulse=0, flash=0
    let targetCam = new THREE.Vector3(0,0.2,8)
    let look = new THREE.Vector3(0,0,0)
    let camShake = 0
    let spinBoost = 0
    let rays = 0
    let blur = 0
    let bloom = 0

    function setColors(hex) {
      const c = new THREE.Color(hex)
      core.material.color.copy(c); core.material.emissive.copy(c)
      r1.material.color.copy(c); r1.material.emissive.copy(c)
      shock.material.color.copy(c)
      quadMat.uniforms.uTint.value.copy(c)
      for (let i=0;i<count;i++){ col[i*3]=c.r; col[i*3+1]=c.g; col[i*3+2]=c.b; }
      pgeo.attributes.color.needsUpdate = true
    }

    function burst(power=1) {
      for(let i=0;i<count;i++){
        const a=Math.random()*Math.PI*2; const b=Math.random()*Math.PI
        const sp=(0.015+Math.random()*0.05)*power
        vel[i*3]=Math.cos(a)*Math.sin(b)*sp; vel[i*3+1]=Math.sin(a)*Math.sin(b)*sp; vel[i*3+2]=Math.cos(b)*sp
      }
      shock.scale.set(0.2,0.2,0.2); shockMat.opacity = 0.8
    }

    function timeline(ev) {
      clearScheduled()
      const p = ev.priority || 10
      // base by type
      const type = String(ev.type||'')
      const isLegend = type==='LEGENDARY'
      const isDom = type==='DOMINANCE'
      const isPower = type==='POWER_UNLEASHED'
      const isCin = type==='CINEMATIC_AWAKENING'
      const isAwake = type==='ENERGY_AWAKENING'
      const isLast = type==='LAST_SECOND'
      const isCrowd = type==='PERFECT_CROWD' || type==='TEAM_SURGE'
      const isMystery = type==='MYSTERY_REVEAL'
      const isComeback = type.includes('COMEBACK') || type.includes('OVERTAKE') || type.includes('CLUTCH') || type.includes('FINAL_STRIKE')

      const main = isLegend ? 0xffe600 : isMystery ? 0xa855f7 : isComeback ? 0x00e5ff : isCrowd ? 0x7cff00 : 0xff2d95
      setColors(main)
      r2.material.color.setHex(isLegend?0xff2d95:0x00e5ff); r2.material.emissive.setHex(isLegend?0xff2d95:0x00e5ff)
      r3.material.color.setHex(isLegend?0x00e5ff:0xffe600); r3.material.emissive.setHex(isLegend?0x00e5ff:0xffe600)
      r4.visible = p >= 75

      active = 1
      pulse = isLegend?2.4:isDom?1.9:isPower?1.5:isCin?1.2:isAwake?0.8:1.0
      bloom = isLegend?1.4:isDom?1.1:isPower?0.9:isCin?0.7:0.5
      rays = isLegend?1.2:isDom?0.9:isPower?0.7:isCin?0.5:0.25
      blur = isLast?0.9:isComeback?0.7:0.4
      flash = isLegend?0.25:isDom?0.18:0.12
      spinBoost = isLegend?2.2:isDom?1.8:1.2
      camShake = isLegend?0.25:isDom?0.18:0.08

      // camera choreography (10-step feel compressed to key beats)
      targetCam.set(0, 0.25, 7.2)
      schedule(()=>{ targetCam.set(0.2, 0.35, 5.6); blur = Math.max(blur,0.8); }, 120)      // zoom in
      schedule(()=>{ burst(p>=90?2.2:p>=75?1.7:1.2); flash = Math.max(flash,0.18); }, 260)  // burst
      schedule(()=>{ targetCam.set(-0.35, 0.1, 5.2); spinBoost = (p>=75?2.4:1.6); }, 520)     // orbit beat
      schedule(()=>{ targetCam.set(0, 0.15, 4.9); bloom = Math.max(bloom,1.0); rays=Math.max(rays,0.8); }, 900) // hero moment
      schedule(()=>{ targetCam.set(0, 0.2, 6.4); blur *= 0.5; }, 1500)                        // settle
      schedule(()=>{ targetCam.set(0, 0.2, 8.0); camShake = 0; }, 2400)                       // return

      // number sprite
      if (numberSprite) { scene.remove(numberSprite); numberSprite.material.map.dispose(); numberSprite.material.dispose(); numberSprite=null }
      const num = ev.streak || (type==='CINEMATIC_AWAKENING'?3:type==='ENERGY_AWAKENING'?2:null)
      if (num) numberSprite = makeNumberSprite(num, isLegend?'#ffe600':'#00e5ff')
    }

    const animate = () => {
      t += 0.016
      // idle motion
      core.rotation.y += 0.01
      r1.rotation.z += (0.01 + pulse*0.015) * (1+spinBoost*0.2)
      r1.rotation.x += 0.005
      r2.rotation.z -= (0.012 + pulse*0.01)
      r2.rotation.y += 0.008
      r3.rotation.x += 0.01
      r3.rotation.z += 0.006
      r4.rotation.y -= 0.01
      r4.rotation.z += 0.005
      const s = 1 + pulse*0.12*Math.sin(t*6)
      group.scale.setScalar(s)
      core.scale.setScalar(1 + pulse*0.18*Math.sin(t*5 + 0.4))

      // camera
      const shake = camShake * (active > 0.05 ? 1 : 0)
      camera.position.x += ((targetCam.x + Math.sin(t*18)*0.03*shake) - camera.position.x) * 0.08
      camera.position.y += ((targetCam.y + Math.cos(t*16)*0.03*shake) - camera.position.y) * 0.08
      camera.position.z += (targetCam.z - camera.position.z) * 0.08
      const lx = look.x + Math.sin(t*0.6)*0.08
      const ly = look.y + Math.cos(t*0.5)*0.05
      camera.lookAt(lx, ly, 0)

      // particles
      const arr = pgeo.attributes.position.array
      for(let i=0;i<count;i++){
        arr[i*3]+=vel[i*3]; arr[i*3+1]+=vel[i*3+1]; arr[i*3+2]+=vel[i*3+2]
        vel[i*3]*=0.96; vel[i*3+1]*=0.96; vel[i*3+2]*=0.96
        // gentle pull back
        arr[i*3]*=0.995; arr[i*3+1]*=0.995; arr[i*3+2]*=0.995
      }
      pgeo.attributes.position.needsUpdate = true

      // shockwave
      if (shockMat.opacity > 0.01) {
        shock.scale.multiplyScalar(1.06)
        shockMat.opacity *= 0.93
      }

      // decay
      pulse *= 0.965
      active *= 0.975
      flash *= 0.9
      blur *= 0.94
      bloom *= 0.985
      rays *= 0.985
      spinBoost *= 0.97
      camShake *= 0.96

      const visible = active > 0.02
      group.visible = visible
      points.visible = visible
      shock.visible = shockMat.opacity > 0.01
      if (numberSprite) { numberSprite.visible = visible; numberSprite.position.y = 0.2 + Math.sin(t*2.2)*0.08 }

      // render with shader pipeline
      quadMat.uniforms.uTime.value = t
      quadMat.uniforms.uBloom.value = visible ? bloom : 0
      quadMat.uniforms.uBlur.value = visible ? blur : 0
      quadMat.uniforms.uRays.value = visible ? rays : 0
      quadMat.uniforms.uFlash.value = visible ? flash : 0

      renderer.setRenderTarget(rtScene)
      renderer.render(scene, camera)
      // bright pass
      renderer.setRenderTarget(rtBright)
      renderer.render(brightScene, quadCam)
      // composite
      renderer.setRenderTarget(null)
      renderer.render(quadScene, quadCam)

      raf = requestAnimationFrame(animate)
    }
    raf = requestAnimationFrame(animate)

    const onResize = () => {
      const w = window.innerWidth, h = window.innerHeight
      camera.aspect = w/h; camera.updateProjectionMatrix()
      renderer.setSize(w,h)
      rtScene.setSize(Math.floor(w*dpr), Math.floor(h*dpr))
      rtBright.setSize(Math.max(2, Math.floor(w*dpr*0.5)), Math.max(2, Math.floor(h*dpr*0.5)))
    }
    window.addEventListener('resize', onResize)

    apiRef.current = { trigger(ev) { timeline(ev) } }

    return () => {
      cancelAnimationFrame(raf); clearScheduled(); window.removeEventListener('resize', onResize)
      rtScene.dispose(); rtBright.dispose()
      scene.traverse((object) => {
        if (object.geometry && typeof object.geometry.dispose === 'function') object.geometry.dispose()
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material]
          materials.forEach((material) => {
            if (material.map && typeof material.map.dispose === 'function') material.map.dispose()
            if (typeof material.dispose === 'function') material.dispose()
          })
        }
      })
      renderer.dispose()
      renderer.forceContextLoss?.()
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement)
    }
  }, [reducedMotion, quality])

  useEffect(() => {
    if (!event || !event.id || lastId.current === event.id) return
    lastId.current = event.id
    apiRef.current?.trigger(event)
  }, [event])

  return <div ref={mountRef} style={{position:'fixed',inset:0,zIndex:9996,pointerEvents:'none'}} />
}
