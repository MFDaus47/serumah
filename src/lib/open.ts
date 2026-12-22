import { createContext, useContext } from 'react'
import type { Property } from '../types'

/** Opening the listing form or a place on the map, from any page (src/Adder.tsx). */
export interface Opener { add: () => void; edit: (p: Property) => void; show: (id: string) => void }
export const OpenCtx = createContext<Opener>({ add: () => {}, edit: () => {}, show: () => {} })
export const useOpen = () => useContext(OpenCtx)

/** "#Map/<id>": the Map page with one listing opened. */
export const mapLink = (id: string) => `#Map/${encodeURIComponent(id)}`
export const pageOf = (hash: string) => decodeURIComponent(hash.slice(1).split('/')[0])
export const mapTarget = (hash: string) => (/^#Map\/./.test(hash) ? decodeURIComponent(hash.slice(5)) : '')
