import type { Prisma } from "@prisma/client";

// Two writes can fall in the same millisecond. A receipt must identify one write.
export function nextMatchDayVersion(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

// Identity triggers require READ COMMITTED. Lock the parent before reading
// its version so another editor cannot change the draft during this write.
export async function lockMatchDay(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "MatchDay" WHERE "id" = ${id} FOR UPDATE`;
}
