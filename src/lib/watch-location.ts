import { Capacitor } from "@capacitor/core"
import { Geolocation } from "@capacitor/geolocation"

// The device's position as it changes, from the browser on the web and from
// the phone's own location service in the apps.
//
// In the apps, the web view's navigator.geolocation asks in WebKit's words:
// "“localhost” would like to use your current location", naming the app's
// local origin, and iOS asks again each time the app starts, even with the
// permission already granted. The native plugin asks once, in the system's
// own prompt with the app's name and the reason in Info.plist.

export interface LocationFix {
  lat: number
  lng: number
  accuracy: number
}

const OPTIONS = { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 }

// Starts watching and returns the function that stops it. onError is called
// when there is no position to give: permission refused, location services
// off, or none found in time.
export function watchLocation(onFix: (fix: LocationFix) => void, onError: () => void): () => void {
  if (Capacitor.isNativePlatform()) return watchNative(onFix, onError)
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    onError()
    return () => {}
  }
  const id = navigator.geolocation.watchPosition(
    (pos) => onFix({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
    () => onError(),
    OPTIONS
  )
  return () => navigator.geolocation.clearWatch(id)
}

function watchNative(onFix: (fix: LocationFix) => void, onError: () => void): () => void {
  let stopped = false
  let watchId: string | null = null

  ;(async () => {
    try {
      const status = await Geolocation.requestPermissions({ permissions: ["location"] })
      if (stopped) return
      if (status.location === "denied") {
        onError()
        return
      }
      const id = await Geolocation.watchPosition(OPTIONS, (pos, err) => {
        if (stopped) return
        if (err || !pos) onError()
        else onFix({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy })
      })
      if (stopped) void Geolocation.clearWatch({ id })
      else watchId = id
    } catch {
      // Location services switched off for the whole phone.
      if (!stopped) onError()
    }
  })()

  return () => {
    stopped = true
    if (watchId) void Geolocation.clearWatch({ id: watchId })
  }
}
