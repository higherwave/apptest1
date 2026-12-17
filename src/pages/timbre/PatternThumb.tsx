import { useEffect, useMemo, useRef } from 'react'
import { STARTER_SLOTS, bindPattern, type PagePattern } from '@higherwave/design-rules'
import { PAGE_DATA } from '../../previews/fixtures'
import { SlotFrame } from './SlotFrame'
import styles from './Timbre.module.scss'

// A pattern's card picture: the page itself, drawn at desktop width and scaled to the card, so it follows the design system with no stored image.
// A panel or dialog the sample data opens is closed, so the page behind it shows. Decorative: the card's title names it, and nothing in it can be used.
export function PatternThumb({ pattern, values }: { pattern: PagePattern; values: Record<string, string> }) {
  const box = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const slots = useMemo(() => bindPattern(pattern, PAGE_DATA[pattern.id] ?? {}, STARTER_SLOTS).pattern.slots.map((n) => (typeof n.props?.open === 'boolean' ? { ...n, props: { ...n.props, open: false } } : n)), [pattern])
  useEffect(() => {
    const fit = () => {
      if (box.current && page.current) page.current.style.transform = `scale(${box.current.clientWidth / page.current.offsetWidth})`
    }
    const watch = new ResizeObserver(fit)
    if (box.current) watch.observe(box.current)
    return () => watch.disconnect()
  }, [])
  return (
    <div ref={box} className={`${styles.thumb} ${styles.patternThumb}`} aria-hidden inert data-testid={`pattern-thumb-${pattern.id}`}>
      <div ref={page} className={styles.patternPage}>
        <SlotFrame still system="carbon" slot="page" state="default" props={{}} page={slots} values={values} title={pattern.title} />
      </div>
    </div>
  )
}
