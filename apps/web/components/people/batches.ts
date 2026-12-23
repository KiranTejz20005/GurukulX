export interface BatchOutcome<T, R> {
  results: R[]
  /** items of the failed request and everything after it; empty when all went through */
  rest: T[]
  error: unknown
}

/** Sends `items` in consecutive requests and stops at the first failure, so the rest can be retried without repeats. */
export async function inBatches<T, R>(items: T[], size: number, send: (batch: T[]) => Promise<R>): Promise<BatchOutcome<T, R>> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += size) {
    try {
      results.push(await send(items.slice(i, i + size)))
    } catch (error) {
      return { results, rest: items.slice(i), error }
    }
  }
  return { results, rest: [], error: null }
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
