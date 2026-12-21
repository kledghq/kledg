/**
 * The gérants of a SARL among its holders, for the status of CSS art.
 * L311-3, 11° (lib/remuneration/load-remuneration.service.ts). Pure.
 */

/** A name as a set of lowercase words without accents, so 'Jean-Marie DUPONT' and 'Dupont Jean Marie' match. */
function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[\s\-']+/)
    .filter(Boolean)
    .sort()
    .join(' ')
}

/**
 * The gérants among the holders and their parts together (CSS art. L311-3, 11°: the parts of all the gérants count,
 * with those of their spouse or PACS partner and minor children). Kledg knows the gérants by the officers named on an
 * approval of the accounts whose title says gérant, matched by name with the natural-person holders; it holds no
 * family links, so the parts of spouses, partners and children are not counted here (the simulator's
 * `familyShareBp` adds them for the director). Without a gérant named, the director is taken to be the largest
 * natural-person holder, as before.
 */
export function managersShareOf(
  holders: ReadonlyArray<{ id: string; names: readonly string[]; shareBp: number; natural: boolean }>,
  officers: ReadonlyArray<{ name: string | null; title: string | null }>,
): { managerIds: string[]; managersBp: number; directorId: string | null; directorBp: number | null; named: boolean } {
  const gerants = new Set(officers.flatMap((o) => (o.name && o.name.trim() !== '' && /g[eé]rante?s?\b/i.test(o.title ?? '') ? [nameKey(o.name)] : [])))
  const managers = holders.filter((h) => h.natural && h.names.some((n) => gerants.has(nameKey(n))))
  if (managers.length === 0) {
    const director = holders.find((h) => h.natural) ?? null
    return { managerIds: director ? [director.id] : [], managersBp: director?.shareBp ?? 10_000, directorId: director?.id ?? null, directorBp: director?.shareBp ?? null, named: false }
  }
  const director = managers.reduce((a, b) => (b.shareBp > a.shareBp ? b : a))
  const managersBp = Math.min(managers.reduce((sum, h) => sum + h.shareBp, 0), 10_000)
  return { managerIds: managers.map((h) => h.id), managersBp, directorId: director.id, directorBp: director.shareBp, named: true }
}
