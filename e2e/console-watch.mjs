// Prints the browser's own console errors in full. React reports "Maximum update depth exceeded" (and other render errors) with the
// component stack in a console message, not in the page error, so a rare failure shows WHICH component looped.
export function watchConsole(page, label = '') {
  page.on('console', async (msg) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    if (!/Maximum update depth|The above error occurred|Warning:|Uncaught|at \w+ \(/.test(text)) return
    let detail = text
    try { detail = (await Promise.all(msg.args().map((a) => a.jsonValue().catch(() => '')))).join(' ') || text } catch { /* keep the plain text */ }
    console.log(`  [browser console${label ? ' ' + label : ''}] ${detail.slice(0, 2500)}`)
  })
}
