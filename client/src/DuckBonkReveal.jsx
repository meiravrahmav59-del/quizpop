import { useEffect, useMemo, useState } from 'react'
import * as SFX from './soundSystem'
import './duck-bonk.css'

// Comic warps used when there is no processed portrait: the consented source
// photo (or the emoji fallback) still gets visibly deformed after the bonk.
// Real faces get one of the 30 processed presets from the on-device pipeline.
const FALLBACK_WARPS = ['duck-warp-a', 'duck-warp-b', 'duck-warp-c', 'duck-warp-d', 'duck-warp-e', 'duck-warp-f']
function seedOf(value) {
  let h = 0
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) | 0
  return Math.abs(h)
}

/**
 * A harmless cartoon reveal: a friendly duck waddles across a small theatre
 * stage toward the portrait seated in a witness chair, taps the spring cushion
 * beside the chair with a padded toy mallet, and reveals the processed funny
 * portrait. The mallet never touches the participant or their face.
 */
export default function DuckBonkReveal({
  originalPhoto = null,
  funnyPhoto = null,
  fallback = '🙂',
  alt = 'תמונת משתתף',
  visible = true,
  reducedMotion = false,
  variant = 'quick',
  animateWithoutPhoto = false,
  playSound = true,
  intensity = 3,
  className = '',
  style,
}) {
  const [phase, setPhase] = useState('idle')
  const cinematic = variant === 'cinematic'
  const shouldAnimate = Boolean(visible && (funnyPhoto || animateWithoutPhoto))
  const timings = useMemo(() => cinematic
    ? { impact: 1780, reveal: 2050, finish: 3050, walk: '1.35s', hammerDelay: '1.28s', hammerDuration: '.52s' }
    : { impact: 580, reveal: 720, finish: 1150, walk: '.70s', hammerDelay: '.35s', hammerDuration: '.38s' }, [cinematic])
  const warpClass = useMemo(
    () => FALLBACK_WARPS[seedOf(`${fallback}|${funnyPhoto ? funnyPhoto.length : 0}|${originalPhoto ? originalPhoto.length : 0}`) % FALLBACK_WARPS.length],
    [fallback, funnyPhoto, originalPhoto]
  )

  useEffect(() => {
    if (!visible) {
      setPhase('idle')
      return undefined
    }
    if (!shouldAnimate || reducedMotion) {
      setPhase('done')
      return undefined
    }

    let alive = true
    setPhase('walk')
    const impactTimer = setTimeout(() => {
      if (!alive) return
      setPhase('impact')
      if (playSound) {
        try { SFX.sfxCourtroom() } catch {}
      }
    }, timings.impact)
    const revealTimer = setTimeout(() => {
      if (!alive) return
      setPhase('revealed')
      // The boing on the tap is the single sound cue; avoid stacking a second
      // drum-roll here while the face effect is already playing.
    }, timings.reveal)
    const finishTimer = setTimeout(() => { if (alive) setPhase('done') }, timings.finish)
    return () => {
      alive = false
      clearTimeout(impactTimer)
      clearTimeout(revealTimer)
      clearTimeout(finishTimer)
    }
  }, [visible, shouldAnimate, reducedMotion, playSound, timings])

  const isRevealed = phase === 'revealed' || phase === 'done'
  const isPlaying = phase === 'walk' || phase === 'impact' || phase === 'revealed'
  const isBonked = phase === 'impact' || isRevealed
  const showFallback = !funnyPhoto && !originalPhoto
  const heat = Math.max(1, Math.min(5, Math.round(Number(intensity) || 3)))
  const vars = {
    '--db-walk-duration': timings.walk,
    '--db-hammer-delay': timings.hammerDelay,
    '--db-hammer-duration': timings.hammerDuration,
    '--db-heat': String(heat),
  }

  return (
    <div
      className={`duck-bonk-frame duck-bonk-${variant} ${cinematic ? 'duck-bonk-cinematic' : ''} ${heat >= 4 ? 'duck-bonk-hot' : ''} ${shouldAnimate && isBonked ? 'is-bonked' : ''} ${isPlaying ? 'is-playing' : ''} ${phase === 'impact' ? 'is-impact' : ''} ${isRevealed ? 'is-revealed' : ''} ${className}`.trim()}
      style={{ ...vars, ...style }}
      role="img"
      aria-label={alt}
    >
      {cinematic && <div className="duck-bonk-stage-curtains" aria-hidden="true" />}
      {cinematic && <div className="duck-bonk-spotlight" aria-hidden="true" />}
      {cinematic && <div className="duck-bonk-flash" aria-hidden="true" />}
      {cinematic && <div className="duck-bonk-shockwave" aria-hidden="true" />}
      {cinematic && <div className="duck-bonk-shockwave second" aria-hidden="true" />}
      {cinematic && <div className="duck-bonk-dust" aria-hidden="true">{[0,1,2,3,4,5].map((index) => <i key={index} style={{ '--i': index }} />)}</div>}
      {cinematic && (
        <div className="duck-bonk-confetti" aria-hidden="true">
          {Array.from({ length: 14 }).map((_, index) => {
            const angle = (index * 25.7 - 90) * (Math.PI / 180)
            return <i key={index} style={{ '--i': index, '--tx': `${Math.round(Math.cos(angle) * 150)}px`, '--ty': `${Math.round(Math.sin(angle) * 150 + 70)}px`, '--d': `${(index % 4) * 0.05}s` }} />
          })}
        </div>
      )}
      {cinematic && (
        <div className="duck-bonk-chair" aria-hidden="true">
          <div className="duck-bonk-chair-back" />
          <div className="duck-bonk-seated-body"><i /></div>
          <div className="duck-bonk-chair-seat" />
          <div className="duck-bonk-chair-legs" />
        </div>
      )}
      {originalPhoto && (
        <img
          className={`duck-bonk-photo original ${isRevealed && funnyPhoto ? 'is-hidden' : ''}`}
          src={originalPhoto}
          alt=""
          draggable="false"
        />
      )}
      {funnyPhoto && (
        <img
          className={`duck-bonk-photo funny ${isRevealed ? 'is-visible' : 'is-hidden'}`}
          src={funnyPhoto}
          alt=""
          draggable="false"
        />
      )}
      {showFallback && (
        <div className={`duck-bonk-fallback ${isRevealed && animateWithoutPhoto ? (cinematic ? warpClass : 'is-silly') : ''}`} aria-hidden="true">
          {isRevealed && animateWithoutPhoto ? '🤪' : fallback}
        </div>
      )}
      {cinematic && <div className="duck-bonk-stage-floor" aria-hidden="true" />}
      {cinematic && <div className="duck-bonk-cushion" aria-hidden="true"><span>בּוֹיְנְג!</span></div>}
      {!originalPhoto && funnyPhoto && !isRevealed && <div className="duck-bonk-secret-shade" aria-hidden="true" />}

      {isPlaying && (
        <>
          <svg className="duck-bonk-mascot" viewBox="0 0 190 156" aria-hidden="true" focusable="false">
            <ellipse cx="83" cy="139" rx="57" ry="8" fill="rgba(0,0,0,.22)" />
            <g className="duck-bonk-body">
              <path d="M40 119 L35 140 L57 140 L64 121 M100 120 L105 141 L127 141 L122 116" fill="none" stroke="#f29b22" strokeWidth="8" strokeLinecap="round" />
              <path d="M28 87 C28 54 51 39 83 43 C118 45 140 72 135 103 C131 128 108 137 77 133 C46 130 28 113 28 87Z" fill="#ffd943" stroke="#d99516" strokeWidth="4" />
              <path d="M48 84 C56 68 75 66 91 80 C80 91 66 99 52 101Z" fill="#ffec83" opacity=".9" />
              <circle cx="116" cy="43" r="29" fill="#ffe45a" stroke="#d99516" strokeWidth="4" />
              <path d="M138 51 C154 48 169 55 174 63 C162 72 147 74 135 66Z" fill="#ff922e" stroke="#d46a17" strokeWidth="3" strokeLinejoin="round" />
              <ellipse cx="123" cy="38" rx="5.7" ry="8" fill="#39233b" />
              <circle cx="125" cy="35" r="2" fill="#fff" />
              <path d="M94 22 Q101 7 111 18" fill="none" stroke="#f7bd2a" strokeWidth="6" strokeLinecap="round" />
              <path d="M61 101 Q83 121 105 101" fill="none" stroke="#e2a51a" strokeWidth="4" strokeLinecap="round" opacity=".55" />
              <path d="M35 141 l-14 4 M49 141 l-13 5 M108 142 l-13 5 M125 142 l-13 5" stroke="#ed8b1b" strokeWidth="5" strokeLinecap="round" />
            </g>
            <g className="duck-bonk-hammer">
              <path d="M153 41 L146 104" stroke="#fff" strokeWidth="15" strokeLinecap="round" />
              <path d="M153 41 L146 104" stroke="#efb63d" strokeWidth="9" strokeLinecap="round" />
              <rect x="120" y="20" width="69" height="31" rx="14" fill="#ff70b1" stroke="#fff" strokeWidth="4" />
              <rect x="128" y="25" width="53" height="8" rx="4" fill="#ffd1e6" opacity=".9" />
              <path d="M122 45 Q154 58 186 45" fill="none" stroke="#c83d82" strokeWidth="3" opacity=".75" />
            </g>
          </svg>
          {cinematic && <div className="duck-bonk-impact-ring" aria-hidden="true" />}
          <div className="duck-bonk-stars" aria-hidden="true">✨⭐💫</div>
          <div className="duck-bonk-word" aria-hidden="true">בּוֹנְק!</div>
        </>
      )}
    </div>
  )
}
