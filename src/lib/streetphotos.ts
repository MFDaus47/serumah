/** A street photo found near a listing (Mapillary, through the server). `m` is how far from the spot the camera stood. */
export interface StreetPhoto { id: string; thumb: string; m: number; by: string; year?: number; pano?: boolean }

export const imagePage = (id: string) => `https://www.mapillary.com/app/?pKey=${id}`

/** The credit Mapillary's licence (CC BY-SA 4.0) asks for, kept in the listing's notes next to the saved photo. */
export const creditLine = (by: string, id: string) => `Photo: ${by || 'a contributor'} on Mapillary (CC BY-SA 4.0) ${imagePage(id)}`

/** Adds a credit line to the notes on a new line, unless it is already there. */
export const withCredit = (notes: string, line: string) => (notes.includes(line) ? notes : notes.trimEnd() ? `${notes.trimEnd()}\n${line}` : line)
