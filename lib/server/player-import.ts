import type { Prisma, PrismaClient } from "@prisma/client";
import type { z } from "zod";
import type { playerBulkCreateSchema } from "@/lib/validations";
import {
  assertPlayerPayloadsAvailable,
  candidateFromPayload,
  createIdentityValidator,
  isPlayerIdentityConflict,
  loadPlayerIdentities,
  PlayerIdentityConflictError,
  type IdentityRecord
} from "./player-identities";

type ImportBody = z.infer<typeof playerBulkCreateSchema>;
type Row = ImportBody["players"][number] & { ownerId: string };
type Skip = { name: string; reason: string; existingPlayerId?: string; existingName?: string };

function planImport(existing: IdentityRecord[], players: ImportBody["players"]) {
  // Import keys are exact after trimming. Recognition can be more permissive,
  // but a manually reviewed name must retain case and internal whitespace.
  const occupied = new Map(existing.map((item) => [item.value.trim(), item]));
  const reserve = createIdentityValidator(existing);
  const seen = new Set<string>();
  const skipped: Skip[] = [];
  const conflicts: Skip[] = [];
  const accepted: Row[] = [];

  for (const [index, player] of players.entries()) {
    const { name } = player;
    if (seen.has(name)) {
      skipped.push({ name, reason: "名单中重复" });
      continue;
    }
    seen.add(name);
    const current = occupied.get(name);
    if (current) {
      skipped.push({
        name, reason: "球员已存在", existingPlayerId: current.ownerId, existingName: current.ownerName
      });
      continue;
    }

    const row = { ...player, ownerId: `new:${index}` };
    try {
      reserve(candidateFromPayload(row));
      accepted.push(row);
    } catch (error) {
      if (!(error instanceof PlayerIdentityConflictError)) throw error;
      conflicts.push({ name, reason: error.message });
    }
  }
  // Keep the API's duplicate rows before identity conflicts.
  return { accepted, skipped: skipped.concat(conflicts) };
}

function required<T>(rows: Map<string, T>, key: string): T {
  const value = rows.get(key);
  if (value === undefined) throw new Error("批量导入回执不完整");
  return value;
}

async function writeImport(tx: Prisma.TransactionClient, rows: Row[]) {
  // PostgreSQL need not return inserted rows in input order. Both columns are
  // unique, so join by their values and restore the reviewed order explicitly.
  const players = await tx.player.createManyAndReturn({
    data: rows.map(({ name, jerseyNumber, position, status }) => ({
      name, jerseyNumber: jerseyNumber ?? null, position: position ?? null, status
    }))
  });
  const byName = new Map(players.map((player) => [player.name, player]));
  const aliasRows = rows.flatMap(({ name, aliases }) => {
    const playerId = required(byName, name).id;
    return (aliases ?? []).map(({ alias, aliasType }) => ({ playerId, alias, aliasType }));
  });
  const aliases = aliasRows.length ? await tx.playerAlias.createManyAndReturn({ data: aliasRows }) : [];
  const byAlias = new Map(aliases.map((alias) => [alias.alias, alias]));
  return rows.map((row) => ({
    ...required(byName, row.name),
    aliases: (row.aliases ?? []).map(({ alias }) => required(byAlias, alias))
  }));
}

export async function importPlayers(prisma: PrismaClient, body: ImportBody) {
  const { accepted, skipped } = planImport(await loadPlayerIdentities(prisma), body.players);
  if (!accepted.length) return { created: [], skipped };
  try {
    const created = await prisma.$transaction((tx) => writeImport(tx, accepted), {
      isolationLevel: "ReadCommitted"
    });
    return { created, skipped };
  } catch (error) {
    if (isPlayerIdentityConflict(error)) {
      // Re-read after rollback only. A batch error alone cannot identify which
      // name lost a race, and blaming the first row would mislead the operator.
      await assertPlayerPayloadsAvailable(prisma, accepted);
    }
    throw error;
  }
}
