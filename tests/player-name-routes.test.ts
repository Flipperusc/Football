import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    player: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
      findUniqueOrThrow: vi.fn()
    },
    playerAlias: {
      create: vi.fn()
    },
    $transaction: vi.fn()
  }
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { POST as createPlayer } from "@/app/api/players/route";
import { PATCH as renamePlayer, DELETE as deletePlayer } from "@/app/api/players/[id]/route";
import { POST as createAlias } from "@/app/api/players/[id]/aliases/route";

const players = [
  {
    id: "player-a",
    name: "张三",
    aliases: [{ id: "alias-a", alias: "老张" }]
  },
  {
    id: "player-b",
    name: "李四",
    aliases: []
  }
];

function jsonRequest(url: string, method: string, body: unknown) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("player name route conflicts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.player.findMany.mockResolvedValue(players);
    prismaMock.player.findUnique.mockResolvedValue(players[1]);
    prismaMock.$transaction.mockImplementation(
      async (run: (tx: typeof prismaMock) => Promise<unknown>) => run(prismaMock)
    );
    prismaMock.player.create.mockResolvedValue({
      id: "created-player",
      name: "老张",
      status: "ACTIVE",
      aliases: []
    });
    prismaMock.player.update.mockResolvedValue({
      ...players[0],
      name: "老张"
    });
    prismaMock.playerAlias.create.mockResolvedValue({
      id: "created-alias",
      playerId: "player-b",
      alias: "张 三",
      aliasType: "MANUAL"
    });
  });

  it.each(["K.Fox", "", null])("updates jersey lettering independently of roster names and aliases (%j)", async (jerseyName) => {
    const response = await renamePlayer(
      jsonRequest("http://localhost/api/players/player-a", "PATCH", { jerseyName, jerseyNumber: 17 }),
      { params: Promise.resolve({ id: "player-a" }) }
    );
    expect(response.status).toBe(200);
    expect(prismaMock.player.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "player-a" }, data: { jerseyName, jerseyNumber: 17 }
    }));
    expect(prismaMock.playerAlias.create).not.toHaveBeenCalled();
    expect(prismaMock.player.findMany).not.toHaveBeenCalled();
  });

  it("matches the expected profile version and refuses a stale change", async () => {
    const version = "2026-12-25T10:00:00.000Z";
    prismaMock.player.update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      "outdated player", { code: "P2025", clientVersion: "test" }
    ));
    const response = await renamePlayer(
      jsonRequest("http://localhost/api/players/player-a", "PATCH", { version, position: "前锋" }),
      { params: Promise.resolve({ id: "player-a" }) }
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "PLAYER_CHANGED" });
    expect(prismaMock.player.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "player-a", updatedAt: new Date(version) }, data: { position: "前锋" }
    }));
    expect(prismaMock.player.findMany).not.toHaveBeenCalled();
  });

  it("checks all usage constraints in the same query as deletion", async () => {
    const version = "2026-12-25T10:00:00.000Z";
    prismaMock.player.deleteMany.mockResolvedValueOnce({ count: 1 });
    const response = await deletePlayer(
      new Request("http://localhost/api/players/player-a?version=" + version, { method: "DELETE" }),
      { params: Promise.resolve({ id: "player-a" }) }
    );
    expect(response.ok).toBe(true);
    const where = prismaMock.player.deleteMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ id: "player-a", updatedAt: new Date(version) });
    for (const relation of ["assignments", "goals", "assists", "points", "awards", "statAdjustments"]) {
      expect(where[relation]).toEqual({ none: {} });
    }
    expect(prismaMock.player.findUnique).not.toHaveBeenCalled();
  });

  it("rejects a new player whose name is an existing alias", async () => {
    const response = await createPlayer(
      jsonRequest("http://localhost/api/players", "POST", {
        name: "老张",
        status: "ACTIVE"
      })
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "球员名称“老张”已被球员“张三”作为别名使用。",
      code: "PLAYER_NAME_USED_AS_ALIAS",
      value: "老张"
    });
  });

  it("rejects a new player's initial alias when it matches an existing name", async () => {
    const response = await createPlayer(
      jsonRequest("http://localhost/api/players", "POST", {
        name: "王五",
        status: "ACTIVE",
        aliases: [{ alias: "张三", aliasType: "MANUAL" }]
      })
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "球员别名“张三”与球员“张三”的名称重复。",
      code: "PLAYER_ALIAS_USED_AS_NAME",
      value: "张三"
    });
  });

  it("rejects renaming a player to one of their own aliases", async () => {
    const response = await renamePlayer(
      jsonRequest("http://localhost/api/players/player-a", "PATCH", { name: "老张" }),
      { params: Promise.resolve({ id: "player-a" }) }
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "球员名称“老张”已被球员“张三”作为别名使用。",
      code: "PLAYER_NAME_USED_AS_ALIAS",
      value: "老张"
    });
  });

  it("rejects an alias that matches an existing standard name", async () => {
    const response = await createAlias(
      jsonRequest("http://localhost/api/players/player-b/aliases", "POST", {
        alias: "张三",
        aliasType: "MANUAL"
      }),
      { params: Promise.resolve({ id: "player-b" }) }
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "球员别名“张三”与球员“张三”的名称重复。",
      code: "PLAYER_ALIAS_USED_AS_NAME",
      value: "张三"
    });
  });
});
