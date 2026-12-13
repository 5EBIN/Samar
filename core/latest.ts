/** Keeps only the newest of several overlapping async loads: each load takes a ticket, and a result whose ticket is
 * no longer the newest is dropped. Used where a sample loads on its own while the person may drop a file. */
export function latestOnly() {
  let n = 0;
  return { next: () => ++n, isLatest: (ticket: number) => ticket === n };
}
