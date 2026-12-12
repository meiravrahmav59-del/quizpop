import FxCanvas from './FxCanvas'
import ThreeFx from './ThreeFx'

// Keep ordinary live-round moments on the lightweight canvas. WebGL is reserved
// for a small number of end-of-game / reveal events, never the regular 6-streak cue.
const CINEMATIC_3D_EVENTS = new Set([
  'CLUTCH_VICTORY', 'MYSTERY_REVEAL',
])

// The 2D canvas remains as a lightweight fallback while the WebGL layer adds depth.
export default function EffectLayers({ event, reducedMotion = false }) {
  // Reduced-motion mode must suppress the animated 2D canvas as well as WebGL.
  // Keeping the cue silent is preferable to animating against the user's setting.
  if (!event || reducedMotion) return null
  const use3D = CINEMATIC_3D_EVENTS.has(event.type)
  return (
    <>
      <FxCanvas event={event} />
      {use3D ? <ThreeFx event={event} reducedMotion={false} quality="auto" /> : null}
    </>
  )
}
