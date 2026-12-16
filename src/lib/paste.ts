/**
 * The pictures on the clipboard after Ctrl+V, in order (right-click "Copy image" on a listing site puts one there; copying
 * several files puts several). Text wins when it is ambiguous: into a typing field, a paste that carries text is left to the
 * field, so pasting words never turns into a photo.
 */
export function pastedImages(data: Pick<DataTransfer, 'files' | 'types'> | null, intoField: boolean): File[] {
  if (!data || (intoField && [...data.types].includes('text/plain'))) return []
  return [...data.files].filter((f) => f.type.startsWith('image/'))
}
