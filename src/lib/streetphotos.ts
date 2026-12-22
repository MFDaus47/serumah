import type { Property } from '../types'

/** A street photo found near a listing (Mapillary, through the server). `m` is how far from the spot the camera stood. */
export interface StreetPhoto { id: string; thumb: string; m: number; by: string; year?: number; pano?: boolean }

/** All photos of a listing: its own first, then the street photo that was picked by itself. */
export const photosOf = (p: { photos: string[]; street?: string }) => (p.street ? [...p.photos, p.street] : p.photos)

/** Should this listing get a street photo by itself? Only without photos of its own, and once per pin (`at`): finding nothing, or removing the photo, sticks. */
export const wantsStreet = (p: Property, at: string) => !p.demo && p.status !== 'Rejected' && p.lat != null && p.streetSig !== at && (!p.photos.length || !!p.street)

export const imagePage = (id: string) => `https://www.mapillary.com/app/?pKey=${id}`

/** The credit Mapillary's licence (CC BY-SA 4.0) asks for, kept in the listing's notes next to the saved photo. */
export const creditLine = (by: string, id: string) => `Photo: ${by || 'a contributor'} on Mapillary (CC BY-SA 4.0) ${imagePage(id)}`

/** The credit of the automatic street photo, for a caption on the picture that links to its page. */
export const creditParts = (line: string) => ({ text: line.replace(/\s*https:\S+$/, '').replace(/^Photo: /, 'Street photo: '), href: line.match(/https:\S+$/)?.[0] ?? '' })

/** Adds a credit line to the notes on a new line, unless it is already there. */
export const withCredit = (notes: string, line: string) => (notes.includes(line) ? notes : notes.trimEnd() ? `${notes.trimEnd()}\n${line}` : line)
