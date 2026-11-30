// Reads the facts a rendered check needs off a live page (see Snapshot in timbre-rules.ts). The function runs INSIDE the page, so it is kept as plain text: a build tool that adds helpers
// to a function (the usual cause of "__name is not defined" in a browser) cannot touch it. It reads colors, sizes, roles and names; it never returns the words on the page.
import type { Page } from 'puppeteer-core'
import type { Snapshot } from './timbre-rules.js'

export const COLLECT_SOURCE = String.raw`(() => {
  const LIMIT = 3000
  let truncated = false
  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
  const parse = (c) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c || '')
    if (!m) return null
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat)
    if (p.length < 3 || p.some((x) => Number.isNaN(x))) return null
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
  }
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 })
  const toHex = (c) => '#' + hex2(c.r) + hex2(c.g) + hex2(c.b)
  const sel = (el) => {
    let s = el.tagName.toLowerCase()
    if (el.id) s += '#' + el.id
    else if (typeof el.className === 'string' && el.className.trim()) s += '.' + el.className.trim().split(/\s+/)[0]
    return s.slice(0, 60)
  }
  // The color behind an element: the nearest opaque background, with translucent layers blended over what is under them. A picture or gradient behind it means "unknown".
  const bgOf = (el) => {
    const layers = []
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n)
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null
      const c = parse(cs.backgroundColor)
      if (c && c.a > 0) {
        layers.push(c)
        if (c.a === 1) break
      }
    }
    let under = { r: 255, g: 255, b: 255, a: 1 }
    for (let i = layers.length - 1; i >= 0; i--) under = layers[i].a === 1 ? layers[i] : over(layers[i], under)
    return toHex(under)
  }
  const visible = (el, cs) => {
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const nameOf = (el) => {
    const t = (s) => (s || '').replace(/\s+/g, ' ').trim()
    if (t(el.getAttribute('aria-label'))) return true
    const by = el.getAttribute('aria-labelledby')
    if (by && by.split(/\s+/).some((id) => { const n = document.getElementById(id); return n && t(n.textContent) })) return true
    if (el.labels && [...el.labels].some((l) => t(l.textContent))) return true
    if (t(el.getAttribute('title'))) return true
    const type = (el.getAttribute('type') || '').toLowerCase()
    if (el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(type)) return !!t(el.getAttribute('value'))
    if (el.tagName === 'INPUT' && type === 'image') return !!t(el.getAttribute('alt'))
    if (t(el.textContent)) return true
    return [...el.querySelectorAll('img[alt], svg[aria-label], [aria-label]')].some((n) => t(n.getAttribute('alt') || n.getAttribute('aria-label')))
  }
  const NATIVE = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY', 'LABEL', 'OPTION'])
  const texts = []
  const colors = new Map()
  const fonts = new Map()
  const images = { total: 0, missingAlt: [] }
  const controls = []
  const headings = []
  const fakeControls = []
  let inlineStyles = 0
  const addColor = (c) => { if (c && c.a > 0) { const h = toHex(c); colors.set(h, (colors.get(h) || 0) + 1) } }
  const all = [...document.querySelectorAll('body, body *')]
  if (all.length > LIMIT) truncated = true
  for (const el of all.slice(0, LIMIT)) {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) continue
    const cs = getComputedStyle(el)
    if (!visible(el, cs)) continue
    if ((el.getAttribute('style') || '').trim()) inlineStyles++
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (ownText) {
      const fg = parse(cs.color)
      const bg = bgOf(el)
      if (fg) {
        const under = bg ? parse('rgb(' + [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)).join(',') + ')') : null
        const solid = fg.a < 1 && under ? over(fg, under) : fg
        texts.push({ sel: sel(el), fg: toHex(solid), bg, size: parseFloat(cs.fontSize), bold: parseInt(cs.fontWeight, 10) >= 700, family: cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase() })
        addColor(solid)
        const f = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase()
        fonts.set(f, (fonts.get(f) || 0) + 1)
      }
    }
    const bgc = parse(cs.backgroundColor)
    if (bgc && bgc.a > 0) addColor(bgc.a < 1 ? over(bgc, parse('rgb(255,255,255)')) : bgc)
    if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') addColor(parse(cs.borderTopColor))
    const tag = el.tagName
    if (tag === 'IMG') {
      images.total++
      if (!el.hasAttribute('alt') && el.getAttribute('role') !== 'presentation' && el.getAttribute('role') !== 'none') images.missingAlt.push(sel(el))
    }
    if (/^H[1-6]$/.test(tag)) headings.push(Number(tag[1]))
    else if (el.getAttribute('role') === 'heading') headings.push(Number(el.getAttribute('aria-level')) || 2)
    const role = el.getAttribute('role')
    const isField = (tag === 'INPUT' && !['hidden', 'button', 'submit', 'reset', 'image'].includes((el.getAttribute('type') || '').toLowerCase())) || tag === 'SELECT' || tag === 'TEXTAREA'
    const isButton = tag === 'BUTTON' || (tag === 'INPUT' && ['button', 'submit', 'reset', 'image'].includes((el.getAttribute('type') || '').toLowerCase())) || role === 'button'
    const isLink = (tag === 'A' && el.hasAttribute('href')) || role === 'link'
    if (isField || isButton || isLink) {
      const r = el.getBoundingClientRect()
      controls.push({ sel: sel(el), tag: tag.toLowerCase(), kind: isField ? 'field' : isButton ? 'button' : 'link', named: nameOf(el), w: r.width, h: r.height, inline: tag === 'A' && cs.display === 'inline' })
    }
    if (!NATIVE.has(tag) && (role === 'button' || role === 'link' || el.hasAttribute('onclick'))) fakeControls.push(sel(el))
  }
  const root = document.documentElement
  return {
    page: { lang: !!(root.getAttribute('lang') || '').trim(), title: !!(document.title || '').trim(), main: !!document.querySelector('main, [role="main"]'), h1: document.querySelectorAll('h1').length },
    texts: texts.slice(0, 800),
    colors: [...colors].map(([value, uses]) => ({ value, uses })),
    fonts: [...fonts].map(([family, uses]) => ({ family, uses })),
    inlineStyles,
    images,
    controls: controls.slice(0, 800),
    headings: headings.slice(0, 400),
    fakeControls: [...new Set(fakeControls)].slice(0, 200),
    truncated: truncated || texts.length > 800 || controls.length > 800,
  }
})()`

/** Reads the snapshot off an open page. */
export async function collect(page: Page): Promise<Snapshot> {
  return (await page.evaluate(COLLECT_SOURCE)) as Snapshot
}
