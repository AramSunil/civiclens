import { cosine, screenPhoto, visionReady } from './vision.mjs'
import { MAX_ISSUES } from '../shared.mjs'
import sharp from 'sharp'

// Collapse similar views of a single issue, even when the camera pans back.
// Same-category subjects that look different can remain separate.
export function sceneGroups(frames) {
  const groups = []
  for (const f of frames) {
    if (f.category === 'Other') continue
    const match = groups.find(
      (g) =>
        g[0].category === f.category &&
        (cosine(g[0].vector, f.vector) >= 0.92 ||
          (g.at(-1).at === f.at - 1 && cosine(g.at(-1).vector, f.vector) >= 0.81)),
    )
    if (match) match.push(f)
    else groups.push([f])
  }
  // Avoid turning brief transitions into extra tickets in a longer clip.
  const stable = groups.filter((g) => g.length >= 2 || frames.length <= 3)
  const candidates = stable.length
    ? stable
    : groups
        .slice()
        .sort((a, b) => b.length - a.length)
        .slice(0, 1)
  return candidates
    .slice(0, MAX_ISSUES)
    .map((g) => g[Math.floor(g.length / 2)])
    .sort((a, b) => a.at - b.at)
}

export async function scanFrames(frames) {
  let automatic = visionReady()
  const labelled = []
  if (automatic) {
    try {
      let last
      for (const [at, frame] of frames.entries()) {
        const small = await sharp(frame)
          .resize(24, 24, { fit: 'fill' })
          .removeAlpha()
          .raw()
          .toBuffer()
        if (
          !last ||
          small.reduce((sum, v, i) => sum + Math.abs(v - last.small[i]), 0) > small.length * 2
        ) {
          last = { small, result: await screenPhoto(frame) }
        }
        labelled.push({ at, ...last.result })
      }
    } catch {
      automatic = false
    }
  }
  const suggestions = automatic ? sceneGroups(labelled) : []
  if (!suggestions.length) suggestions.push({ at: 0, category: 'Other' })
  return {
    automatic,
    issues: suggestions.map(({ at, category }) => ({
      at,
      category,
      thumb: 'data:image/jpeg;base64,' + frames[at].toString('base64'),
    })),
  }
}
