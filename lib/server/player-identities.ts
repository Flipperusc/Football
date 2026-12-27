import { Prisma } from "@prisma/client";

export type PlayerIdentityKind = "PLAYER_NAME" | "ALIAS";

export type IdentityRecord = {
  ownerId: string;
  ownerName: string;
  value: string;
  kind: PlayerIdentityKind;
};

export type IdentityCandidate = IdentityRecord;

export type PlayerIdentityConflictCode =
  | "PLAYER_NAME_CONFLICT"
  | "PLAYER_NAME_USED_AS_ALIAS"
  | "PLAYER_ALIAS_USED_AS_NAME"
  | "PLAYER_ALIAS_CONFLICT"
  | "PLAYER_ALIAS_EQUALS_NAME";

export class PlayerIdentityConflictError extends Error {
  readonly status = 409;

  constructor(
    readonly code: PlayerIdentityConflictCode,
    readonly value: string,
    message: string
  ) {
    super(message);
    this.name = "PlayerIdentityConflictError";
  }
}

export type IdentityValidationOptions = {
  allowExistingAliasForSameOwner?: boolean;
};

export type PlayerIdentityPayload = {
  ownerId: string;
  name: string;
  aliases?: readonly (string | { alias: string })[];
};

type PlayerIdentityDb = {
  player: {
    findMany(args: {
      select: {
        id: true;
        name: true;
        status: true;
        aliases: { select: { alias: true } };
      };
    }): Promise<
      {
        id: string;
        name: string;
        status: string;
        aliases: { alias: string }[];
      }[]
    >;
  };
};

type PlayerAliasDeleteDb = {
  playerAlias: {
    deleteMany(args: { where: { id: string; playerId: string } }): Promise<{ count: number }>;
  };
};

function conflictFor(candidate: IdentityCandidate, conflicting: IdentityRecord): PlayerIdentityConflictError {
  if (candidate.kind === "PLAYER_NAME") {
    if (conflicting.kind === "PLAYER_NAME") {
      return new PlayerIdentityConflictError(
        "PLAYER_NAME_CONFLICT",
        candidate.value,
        `球员名称“${candidate.value}”已被球员“${conflicting.ownerName}”使用。`
      );
    }

    return new PlayerIdentityConflictError(
      "PLAYER_NAME_USED_AS_ALIAS",
      candidate.value,
      `球员名称“${candidate.value}”已被球员“${conflicting.ownerName}”作为别名使用。`
    );
  }

  if (conflicting.kind === "PLAYER_NAME") {
    return new PlayerIdentityConflictError(
      "PLAYER_ALIAS_USED_AS_NAME",
      candidate.value,
      `球员别名“${candidate.value}”与球员“${conflicting.ownerName}”的名称重复。`
    );
  }

  return new PlayerIdentityConflictError(
    "PLAYER_ALIAS_CONFLICT",
    candidate.value,
    `球员别名“${candidate.value}”已被球员“${conflicting.ownerName}”使用。`
  );
}

function aliasEqualsNameConflict(value: string) {
  return new PlayerIdentityConflictError(
    "PLAYER_ALIAS_EQUALS_NAME",
    value,
    `球员别名不能与球员名称“${value}”相同。`
  );
}

