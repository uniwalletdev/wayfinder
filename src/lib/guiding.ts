// Whether someone is being guided right now, for things outside the map that
// must keep out of their way (the banner).
let guiding = false
const listeners = new Set<() => void>()

export function setGuiding(on: boolean): void {
  if (on === guiding) return
  guiding = on
  listeners.forEach((l) => l())
}
export const isGuiding = () => guiding
export function onGuiding(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
