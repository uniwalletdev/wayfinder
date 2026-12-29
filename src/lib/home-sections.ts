// What the home screen leads with (src/components/ExploreSheet.tsx): what
// Findway does best first. Hospital groups with inside maps, then single
// hospitals with inside maps, then, smaller, the other hospitals near the
// person, which Findway can only give directions to. Pure.
import type { Coordinates, VenueSummary } from "./types"
import type { NearVenue } from "./explore"
import { distanceMeters } from "./routing"
import { groupMembers, keysOf, type GroupMemberRow, type HospitalGroup } from "./hospital-groups"

export interface HomeGroup {
  group: HospitalGroup
  // Mapped hospitals first, then nearest.
  members: GroupMemberRow[]
  mapped: number
  nearestM: number
}

export interface HomeSections {
  groups: HomeGroup[]
  // Mapped hospitals in no group.
  mapped: NearVenue[]
  // Nearby hospitals without an inside map (only with a position).
  others: NearVenue[]
  // Every hospital with an inside map, for "Inside maps for N hospitals".
  mappedTotal: number
}

const isHospital = (v: VenueSummary) => v.visibility === "public" && v.category === "hospital" && !v.illustrative

export function homeSections(input: {
  venues: readonly VenueSummary[]
  groups: readonly HospitalGroup[]
  venueByKey: Map<string, VenueSummary>
  ref: Coordinates | null
  country: string
  // Listings that are not a hospital of their own (a unit, another name).
  skip?: ReadonlySet<string>
}): HomeSections {
  const { venues, groups, venueByKey, ref, country } = input
  const skip = input.skip ?? new Set<string>()
  const hospitals = venues.filter(isHospital)
  const mappedAll = hospitals.filter((v) => v.mapped)
  const d = (at: Coordinates) => (ref ? distanceMeters(ref, at) : NaN)

  // Groups with at least one inside map: nearest first, or with no position
  // the most mapped first.
  const inGroup = new Set<string>()
  const homeGroups: HomeGroup[] = []
  for (const g of groups) {
    const rows = groupMembers(g, venueByKey, ref)
    for (const r of rows) {
      inGroup.add(r.key)
      if (r.venue) for (const k of keysOf(r.venue)) inGroup.add(k)
    }
    const mapped = rows.filter((r) => r.venue?.mapped).length
    if (!mapped) continue
    const members = [...rows].sort((a, b) => Number(!!b.venue?.mapped) - Number(!!a.venue?.mapped) || (ref ? a.distanceM - b.distanceM : a.name.localeCompare(b.name)))
    const nearestM = ref ? Math.min(...rows.map((r) => r.distanceM).filter(Number.isFinite)) : NaN
    homeGroups.push({ group: g, members, mapped, nearestM })
  }
  homeGroups.sort((a, b) => (ref ? a.nearestM - b.nearestM : b.mapped - a.mapped || a.group.short.localeCompare(b.group.short)))

  // Single mapped hospitals: the person's country first when it has any,
  // nearest first (or A to Z), the rest of the world after.
  const singles = mappedAll.filter((v) => !keysOf(v).some((k) => inGroup.has(k)))
  const here = singles.filter((v) => !v.country || v.country === country)
  const order = (list: VenueSummary[]) =>
    list
      .map((venue) => ({ venue, distanceM: d(venue.center) }))
      .sort((a, b) => (ref ? a.distanceM - b.distanceM : a.venue.name.localeCompare(b.venue.name)))
  const mapped = here.length ? [...order(here), ...order(singles.filter((v) => !here.includes(v)))] : order(singles)

  // The nearest hospitals with no inside map, for directions there.
  const others = ref
    ? hospitals
        .filter((v) => !v.mapped && !keysOf(v).some((k) => skip.has(k)))
        .map((venue) => ({ venue, distanceM: d(venue.center) }))
        .sort((a, b) => a.distanceM - b.distanceM)
        .slice(0, 8)
    : []

  return { groups: homeGroups, mapped, others, mappedTotal: mappedAll.length }
}
