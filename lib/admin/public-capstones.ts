/** The filters of a query on `capstone_submissions`. */
interface CapstoneFilters<Query> {
  in: (column: 'status', values: readonly string[]) => Query
  neq: (column: 'is_public', value: boolean) => Query
}

/**
 * Keeps the capstones that are public on a public portfolio: handed in, reviewed or not, and
 * not kept private. A capstone does not wait for its review (owner decision), and the learner
 * site uses the same rule in `lib/portfolio/portfolio-db.ts`. Every count of public capstones
 * goes through here, so two pages cannot disagree.
 */
export const wherePublicCapstone = <Query extends CapstoneFilters<Query>>(query: Query): Query =>
  query.in('status', ['submitted', 'reviewed']).neq('is_public', false)
