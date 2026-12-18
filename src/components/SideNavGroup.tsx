import { SideNav, SideNavItems, SideNavLink } from '@carbon/react'
import styles from './SideNavGroup.module.scss'

// One labelled group of side navigation links. Carbon's SideNav has neither a group heading nor a count, so the label is a heading-like line above the
// group (the group is named for assistive technology by the same words) and a count sits at the end of its link, read after the link's name.
export type NavItem = { id: string; label: string; href: string; current?: boolean; count?: number }

export function SideNavGroup({ label, items, onNavigate }: { label: string; items: NavItem[]; onNavigate?: (item: NavItem) => void }) {
  return (
    <div className={styles.group}>
      <p className={styles.label}>{label}</p>
      <SideNav aria-label={label} expanded isFixedNav isChildOfHeader={false}>
        <SideNavItems>
          {items.map((i) => (
            <SideNavLink key={i.id} href={i.href} isActive={i.current} onClick={onNavigate ? (e: { preventDefault: () => void }) => { e.preventDefault(); onNavigate(i) } : undefined}>
              {i.label}
              {i.count != null && <span className={styles.count}><span className={styles.pause}>, </span>{i.count}</span>}
            </SideNavLink>
          ))}
        </SideNavItems>
      </SideNav>
    </div>
  )
}
