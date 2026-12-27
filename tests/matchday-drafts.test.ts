import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ db: {
  matchDay: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
  teamAssignment: { deleteMany: vi.fn(), createMany: vi.fn() },
  trialPlayer: { findMany: vi.fn(), deleteMany: vi.fn(), upsert: vi.fn() },
  player: { findMany: vi.fn() }, $transaction: vi.fn()
} }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.db }));
import { GET, PATCH } from "@/app/api/matchdays/[id]/route";
const trial = { id: "08cf5368-d15d-4af4-bf3f-4fe9f020a355", name: "试训甲", confirmed: true };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.db.$transaction.mockImplementation(async (fn) => fn(mocks.db));
  mocks.db.trialPlayer.findMany.mockResolvedValue([]);
  mocks.db.matchDay.update.mockImplementation(async ({data}) => ({ id: "m", ...data }));
});
describe("confirmed match draft API", () => {
  const version = "2026-12-22T08:00:00.000Z";
  const params = Promise.resolve({ id: "m" });
  function patchDraft(extra = {}) {
    return PATCH(new Request("http://localhost/api/matchdays/m?view=entry", {
      method: "PATCH",
      body: JSON.stringify({
        matchDayVersion: version, parseStatus: "PENDING", rawText: "",
        assignments: [{ playerId: "p", teamColor: "BLUE" }], ...extra
      })
    }), { params });
  }

  it("stops stale edits before replacing any players", async () => {
    mocks.db.matchDay.findUniqueOrThrow.mockResolvedValue({
      type: "INTERNAL", updatedAt: new Date("2026-12-22T08:00:01.000Z"), assignments: []
    });
    const response = await patchDraft({ trialPlayers: [trial] });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "MATCH_DAY_CHANGED" });
    expect(mocks.db.matchDay.update).not.toHaveBeenCalled();
    expect(mocks.db.teamAssignment.deleteMany).not.toHaveBeenCalled();
    expect(mocks.db.trialPlayer.upsert).not.toHaveBeenCalled();
  });

  it("uses the loaded version as an atomic write condition and only requests a receipt", async () => {
    mocks.db.matchDay.findUniqueOrThrow.mockResolvedValue({
      type: "INTERNAL", updatedAt: new Date(version), assignments: []
    });
    expect((await patchDraft()).status).toBe(200);
    expect(mocks.db.matchDay.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "m", updatedAt: new Date(version) }, select: { id: true, updatedAt: true }
    }));
    expect(mocks.db.matchDay.update.mock.calls[0][0].data).not.toHaveProperty("matchDayVersion");
  });

  it("does not silently drop duplicate player assignments or change a roster on invalid input", async () => {
    mocks.db.matchDay.findUniqueOrThrow.mockResolvedValue({
      type: "INTERNAL", updatedAt: new Date(version), assignments: []
    });
    const response = await patchDraft({ assignments: [
      { playerId: "p", teamColor: "BLUE" }, { playerId: "p", teamColor: "RED" }
    ] });
    expect(response.status).toBe(400);
    expect(mocks.db.teamAssignment.deleteMany).not.toHaveBeenCalled();
  });

  it("lightweight entry reads the current draft without loading full players, games or parse history", async () => {
    mocks.db.matchDay.findUnique.mockResolvedValue({
      id: "m", assignments: [], trialPlayers: [], draftTrialPlayers: [trial],
      draftAssignments: [{ playerId: "p", teamColor: "RED" }]
    });
    const res = await GET(new Request("http://localhost/api/matchdays/m?view=entry"), { params });
    const body = await res.json();
    expect(body.assignments[0]).toMatchObject({ playerId: "p", teamColor: "RED", pointsEligible: true });
    expect(body.trialPlayers[0]).toMatchObject(trial);
    expect(body).not.toHaveProperty("draftAssignments");
    const select = mocks.db.matchDay.findUnique.mock.calls[0][0].select;
    expect(select.internalGames).toBeUndefined();
    expect(select.parseResults).toBeFalsy();
    expect(mocks.db.player.findMany).not.toHaveBeenCalled();
  });

  it("saves intended trial and eligibility edits without touching published relations", async () => {
    mocks.db.matchDay.findUniqueOrThrow.mockResolvedValue({ id: "m", type: "INTERNAL", confirmedAt: new Date(), assignments: [{ playerId: "p", teamColor: "BLUE", pointsEligible: true }] });
    const response = await PATCH(new Request("http://localhost/api/matchdays/m", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignments: [{ playerId: "p", teamColor: "BLUE", pointsEligible: false }], trialPlayers: [trial], parseStatus: "PENDING" }) }), { params: Promise.resolve({ id: "m" }) });
    expect(response.status).toBe(200);
    expect(mocks.db.teamAssignment.deleteMany).not.toHaveBeenCalled();
    expect(mocks.db.trialPlayer.upsert).not.toHaveBeenCalled();
    expect(mocks.db.matchDay.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ parseStatus: "CONFIRMED", draftAssignments: [expect.objectContaining({ pointsEligible: true })], draftTrialPlayers: [trial] }) }));
  });
  it("returns effective saved drafts to editing UI while retaining formal goal events", async () => {
    mocks.db.matchDay.findUnique.mockResolvedValue({ id: "m", assignments: [{ playerId: "p", pointsEligible: true }], trialPlayers: [], draftAssignments: [{ playerId: "p", teamColor: "BLUE", pointsEligible: false }], draftTrialPlayers: [trial], goalEvents: [{ id: "old-goal" }] });
    mocks.db.player.findMany.mockResolvedValue([{ id: "p", name: "正式" }]);
    const response = await GET(new Request("http://localhost/api/matchdays/m"), { params: Promise.resolve({ id: "m" }) });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.assignments[0]).toMatchObject({ playerId: "p", pointsEligible: true, player: { name: "正式" } });
    expect(body.trialPlayers[0]).toMatchObject({ ...trial, matchDayId: "m" });
    expect(body.goalEvents).toEqual([{ id: "old-goal" }]);
  });
});
