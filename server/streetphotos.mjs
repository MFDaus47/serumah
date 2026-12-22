// Street-level photos around a spot, from Mapillary, so a listing can get pictures of its building from the road.
// The token stays on the server. Nothing is kept here: the app saves a picture it is told to keep, like any photo.

const GRAPH = 'https://graph.mapillary.com'
const FIELDS = 'id,thumb_256_url,computed_compass_angle,compass_angle,computed_geometry,geometry,captured_at,is_pano,creator'
const MAX_PICTURE = 6 * 1048576
const IDEAL_M = 25 // far enough back to see a whole front, near enough to read it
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

/** Up to 12 photos taken 6 to 50 m from the spot, looking towards it, nearest to 25 m first. Panoramas are left out: flattened, they hide the front. */
export async function streetPhotos({ token, lat, lng, fetchImpl = fetch }) {
  const u = new URL(`${GRAPH}/images`)
  for (const [k, v] of Object.entries({ lat, lng, radius: 50, limit: 50, fields: FIELDS })) u.searchParams.set(k, v)
  const r = await fetchImpl(u, { headers: auth(token), signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw upstream(r.status)
  let body; try { body = await r.json() } catch { throw upstream(502, 'Mapillary sent something unreadable') }
  const spot = { lat, lng }
  return (Array.isArray(body?.data) ? body.data : []).flatMap((x) => {
    const [px, py] = (x.computed_geometry ?? x.geometry)?.coordinates ?? [], heading = Number(x.computed_compass_angle ?? x.compass_angle ?? NaN)
    const cam = { lat: py, lng: px }, id = String(x.id ?? '')
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(heading) || x.is_pano || !isId(id) || typeof x.thumb_256_url !== 'string' || !https(x.thumb_256_url)) return []
    const m = metresBetween(cam, spot)
    if (m < 6 || m > 50 || turn(heading, bearing(cam, spot)) > 50) return []
    const by = String(x.creator?.username ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 40)
    const year = new Date(x.captured_at).getUTCFullYear()
    return [{ rank: Math.abs(m - IDEAL_M), photo: { id, thumb: x.thumb_256_url, m: Math.round(m), by, year: Number.isFinite(year) ? year : undefined } }]
  }).sort((a, b) => a.rank - b.rank).slice(0, 12).map((x) => x.photo)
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
