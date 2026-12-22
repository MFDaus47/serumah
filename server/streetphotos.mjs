// Street-level photos around a spot, from Mapillary, so a listing can get pictures of its building from the road.
// The token stays on the server. Nothing is kept here: the app saves a picture it is told to keep, like any photo.

const GRAPH = 'https://graph.mapillary.com'
const FIELDS = 'id,computed_compass_angle,compass_angle,computed_geometry,geometry,captured_at,is_pano' // no picture links: thousands of them are slow to make
const MAX_PICTURE = 6 * 1048576
const IDEAL_M = 25 // far enough back to see a whole front, near enough to read it
const NEAR_M = 50 // half the side of the first box: small enough that Mapillary returns everything in it, even downtown
const REACH_M = 150 // condo pins often sit well inside the compound, away from the road
const R = 6371000, rad = (d) => (d * Math.PI) / 180

const upstream = (status, message) => Object.assign(new Error(message ?? `Mapillary ${status}`), { status })
const auth = (token) => ({ Authorization: `OAuth ${token}` })
const isId = (id) => /^\d{1,20}$/.test(id)
const https = (link) => { try { return new URL(link).protocol === 'https:' } catch { return false } }

function metresBetween(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
const bearing = (a, b) => {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat)), x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180) // the smaller angle between two compass headings

async function images(token, params, ms, fetchImpl) {
  const u = new URL(`${GRAPH}/images`)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  const r = await fetchImpl(u, { headers: auth(token), signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw upstream(r.status)
  let body; try { body = await r.json() } catch { throw upstream(502, 'Mapillary sent something unreadable') }
  if (!Array.isArray(body?.data)) throw upstream(502, 'Mapillary sent no photo list')
  return body.data
}

/** Fills `picked` up to 12 with the best of `data`: those looking at the spot first, then the rest, then 360 ones; nearest to 25 m
 *  first in each. Nothing is thrown out for looking the wrong way: most street photos come from a car looking along the road. */
function pick(data, spot, picked) {
  const found = data.flatMap((x) => {
    const [px, py] = (x.computed_geometry ?? x.geometry)?.coordinates ?? [], heading = Number(x.computed_compass_angle ?? x.compass_angle ?? NaN)
    const cam = { lat: py, lng: px }, id = String(x.id ?? ''), pano = !!x.is_pano
    if (!Number.isFinite(px) || !Number.isFinite(py) || !isId(id)) return []
    const m = metresBetween(cam, spot)
    if (m > REACH_M) return []
    const tier = pano ? 2 : turn(heading, bearing(cam, spot)) <= 50 ? 0 : 1 // no heading compares false: not "looking at it"
    const year = new Date(x.captured_at).getUTCFullYear()
    return [{ id, cam, heading, pano, tier, m: Math.round(m), rank: Math.abs(m - IDEAL_M), year: Number.isFinite(year) ? year : undefined }]
  }).sort((a, b) => a.tier - b.tier || a.rank - b.rank)
  // A drive leaves a frame every few metres: keep one per 10 m looking the same way.
  const sameView = (a, b) => a.pano === b.pano && metresBetween(a.cam, b.cam) < 10 && (Number.isNaN(a.heading) ? Number.isNaN(b.heading) : turn(a.heading, b.heading) < 45)
  for (const c of found) { if (picked.length === 12) break; if (!picked.some((p) => sameView(p, c))) picked.push(c) }
}

/** Up to 12 photos taken near the spot: the close ones first, filled up from as far as 150 m when there are not enough. */
export async function streetPhotos({ token, lat, lng, fetchImpl = fetch }) {
  const spot = { lat, lng }, picked = []
  const look = async (metres, ms) => {
    const dLat = metres / 111320, dLng = dLat / Math.cos(rad(lat))
    pick(await images(token, { bbox: [lng - dLng, lat - dLat, lng + dLng, lat + dLat].join(), limit: 2000, fields: FIELDS }, ms, fetchImpl), spot, picked)
  }
  // The app gives up after 20 s, so the three waits here add up to less.
  await look(NEAR_M, 8000)
  if (picked.length < 12) try { await look(REACH_M, 7000) } catch (e) { if (!picked.length) throw e }
  if (!picked.length) return []
  const links = new Map((await images(token, { image_ids: picked.map((p) => p.id).join(), fields: 'id,thumb_256_url,creator' }, 4000, fetchImpl)).map((x) => [String(x.id), x]))
  return picked.flatMap(({ id, m, year, pano }) => {
    const x = links.get(id)
    if (typeof x?.thumb_256_url !== 'string' || !https(x.thumb_256_url)) return []
    const by = String(x.creator?.username ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 40)
    return [{ id, thumb: x.thumb_256_url, m, by, year, pano: pano || undefined }]
  })
}

/** One photo as bytes, to be saved with a listing: Mapillary names its picture link, then the picture is fetched without the token. */
export async function streetPhotoFile({ token, id, fetchImpl = fetch }) {
  if (!isId(String(id))) throw upstream(400, 'Not a photo id')
  const meta = await fetchImpl(`${GRAPH}/${id}?fields=thumb_1024_url`, { headers: auth(token), signal: AbortSignal.timeout(15000) })
  if (!meta.ok) throw upstream(meta.status)
  let link; try { link = (await meta.json()).thumb_1024_url } catch { throw upstream(502, 'Mapillary sent something unreadable') }
  if (typeof link !== 'string' || !https(link)) throw upstream(502, 'Mapillary gave no picture link')
  const pic = await fetchImpl(link, { signal: AbortSignal.timeout(20000) })
  if (!pic.ok) throw upstream(502, 'The picture could not be fetched')
  const type = String(pic.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!/^image\/(?:jpeg|png|webp)$/.test(type) || Number(pic.headers.get('content-length')) > MAX_PICTURE) throw upstream(502, 'That was not a usable picture')
  const bytes = Buffer.from(await pic.arrayBuffer())
  if (bytes.length > MAX_PICTURE) throw upstream(502, 'That picture is too large')
  return { bytes, type }
}
