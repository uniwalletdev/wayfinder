// One permission for the compass and the step counter.
//
// On iPhone and iPad, Safari and the app's web view gate both
// DeviceOrientationEvent (the compass) and DeviceMotionEvent (steps) behind
// requestPermission(), which only works from a tap. They are one permission
// ("Motion & Orientation Access"), but asking for each separately from the
// same tap could leave the second one refused, so it took a second tap. Here
// the compass is asked first; once granted, the motion request needs no tap,
// because the permission is already given. Everywhere else (Android, desktop)
// there is nothing to ask, and both sensors start straight away.

type Answer = "granted" | "denied" | "default"
type PermissionCtor = { requestPermission?: () => Promise<Answer> }

let pending: Promise<boolean> | null = null
let refused = false

function ctors(): { orientation?: PermissionCtor; motion?: PermissionCtor } {
  if (typeof window === "undefined") return {}
  return {
    orientation: window.DeviceOrientationEvent as unknown as PermissionCtor | undefined,
    motion: window.DeviceMotionEvent as unknown as PermissionCtor | undefined,
  }
}

// True on devices that ask before giving the compass or motion (iOS 13+).
export function motionNeedsPermission(): boolean {
  const { orientation, motion } = ctors()
  return typeof orientation?.requestPermission === "function" || typeof motion?.requestPermission === "function"
}

// True once the person has said no: asking again would not show a prompt.
export function motionRefused(): boolean {
  return refused
}

// Asks once and shares the answer with every caller. Resolves true when the
// sensors may be used. Without a tap on iOS it resolves false and can be asked
// again on the next tap; with "Don't Allow" it stays false.
export function requestMotionPermission(): Promise<boolean> {
  if (pending) return pending
  if (typeof window === "undefined") return Promise.resolve(false)
  const { orientation, motion } = ctors()
  if (!motionNeedsPermission()) {
    pending = Promise.resolve(!!(orientation || motion))
    return pending
  }
  // Called synchronously from the tap: the first request must start before
  // any await, or the tap no longer counts.
  const first = orientation?.requestPermission ?? motion?.requestPermission
  const second = orientation?.requestPermission ? motion?.requestPermission : undefined
  const attempt = (async () => {
    try {
      const answer = await first!.call(orientation?.requestPermission ? orientation : motion)
      if (answer !== "granted") {
        if (answer === "denied") refused = true
        return false
      }
      // Already granted, so this resolves without a tap.
      if (second) await second.call(motion).catch(() => "granted")
      return true
    } catch {
      // Not from a tap (or not allowed in this frame): try again on the next.
      return false
    }
  })()
  pending = attempt.then((ok) => {
    if (!ok && !refused) pending = null
    return ok
  })
  return pending
}
