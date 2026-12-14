/** Cents to whole euros, half up (notices of the CA3 and the CA12: "les fractions d'euro supérieures ou égales à 0,50 sont comptées pour 1"). */
export function roundEuros(cents: number): number {
  const sign = cents < 0 ? -1 : 1
  return (sign * Math.floor((Math.abs(cents) + 50) / 100)) || 0
}
