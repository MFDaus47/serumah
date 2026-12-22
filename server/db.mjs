// The "database": plain files in DATA_DIR. Lists are CSV (open them in Excel); everything else is meta.json.
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fromCsv, toCsv } from './csv.mjs'

export const TABLES = {
  tenants: [['id', 's'], ['name', 's'], ['status', 's'], ['workplaceId', 's'], ['notes', 's'], ['way', 'o'], ['maxMin', 'N'], ['maxKm', 'N']],
  workplaces: [['id', 's'], ['name', 's'], ['company', 's'], ['address', 's'], ['lat', 'N'], ['lng', 'N'], ['geo', 'o'], ['description', 's'], ['hours', 's'], ['active', 'b'], ['color', 's'], ['arrive', 'o'], ['leave', 'o']],
  properties: [
    ['id', 's'], ['name', 's'], ['address', 's'], ['area', 's'], ['areaAuto', 'b'], ['areaSig', 'o'], ['lat', 'N'], ['lng', 'N'], ['geo', 'o'],
    ['url', 's'], ['platform', 's'], ['rent', 'n'], ['type', 's'], ['arrangement', 's'], ['bedrooms', 'n'], ['bathrooms', 'n'], ['furnishing', 's'], ['facilities', 'j'],
    ['utilitiesIncluded', 'b'], ['internetIncluded', 'b'], ['utilities', 'N'], ['internet', 'N'],
    ['depositSecurity', 'n'], ['depositAdvance', 'n'], ['depositUtility', 'n'], ['otherCharges', 'n'], ['minTenancy', 'n'], ['available', 's'],
    ['photos', 'j'], ['notes', 's'], ['status', 's'], ['favourite', 'b'], ['contacted', 'b'], ['viewed', 'b'], ['demo', 'b'], ['updatedAt', 's'],
    ['links', 'j'], ['depositsExact', 'b'], ['street', 'o'], ['streetCredit', 'o'], ['streetSig', 'o'],
  ],
}
const META_KEYS = ['settings', 'scenarios', 'commutes', 'walk']
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o }

export function readDb(dir) {
  const metaFile = join(dir, 'meta.json')
  if (!existsSync(metaFile)) return null
  const meta = JSON.parse(readFileSync(metaFile, 'utf8'))
  const state = { ...Object.fromEntries(META_KEYS.map((k) => [k, meta[k]])) }
  for (const [t, cols] of Object.entries(TABLES)) {
    const f = join(dir, t + '.csv')
    state[t] = existsSync(f) ? fromCsv(cols, readFileSync(f, 'utf8')).map(clean) : []
  }
  return { rev: meta.rev ?? 0, state }
}

/** Just the revision number, from the small meta.json, without loading every CSV (and its photos). */
export function readRev(dir) {
  const metaFile = join(dir, 'meta.json')
  return existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')).rev ?? 0 : 0
}

const atomic = (file, text) => { const tmp = file + '.tmp'; writeFileSync(tmp, text); renameSync(tmp, file) }

export function writeDb(dir, rev, state) {
  mkdirSync(dir, { recursive: true })
  for (const [t, cols] of Object.entries(TABLES)) atomic(join(dir, t + '.csv'), toCsv(cols, state[t] ?? []))
  // meta.json goes last: it carries the revision, so a crash mid-write leaves the old revision in place.
  atomic(join(dir, 'meta.json'), JSON.stringify({ rev, savedAt: new Date().toISOString(), ...Object.fromEntries(META_KEYS.map((k) => [k, state[k]])) }))
}

export const csvOf = (dir, table) => {
  const f = join(dir, table + '.csv')
  return existsSync(f) ? readFileSync(f, 'utf8') : toCsv(TABLES[table], [])
}
