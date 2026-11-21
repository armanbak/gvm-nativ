/**
 * Rotates prefetch batches across worker key slots. The request schema caps
 * `batchIndex`, so the counter wraps instead of growing forever.
 */

let cursor = 0
const MAX_BATCH_INDEX = 1000

export function nextPrefetchSlot(): number {
  const slot = cursor
  cursor = (cursor + 1) % MAX_BATCH_INDEX
  return slot
}
