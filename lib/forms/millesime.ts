/**
 * The millésime of a DGFiP form Kledg fills, when @kledg/law does not hold
 * the one of the year. The forms of a millésime are published during its
 * year (the 2067-SD 2027 serves the exercices closed from 31 December 2026
 * and comes out in the spring of 2027), so a return being prepared often
 * asks for a millésime the law does not hold yet. Rather than hide the form,
 * Kledg fills the nearest millésime the law holds and says so on every
 * surface (page, PDF or CSV export, MCP output): the boxes rarely move from
 * one year to the next, and the user checks them against the form of the
 * year once it is out.
 *
 * @kledg/law exports no list of the millésimes it holds: each form function
 * answers `{ available: false }` for one it does not hold, so the search asks
 * the requested millésime, then the one before, the one after, two before...
 * The earlier one wins a tie: the usual gap is a form not published yet.
 *
 * Pure and client-safe (no imports): the pages use the same wording.
 */

/** How far from the requested millésime the search goes, each way. */
const SEARCH_YEARS = 10

/** The millésime asked for and the one used, the nearest @kledg/law holds. */
export interface MillesimeChoice {
  millesime: number
  requestedMillesime: number
}

/** The requested millésime, then the nearest ones: `wanted`, `wanted - 1`, `wanted + 1`, `wanted - 2`... */
function candidates(wanted: number): number[] {
  const list = [wanted]
  for (let gap = 1; gap <= SEARCH_YEARS; gap++) list.push(wanted - gap, wanted + gap)
  return list
}

/** The nearest millésime `held` accepts, `wanted` first; null when none within ten years is. */
export function nearestHeldMillesime(wanted: number, held: (millesime: number) => boolean): MillesimeChoice | null {
  const millesime = candidates(wanted).find(held)
  return millesime === undefined ? null : { millesime, requestedMillesime: wanted }
}

/**
 * The answer of a form function of @kledg/law (`ForMillesime`) for `wanted`,
 * else for the nearest millésime it holds, with the millésime asked for in
 * `requestedMillesime`; null when it holds none.
 */
export function readNearestMillesime<T extends { available: boolean; millesime: number }>(
  wanted: number,
  read: (millesime: number) => T,
): (Extract<T, { available: true }> & { requestedMillesime: number }) | null {
  for (const millesime of candidates(wanted)) {
    const result = read(millesime)
    if (result.available) return { ...(result as Extract<T, { available: true }>), requestedMillesime: wanted }
  }
  return null
}

/** Whether the form used is not the one of the year. */
export function isOtherMillesime(choice: MillesimeChoice): boolean {
  return choice.millesime !== choice.requestedMillesime
}

/**
 * Why the millésime used is not the one asked for: the form of the year is
 * not published yet (the usual case), or it predates the first one Kledg
 * holds.
 */
function whyOther(choice: MillesimeChoice): string {
  return choice.requestedMillesime > choice.millesime ? `celui de ${choice.requestedMillesime} n’est pas encore publié` : `Kledg ne tient pas celui de ${choice.requestedMillesime}`
}

/** "2026, celui de 2027 n’est pas encore publié", or "2027": the millésime used, and why when it is not the one asked for. */
export function millesimeLabel(choice: MillesimeChoice): string {
  return `${choice.millesime}${isOtherMillesime(choice) ? `, ${whyOther(choice)}` : ''}`
}

/** "Formulaire 2067-SD (millésime 2026, celui de 2027 n’est pas encore publié)", or "Formulaire 2067-SD (millésime 2027)". */
export function formHeading(form: string, choice: MillesimeChoice, noun = 'Formulaire'): string {
  return `${noun} ${form} (millésime ${millesimeLabel(choice)})`
}

/**
 * The warning to show when the form used is not the one of the year, null
 * otherwise: "Formulaire 2067-SD du millésime 2026, celui de 2027 n’est pas
 * encore publié : vérifiez les cases sur le formulaire de l’année."
 */
export function millesimeWarning(form: string, choice: MillesimeChoice): string | null {
  if (!isOtherMillesime(choice)) return null
  return `Formulaire ${form} du millésime ${choice.millesime}, ${whyOther(choice)} : vérifiez les cases sur le formulaire de l’année.`
}