export function createIdentityValidator(
  existing: readonly IdentityRecord[],
  options: IdentityValidationOptions = {}
) {
  const stored = new Map<string, IdentityRecord[]>();
  for (const record of existing) {
    const owners = stored.get(record.value);
    if (owners) owners.push(record);
    else stored.set(record.value, [record]);
  }

  // Reserve each group only after every name and alias in it passes. A skipped
  // player must not prevent a later row from using the other free aliases.
  const accepted = new Map<string, IdentityRecord>();
  return function reserve(candidates: readonly IdentityCandidate[]) {
    const names = new Map<string, Set<string>>();
    for (const row of candidates) {
      if (row.kind !== "PLAYER_NAME") continue;
      const values = names.get(row.ownerId);
      if (values) values.add(row.value);
      else names.set(row.ownerId, new Set([row.value]));
    }
    const pending = new Map<string, IdentityRecord>();
    for (const candidate of candidates) {
      const { value, kind, ownerId } = candidate;
      if (kind === "ALIAS" && names.get(ownerId)?.has(value)) throw aliasEqualsNameConflict(value);

      for (const record of stored.get(value) ?? []) {
        if (record.ownerId === ownerId && record.kind === "PLAYER_NAME") {
          if (kind === "PLAYER_NAME") continue;
          throw aliasEqualsNameConflict(value);
        }
        if (options.allowExistingAliasForSameOwner && record.ownerId === ownerId &&
            record.kind === "ALIAS" && kind === "ALIAS") continue;
        throw conflictFor(candidate, record);
      }
      const earlier = accepted.get(value) ?? pending.get(value);
      if (earlier) throw conflictFor(candidate, earlier);
      pending.set(value, candidate);
    }
    for (const [value, record] of pending) accepted.set(value, record);
  };
}

export function assertIdentityCandidatesAvailable(
  existing: readonly IdentityRecord[],
  candidates: readonly IdentityCandidate[],
  options: IdentityValidationOptions = {}
) {
  createIdentityValidator(existing, options)(candidates);
}

export function candidateFromPayload(payload: PlayerIdentityPayload): IdentityCandidate[] {
  return [
    {
      ownerId: payload.ownerId,
      ownerName: payload.name,
      value: payload.name,
      kind: "PLAYER_NAME"
    },
    ...(payload.aliases ?? []).map((item) => ({
      ownerId: payload.ownerId,
      ownerName: payload.name,
      value: typeof item === "string" ? item : item.alias,
      kind: "ALIAS" as const
    }))
  ];
}

export async function loadPlayerIdentities(db: PlayerIdentityDb): Promise<IdentityRecord[]> {
  const players = await db.player.findMany({
    select: {
      id: true,
      name: true,
      status: true,
      aliases: { select: { alias: true } }
    }
  });
  return players.flatMap((player) => candidateFromPayload({
    ownerId: player.id, name: player.name, aliases: player.aliases
  }));
}

export async function assertPlayerPayloadsAvailable(
  db: PlayerIdentityDb,
  payloads: readonly PlayerIdentityPayload[],
  options: IdentityValidationOptions = {}
) {
  const existing = await loadPlayerIdentities(db);
  const candidates = payloads.flatMap(candidateFromPayload);

  assertIdentityCandidatesAvailable(existing, candidates, options);
}

export async function deletePlayerAlias(
  db: PlayerAliasDeleteDb,
  playerId: string,
  aliasId: string
): Promise<boolean> {
  const result = await db.playerAlias.deleteMany({
    where: { id: aliasId, playerId }
  });

  return result.count === 1;
}

function lateWriteConflict(candidate: IdentityCandidate) {
  if (candidate.kind === "PLAYER_NAME") {
    return new PlayerIdentityConflictError(
      "PLAYER_NAME_CONFLICT",
      candidate.value,
      `球员名称“${candidate.value}”已被其他球员使用。`
    );
  }

  return new PlayerIdentityConflictError(
    "PLAYER_ALIAS_CONFLICT",
    candidate.value,
    `球员别名“${candidate.value}”已被其他球员使用。`
  );
}

export function isPlayerIdentityConflict(error: unknown) {
  return (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") ||
    (error instanceof Error && /(?:trigger|unique|duplicate)/i.test(error.message));
}

export function translatePlayerIdentityWriteError(
  error: unknown,
  candidates: readonly IdentityCandidate[]
): never {
  const candidate = candidates[0];
  if (candidate && isPlayerIdentityConflict(error)) throw lateWriteConflict(candidate);
  throw error;
}
