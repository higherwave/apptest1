import type { TimbrePrototype } from '../../api/client'
import { useTimbreCheckImage, useTimbreCheckState } from '../../api/hooks'
import styles from './Timbre.module.scss'

// A card's thumbnail: the first screen of the page from its newest check, cropped to the top. Decorative (the card's title names it), so it has no alt text.
// Until a check keeps a picture, a quiet panel says so.
// `className` lets a page set a shorter shape (Home's cards are shorter than the gallery's).
export function PrototypeThumb({ p, className }: { p: TimbrePrototype; className?: string }) {
  const image = useTimbreCheckImage(p.id, p.check?.hasImage ? p.check.id : undefined)
  const checking = useTimbreCheckState(p.id)?.running
  return (
    <div className={className ? `${styles.thumb} ${className}` : styles.thumb} data-testid={`gallery-thumb-${p.id}`}>
      {image.data ? <img src={image.data} alt="" className={styles.thumbImage} /> : <span className={styles.thumbEmpty}>{checking ? 'Checking the page…' : p.check?.hasImage ? '' : 'No picture until it is checked'}</span>}
    </div>
  )
}
