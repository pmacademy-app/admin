/** With fewer learners in a group, a few people more or less decide the result. */
export const SMALL_GROUP = 100

/** A gap smaller than this share of the starting value is called "no clear difference". */
const CLEAR_GAP = 0.05

/**
 * What the two groups of an experiment say so far, in plain words. It compares two averages and
 * runs no significance test, so it never says that the change is proven.
 */
export function experimentVerdict({
  without,
  withChange,
  measure,
  format,
}: {
  without: { n: number; value: number }
  withChange: { n: number; value: number }
  /** What the main number counts, as it reads after a value: "lessons in the first 30 days". */
  measure: string
  format: (value: number) => string
}): string {
  const smallest = Math.min(without.n, withChange.n)
  if (smallest === 0) return 'Nothing to compare yet. One of the two groups has no learners.'
  if (smallest < SMALL_GROUP) {
    return `Too early to tell. The smaller group has ${smallest} learners, and with fewer than ${SMALL_GROUP} a difference can easily be chance.`
  }
  const gap = withChange.value - without.value
  const numbers = `${format(withChange.value)} ${measure} with the change, ${format(without.value)} without it`
  if (Math.abs(gap) <= without.value * CLEAR_GAP) return `No clear difference so far: ${numbers}.`
  return `The change is ${gap > 0 ? 'ahead' : 'behind'} so far: ${numbers}. This is not proof that the change caused it.`
}
