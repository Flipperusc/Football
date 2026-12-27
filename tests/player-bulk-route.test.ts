import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  storedPlayers: new Map<string, Record<string, unknown>>(),
  player: {
    findMany: vi.fn(),
    create: vi.fn(),
    findUniqueOrThrow: vi.fn()
  },
  playerAlias: {
    create: vi.fn()
  },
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
  db.storedPlayers.clear();
  db.player.findMany.mockResolvedValue([]);
  db.playerAlias.create.mockResolvedValue({});
  db.player.create.mockImplementation(async ({ data }: { data: { name: string } }) => {
    const created = player(`created-${db.storedPlayers.size + 1}`, data.name);
    db.storedPlayers.set(created.id, created);
    return created;
  });
  db.player.findUniqueOrThrow.mockImplementation(
    async ({ where }: { where: { id: string } }) => db.storedPlayers.get(where.id)
  );
  db.$transaction.mockImplementation(async (run: (tx: typeof db) => Promise<unknown>) => run(db));
});

describe("bulk player identity matching", () => {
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
