import { beforeEach, describe, expect, it, vi } from "vitest";
import { adjustedValue } from "@/lib/stat-adjustments";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(), player: { findUnique: vi.fn() }, season: { findUnique: vi.fn() },
  playerStatAdjustment: { create: vi.fn(), findMany: vi.fn() }
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { GET, POST } from "@/app/api/players/[id]/stat-adjustments/route";

const params = Promise.resolve({ id: "p" });
const base = "http://localhost/api/players/p/stat-adjustments";
const input = { seasonId: "s", reason: "核对比赛日", operation: "ADJUST", metric: "INTERNAL_GOALS", value: -2 };
const save = (updates: Record<string, unknown>) => POST(new Request(base, {
  method: "POST", body: JSON.stringify({ ...input, ...updates })
}), { params });

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((fn) => fn(db));
  db.player.findUnique.mockResolvedValue({ id: "p", name: "林川" });
  db.season.findUnique.mockResolvedValue({
    matchDays: [{
      id: "d", seasonId: "s", type: "INTERNAL", awards: [], assignments: [], playerPoints: [],
      goalEvents: [{ scorerId: "p", matchType: "INTERNAL", count: 2 }]
    }],
    statAdjustments: [
      { id: "a", playerId: "p", metric: "INTERNAL_GOALS", operation: "SET", value: 7 },
      { id: "b", playerId: "p", metric: "INTERNAL_GOALS", operation: "ADJUST", value: -2 }
    ]
  });
  db.playerStatAdjustment.create.mockResolvedValue({ ...input, id: "new", playerId: "p" });
});

describe("manual statistics preview", () => {
  it("uses confirmed results, corrections in chronological order and newest-first history", async () => {
    const response = await GET(new Request(base + "?view=preview&seasonId=s"), { params });
    expect(response.status).toBe(200);
    const { stats, history } = await response.json();
    expect(stats).toMatchObject({ totalGoals: 5, internalGoals: 5 });
    expect(history.map((row: { id: string }) => row.id)).toEqual(["b", "a"]);
    const query = db.season.findUnique.mock.calls[0][0].select;
    expect(query.matchDays.where.parseStatus).toBe("CONFIRMED");
    expect(query.statAdjustments.where).toEqual({ playerId: "p" });
    expect(adjustedValue(stats.internalGoals, "ADJUST", -2)).toBe(3);
    expect(adjustedValue(stats.internalGoals, "SET", 0)).toBe(0);
  });

  it("guards deltas and replacements and never stores the preview field", async () => {
    expect((await save({ expectedValue: 4 })).status).toBe(409);
    expect((await save({ operation: "SET", expectedValue: 6 })).status).toBe(409);
    expect(db.playerStatAdjustment.create).not.toHaveBeenCalled();
    expect((await save({ expectedValue: 5 })).status).toBe(201);
    expect(db.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(db.playerStatAdjustment.create.mock.calls[0][0].data).toEqual({ ...input, playerId: "p" });
    expect((await save({})).status).toBe(201);
    expect(db.playerStatAdjustment.create).toHaveBeenCalledTimes(2);
  });

  it("rejects missing targets, incomplete queries and invalid values before writing", async () => {
    expect((await GET(new Request(base + "?view=preview"), { params })).status).toBe(400);
    expect((await save({ reason: "  " })).status).toBe(400);
    expect((await save({ value: 1.2 })).status).toBe(400);
    expect((await save({ value: 2147483648 })).status).toBe(400);
    db.season.findUnique.mockResolvedValue(null);
    expect((await save({ expectedValue: 0 })).status).toBe(404);
    expect(db.playerStatAdjustment.create).not.toHaveBeenCalled();
  });
});
