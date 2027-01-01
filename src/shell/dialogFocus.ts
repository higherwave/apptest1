// Gives focus back to what opened a dialog once the last one closes, for every Carbon Modal (dialogs and side panels) in one place: Carbon only does
// this when each Modal is handed a ref to its opener. If the opener is gone (the row it was on was deleted), or something else has taken focus
// since, nothing is moved.
const DIALOG = '.cds--modal'
const OPEN = '.cds--modal.is-visible'
const CONTROL = 'button, a[href], input, select, textarea, [tabindex]'

export function installDialogFocusReturn(doc: Document = document): () => void {
  let opener: HTMLElement | null = null
  let open = false

  const remember = (target: EventTarget | null) => {
    const el = target instanceof Element ? target.closest<HTMLElement>(CONTROL) : null
    if (el && !el.closest(DIALOG) && !doc.querySelector(OPEN)) opener = el
  }
  // Both: Safari and Firefox on a Mac do not focus a button that is clicked.
  const onClick = (e: Event) => remember(e.target)
  const onFocus = (e: Event) => remember(e.target)
  doc.addEventListener('click', onClick, true)
  doc.addEventListener('focusin', onFocus, true)

  const watcher = new MutationObserver(() => {
    const now = !!doc.querySelector(OPEN)
    const closed = open && !now
    open = now
    if (!closed) return
    // After the closing render, so a dialog that opens in place of this one, or a page that moves focus itself, is seen.
    setTimeout(() => {
      const at = doc.activeElement
      if (doc.querySelector(OPEN) || !opener?.isConnected) return
      if (!at || at === doc.body || at.closest(DIALOG)) opener.focus()
    }, 0)
  })
  watcher.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })

  return () => {
    watcher.disconnect()
    doc.removeEventListener('click', onClick, true)
    doc.removeEventListener('focusin', onFocus, true)
  }
}
