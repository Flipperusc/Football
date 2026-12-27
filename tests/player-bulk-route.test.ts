import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const db = vi.hoisted(() => ({
  player: { findMany: vi.fn(), createManyAndReturn: vi.fn() },
  playerAlias: { createManyAndReturn: vi.fn() },
  $transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { POST } from "@/app/api/players/bulk/route";

function player(id: string, name: string) {
  return {
    id,
    name,
    jerseyNumber: null,
    position: null,
    avatarUrl: null,
    status: "ACTIVE" as const,
    createdAt: new Date("2026-08-04T00:00:00.000Z"),
    updatedAt: new Date("2026-08-04T00:00:00.000Z"),
    aliases: []
  };
}

function requestWithPlayers(players: { name: string; aliases?: { alias: string }[] }[]) {
  return new Request("http://localhost/api/players/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ players })
  });
}

function requestWithNames(names: string[]) {
  return requestWithPlayers(names.map((name) => ({ name })));
}

beforeEach(() => {
  vi.clearAllMocks();
  db.player.findMany.mockResolvedValue([]);
  db.player.createManyAndReturn.mockImplementation(async ({ data }: { data: { name: string }[] }) =>
    data.map(({ name }, i) => player(`created-${i + 1}`, name)).reverse()
  );
  db.playerAlias.createManyAndReturn.mockImplementation(async ({ data }: { data: { alias: string }[] }) =>
    data.map((row, i) => ({ ...row, id: `alias-${i}` })).reverse()
  );
  db.$transaction.mockImplementation(async (run: (tx: typeof db) => Promise<unknown>) => run(db));
});

describe("bulk player identity matching", () => {
  it("sends only a count and the skipped rows when the client requests a summary", async () => {
    const request = requestWithNames(["甲", "甲"]);
    const response = await POST(new Request(request.url + "?view=summary", {
      method: "POST", headers: request.headers, body: await request.text()
    }));
    expect(await response.json()).toEqual({ createdCount: 1, skipped: [{ name: "甲", reason: "名单中重复" }] });
  });

  it("maps reversed player and alias results by name with a single roster read", async () => {
    const response = await POST(requestWithPlayers([
      { name: "甲", aliases: [{ alias: "大甲" }, { alias: "小甲" }] },
      { name: "乙" }, { name: "丙", aliases: [{ alias: "小丙" }] }
    ]));
    expect(await response.json()).toMatchObject({ created: [
      { id: "created-1", name: "甲", aliases: [
        { alias: "大甲", playerId: "created-1" }, { alias: "小甲", playerId: "created-1" }
      ] },
      { id: "created-2", name: "乙", aliases: [] },
      { id: "created-3", name: "丙", aliases: [{ alias: "小丙", playerId: "created-3" }] }
    ], skipped: [] });
    expect(db.player.findMany).toHaveBeenCalledOnce();
    expect(db.player.createManyAndReturn).toHaveBeenCalledOnce();
    expect(db.playerAlias.createManyAndReturn).toHaveBeenCalledOnce();
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "ReadCommitted" });
  });

  it("identifies the actual conflicting row after a concurrent import", async () => {
    db.player.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([player("other", "乙")]);
    db.player.createManyAndReturn.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      "simulated conflict", { code: "P2002", clientVersion: "test" }
    ));
    const response = await POST(requestWithNames(["甲", "乙"]));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "PLAYER_NAME_CONFLICT", value: "乙" });
    expect(db.player.findMany).toHaveBeenCalledTimes(2);
    expect(db.playerAlias.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("preserves skip reasons and order, and releases a rejected row's other aliases", async () => {
    db.player.findMany.mockResolvedValue([
      { ...player("inactive", "老队员"), status: "INACTIVE", aliases: [{ alias: "老战友" }] }
    ]);
    const response = await POST(requestWithPlayers([
      { name: "甲", aliases: [{ alias: "小甲" }] },
      { name: " 小甲 " },
      { name: "不录入", aliases: [{ alias: "候选" }, { alias: "老战友" }] },
      { name: "侯同学", aliases: [{ alias: "候选" }] },
      { name: "自己", aliases: [{ alias: "自己" }] },
      { name: "老战友" }, { name: " 甲 " }, { name: "老队员" }
    ]));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.created.map((row: { name: string }) => row.name)).toEqual(["甲", "侯同学"]);
    expect(result.skipped).toEqual([
      { name: "老战友", reason: "球员已存在", existingPlayerId: "inactive", existingName: "老队员" },
      { name: "甲", reason: "名单中重复" },
      { name: "老队员", reason: "球员已存在", existingPlayerId: "inactive", existingName: "老队员" },
      { name: "小甲", reason: "球员名称“小甲”已被球员“甲”作为别名使用。" },
      { name: "不录入", reason: "球员别名“老战友”已被球员“老队员”使用。" },
      { name: "自己", reason: "球员别名不能与球员名称“自己”相同。" }
    ]);
  });

  it("does not start a transaction when all names are taken", async () => {
    db.player.findMany.mockResolvedValue([player("p", "甲")]);
    const result = await POST(requestWithNames(["甲", "甲"]));
    expect(await result.json()).toMatchObject({ created: [], skipped: [{ name: "甲" }, { name: "甲" }] });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("creates bobo when only the case-distinct BOBO already exists", async () => {
    db.player.findMany.mockResolvedValue([player("existing", "BOBO")]);

    const response = await POST(requestWithNames(["bobo"]));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      created: [{ name: "bobo" }],
      skipped: []
    });
    expect(db.playerAlias.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("creates both A B and AB because internal whitespace is identity-significant", async () => {
    const response = await POST(requestWithNames(["A B", "AB"]));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      created: [{ name: "A B" }, { name: "AB" }],
      skipped: []
    });
  });
});
