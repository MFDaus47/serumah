import { useRef } from 'react'
import { useApp } from './store'
import { inviteLink } from './lib/api'

/** Backup, restore, spreadsheets and reset. Shared by the header menu (tablet, desktop) and the Costs page (phones), so a phone's
 *  top bar does not need them. Plain buttons: the parent decides how they look (a menu, or a list). */
export function DataTools({ withInvite = true }: { withInvite?: boolean }) {
  const { exportJson, importJson, downloadCsv, reset, toast, sync } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const save = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' }))
    a.download = `serumah-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const csv = (t: string) => { downloadCsv(t).catch(() => toast('Could not download that file.', { tone: 'warn' })) }
  return (
    <>
      <button onClick={save}>Download backup (JSON)</button>
      <button onClick={() => file.current?.click()}>Restore from backup…</button>
      {withInvite && sync !== 'local' && inviteLink() && <InviteButton />}
      {sync !== 'local' && <><hr /><button onClick={() => csv('properties')}>Listings as spreadsheet (CSV)</button><button onClick={() => csv('tenants')}>Housemates (CSV)</button><button onClick={() => csv('workplaces')}>Workplaces (CSV)</button></>}
      <hr />
      <button className="text-red-600" onClick={() => { if (confirm(`Replace ALL data with the sample setup?${sync === 'local' ? '' : ' This changes it for everyone in the group.'}`)) { reset(); toast('Back to the sample setup') } }}>Reset to sample data…</button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''
        if (!f) return
        const m = importJson(await f.text()); toast(m || 'Backup restored', { undo: !m, tone: m ? 'warn' : 'ok' })
      }} />
    </>
  )
}

export function InviteButton({ children = 'Copy invite link' }: { children?: string }) {
  const { toast } = useApp()
  return <button onClick={() => { navigator.clipboard.writeText(inviteLink()).then(() => toast('Invite link copied. Anyone with it can open Serumah, so share it only with your group.'), () => window.prompt('Copy this invite link (Ctrl+C), then send it to your group:', inviteLink())) }}>{children}</button>
}
