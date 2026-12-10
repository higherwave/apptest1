/** What a token's tier lets a team do, in the panel beside a token. */
export const TIER_POLICY: Record<string, string> = {
  free: 'Teams can set any value. The change applies everywhere this token is read, once a version is approved.',
  bounded: 'Teams can change it inside the allowed range; a value outside it is refused. The change applies once a version is approved.',
  locked: 'Controlled by Harmonic. It is the same for every team.',
}
