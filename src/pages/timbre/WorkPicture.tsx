import { useWorkPicture } from '../../api/hooks'
import styles from './Timbre.module.scss'

// A version's picture, taken by its check: a card's thumbnail, or large on the design's page. It runs none of the design's code. Decorative
// where the name beside it says what it is; `alt` names it where the picture is the content.
export function WorkPicture({ versionId, has, checkedAt, className, alt = '' }: { versionId: string | null | undefined; has: boolean; checkedAt?: string; className?: string; alt?: string }) {
  const image = useWorkPicture(versionId ?? undefined, has, checkedAt)
  return (
    <div className={className ?? styles.thumb}>
      {image.data ? <img src={image.data} alt={alt} className={styles.thumbImage} /> : <span className={styles.thumbEmpty}>{has ? '' : 'No picture until this version is checked'}</span>}
    </div>
  )
}
