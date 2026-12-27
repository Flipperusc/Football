import { MatchInputError } from "@/lib/server/match-input-error";
import type { Prisma } from "@prisma/client";

function normalized(name: string) {
  return name.replace(/\s+/g, "").toLowerCase();
}

export async function assertParticipantCorrections(
  tx: Pick<Prisma.TransactionClient, "player">,
  corrections: { rawName: string; playerId: string }[]
) {
  if (!corrections.length) return;
  const players = await tx.player.findMany({
    select: { id: true, name: true, aliases: { select: { alias: true } } }
  });
  const ids = new Set<string>();
  // A shared alias is ambiguous even when one of its owners is the target.
  const owners = new Map<string, string | null>();
  for (const player of players) {
    ids.add(player.id);
    for (const name of [player.name, ...player.aliases.map((alias) => alias.alias)]) {
      const key = normalized(name);
      const owner = owners.get(key);
      owners.set(key, owner === undefined || owner === player.id ? player.id : null);
    }
  }
  for (const { playerId, rawName } of corrections) {
    if (!ids.has(playerId)) throw new MatchInputError(`身份纠正的正式球员不存在：${rawName}`);
    const owner = owners.get(normalized(rawName));
    if (owner !== undefined && owner !== playerId) throw new MatchInputError(`身份纠正名字已属于其他正式球员：${rawName}`);
  }
}
