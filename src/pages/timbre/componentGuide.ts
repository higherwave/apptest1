// How each core component is meant to be used, and how it meets WCAG 2.2 AA: the "How it's used" panel beside a component (from the Harmonic components design, 2026-12-08).
// Static and the same for every workspace, like the core catalog itself; the contrast pair is worked out from the draft's own colors when the panel is drawn.

export type ComponentGuide = {
  use: string
  avoid: string
  /** WCAG success criteria the component is built to meet: number, name, how. */
  a11y: [string, string, string][]
  /** Keys and what they do. */
  keys: [string, string][]
  /** The text and background tokens its main text sits on, for the contrast line. */
  contrast: [string, string]
}

export const COMPONENT_GUIDE: Record<string, ComponentGuide> = {
  table: {
    use: 'Comparing records across the same fields, such as accounts, invoices or orders.',
    avoid: 'Fewer than three columns, or the details of a single record. Use a Card.',
    a11y: [
      ['1.3.1', 'Info and relationships', 'Renders a native table with th scope on every header and a caption tied to the title.'],
      ['4.1.2', 'Name, role, value', 'Sortable headers are buttons with aria-sort, so the current order is announced.'],
      ['4.1.3', 'Status messages', 'Loading and empty states are announced through a polite live region.'],
    ],
    keys: [['Tab', 'Moves between sortable headers and row actions'], ['Enter', 'Sorts a column or opens the selected row'], ['Space', 'Toggles a row checkbox or expands a row']],
    contrast: ['foreground', 'background'],
  },
  'title-region': {
    use: 'The top of every page and full-screen dialog.',
    avoid: 'Headings inside a page section. Use a plain heading.',
    a11y: [
      ['1.3.1', 'Info and relationships', 'The title is always the page’s only h1. Supporting text is a paragraph, not a heading.'],
      ['2.4.2', 'Page titled', 'The h1 text is copied into the document title on load.'],
      ['2.4.6', 'Headings and labels', 'Action buttons carry their full label, never an icon alone.'],
    ],
    keys: [['Tab', 'Moves through actions in reading order'], ['← →', 'Moves between the region’s tabs']],
    contrast: ['primary-foreground', 'primary'],
  },
  card: {
    use: 'Summaries of one record that link to its detail page.',
    avoid: 'Wrapping a whole page section. Use spacing instead.',
    a11y: [
      ['1.3.1', 'Info and relationships', 'Every card starts with a heading, so screen reader users can jump between cards.'],
      ['2.5.3', 'Label in name', 'An interactive card uses its heading as the link name, with the whole surface clickable.'],
      ['2.4.7', 'Focus visible', 'The focus ring wraps the full card, not just the heading text.'],
    ],
    keys: [['Tab', 'Focuses the card link'], ['Enter', 'Opens the record']],
    contrast: ['foreground', 'background'],
  },
  banner: {
    use: 'Page-level status that stays until it is resolved.',
    avoid: 'Confirming an action finished. Use a Toast.',
    a11y: [
      ['1.4.1', 'Use of color', 'Each variant has its own words and title, so meaning never relies on color.'],
      ['4.1.3', 'Status messages', 'Information uses role="status". A problem uses role="alert" and is announced at once.'],
      ['2.2.1', 'Timing adjustable', 'Banners never dismiss themselves.'],
    ],
    keys: [['Tab', 'Reaches the banner’s action or dismiss button']],
    contrast: ['destructive-foreground', 'destructive'],
  },
  'highlight-panel': {
    use: 'One headline metric or callout on a dashboard.',
    avoid: 'Several panels side by side. Use Cards.',
    a11y: [
      ['1.4.3', 'Contrast (minimum)', 'Accent foreground on accent is checked against 4.5 to 1 before a release.'],
      ['1.3.1', 'Info and relationships', 'The label and figure are read together as one sentence.'],
    ],
    keys: [['Tab', 'Reaches the next-step action, when there is one']],
    contrast: ['accent-foreground', 'accent'],
  },
  button: {
    use: 'Actions that change data or open a flow.',
    avoid: 'Moving to another page. Use a link.',
    a11y: [
      ['2.5.8', 'Target size (minimum)', 'The hit area is at least 24 by 24px at every density, padding out compact buttons invisibly.'],
      ['2.4.7', 'Focus visible', 'A 2px outline in the focus ring color, 2px away, appears on keyboard focus.'],
      ['4.1.2', 'Name, role, value', 'Disabled buttons use aria-disabled and stay focusable, so their label is still read.'],
    ],
    keys: [['Enter', 'Activates the button'], ['Space', 'Activates the button']],
    contrast: ['primary-foreground', 'primary'],
  },
  input: {
    use: 'Short free-text answers such as names and emails.',
    avoid: 'Choosing from a fixed list. Use Select or Radio group.',
    a11y: [
      ['1.3.1', 'Info and relationships', 'The label is a real label element tied to the field by id.'],
      ['3.3.1', 'Error identification', 'Errors are text below the field, linked with aria-describedby and aria-invalid.'],
      ['1.3.5', 'Identify input purpose', 'Email, name and phone fields set the right autocomplete value.'],
    ],
    keys: [['Tab', 'Moves into and out of the field']],
    contrast: ['foreground', 'background'],
  },
  select: {
    use: 'Five or more options.',
    avoid: 'Two to four options. Use Radio group.',
    a11y: [
      ['4.1.2', 'Name, role, value', 'Uses the combobox pattern with aria-expanded and aria-activedescendant.'],
      ['2.1.1', 'Keyboard', 'Every option is reachable without a pointer, including type-ahead.'],
    ],
    keys: [['Space', 'Opens the list'], ['↑ ↓', 'Moves between options'], ['Esc', 'Closes without changing']],
    contrast: ['accent-foreground', 'accent'],
  },
  checkbox: {
    use: 'Picking any number of options in a form.',
    avoid: 'Settings that apply immediately. Use Switch.',
    a11y: [
      ['1.3.1', 'Info and relationships', 'Groups are a fieldset with a legend. Each box is a native checkbox.'],
      ['2.5.8', 'Target size (minimum)', 'The label is part of the hit area, so the target is the full row.'],
    ],
    keys: [['Tab', 'Moves between checkboxes'], ['Space', 'Toggles the focused box']],
    contrast: ['foreground', 'background'],
  },
  radio: {
    use: 'Two to four mutually exclusive options.',
    avoid: 'Long lists. Use Select.',
    a11y: [
      ['1.3.1', 'Info and relationships', 'Wrapped in a fieldset with a legend that names the choice.'],
      ['2.1.1', 'Keyboard', 'The group is one tab stop. Arrow keys move and select.'],
    ],
    keys: [['Tab', 'Enters the group at the selected option'], ['↑ ↓', 'Moves and selects']],
    contrast: ['foreground', 'background'],
  },
  switch: {
    use: 'Settings that take effect without a save button.',
    avoid: 'Options in a form that is submitted. Use Checkbox.',
    a11y: [
      ['4.1.2', 'Name, role, value', 'Uses role="switch" with aria-checked, read as on or off.'],
      ['1.4.11', 'Non-text contrast', 'The off track meets 3 to 1 against the background.'],
    ],
    keys: [['Tab', 'Focuses the switch'], ['Space', 'Turns it on or off']],
    contrast: ['primary-foreground', 'primary'],
  },
  dialog: {
    use: 'Short tasks and confirmations that need an answer before continuing.',
    avoid: 'Long forms. Use a page.',
    a11y: [
      ['2.4.3', 'Focus order', 'Focus moves to the first field on open and back to the trigger on close.'],
      ['2.1.2', 'No keyboard trap', 'Focus is held inside while open, and Escape always closes it.'],
      ['4.1.2', 'Name, role, value', 'Uses role="dialog" with aria-modal, labelled by its title.'],
    ],
    keys: [['Tab', 'Cycles through controls inside'], ['Esc', 'Closes and returns focus']],
    contrast: ['foreground', 'background'],
  },
  tabs: {
    use: 'Two to six peer views of one object.',
    avoid: 'Steps in a sequence. Use separate pages.',
    a11y: [
      ['4.1.2', 'Name, role, value', 'Uses tablist, tab and tabpanel roles with aria-selected.'],
      ['1.4.1', 'Use of color', 'The selected tab has an underline and heavier weight, not just a color change.'],
    ],
    keys: [['← →', 'Moves between tabs'], ['Tab', 'Moves into the panel']],
    contrast: ['muted-foreground', 'background'],
  },
  toast: {
    use: 'Feedback after save, send or delete.',
    avoid: 'Errors the user has to fix. Use a Banner.',
    a11y: [
      ['4.1.3', 'Status messages', 'Neutral toasts use a polite live region. Failures use an assertive one.'],
      ['2.2.1', 'Timing adjustable', 'Stays at least five seconds and pauses while hovered or focused.'],
    ],
    keys: [['F6', 'Jumps to the toast region'], ['Esc', 'Dismisses the toast']],
    contrast: ['background', 'foreground'],
  },
  tooltip: {
    use: 'Naming icon-only buttons.',
    avoid: 'Information the user needs to finish a task. Put it on the page.',
    a11y: [
      ['1.4.13', 'Content on hover or focus', 'Stays while hovered, can be dismissed with Escape, and never hides the trigger.'],
      ['4.1.2', 'Name, role, value', 'The tooltip text is the trigger’s accessible name via aria-describedby.'],
    ],
    keys: [['Tab', 'Focusing the trigger shows the tooltip'], ['Esc', 'Hides it']],
    contrast: ['background', 'foreground'],
  },
}

/** What a token's tier lets a team do, in the panel beside a token. */
export const TIER_POLICY: Record<string, string> = {
  free: 'Teams can set any value. The change applies everywhere this token is read, once a version is approved.',
  bounded: 'Teams can change it inside the allowed range; a value outside it is refused. The change applies once a version is approved.',
  locked: 'Controlled by Harmonic. It is the same for every team.',
}

const channel = (x: number) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string): number | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(h.slice(i, i + 2), 16) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** The contrast ratio of two hex colors, or null when either is not one. */
export function contrastRatio(a: string | undefined, b: string | undefined): number | null {
  const x = a ? luminance(a) : null
  const y = b ? luminance(b) : null
  if (x === null || y === null) return null
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
