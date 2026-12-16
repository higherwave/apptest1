// Harmonic Current work, slice 4: every upload's text files are scanned for obvious personal data and secrets (the plan's "warn, never block").
// What kind and in which file is kept and shown; the matched text never is. It is a light net for mistakes, not a guarantee.
export type DataFlagKind = 'email' | 'phone' | 'card-number' | 'secret'
export type DataFlag = { kind: DataFlagKind; path: string; count: number }

// Addresses that are sample data by definition (RFC 2606 and the like), and a well-known fictional phone exchange.
const SAMPLE_EMAIL = /@([a-z0-9-]+\.)*(example\.(com|org|net)|example|test|invalid|localhost)$/i
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}\b/g
const PHONE = /(?<![\w.])(?:\+\d{1,3}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\w.])/g
const LONG_DIGITS = /(?<![\w.])\d{13,19}(?![\w.])/g
const SECRETS = [
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/g, // OpenAI / Anthropic style
  /\b[sr]k_live_[A-Za-z0-9]{16,}/g, // Stripe
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g, // GitHub
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google API key
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
  /\b(?:hrm|hcw)_[A-Za-z0-9_-]{30,}/g, // Harmonic's own tokens
]
const TEXT = /^(text\/|application\/(json|javascript|xml)|image\/svg\+xml)/

const luhn = (digits: string) => {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}
const count = (text: string, re: RegExp, keep: (m: string) => boolean = () => true) => [...text.matchAll(re)].filter((m) => keep(m[0])).length

/** What the scan finds in one upload, by kind and file. Counts only: the matched text is never returned or kept. */
export function scanForData(files: { path: string; body: Uint8Array; type: string }[]): DataFlag[] {
  const flags: DataFlag[] = []
  const decoder = new TextDecoder('utf-8', { fatal: false })
  for (const f of files) {
    if (!TEXT.test(f.type)) continue
    const text = decoder.decode(f.body)
    const found: [DataFlagKind, number][] = [
      ['email', count(text, EMAIL, (m) => !SAMPLE_EMAIL.test(m))],
      // Numbers on the 555 exchange are the usual fictional ones; anything else that looks like a phone number is flagged.
      ['phone', count(text, PHONE, (m) => m.replace(/\D/g, '').slice(-7, -4) !== '555')],
      // A long run of digits that passes the card-number checksum; 2^53 - 1 is everywhere in JavaScript bundles.
      ['card-number', count(text, LONG_DIGITS, (m) => m !== '9007199254740991' && luhn(m))],
      ['secret', SECRETS.reduce((n, re) => n + count(text, re), 0)],
    ]
    for (const [kind, n] of found) if (n > 0) flags.push({ kind, path: f.path, count: n })
  }
  return flags
}

