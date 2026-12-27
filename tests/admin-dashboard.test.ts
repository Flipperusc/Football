import { beforeEach, describe, expect, it, vi } from "vitest";
import { matchAction, type AdminMatch } from "@/lib/admin-matches";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  matchDay: { groupBy: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn(), findUnique: vi.fn() },
  player: { count: vi.fn() }, season: { findMany: vi.fn() }, teamSetting: { findUnique: vi.fn() }
}));
const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/admin-session", () => ({
  hasAdminSession: session, adminRequiredResponse: () => new Response(null, { status: 401 })
}));

import { GET as getOverview } from "@/app/api/admin/dashboard/route";
import { GET as getMatches } from "@/app/api/admin/matchdays/route";
import { DELETE } from "@/app/api/matchdays/[id]/route";

const date = new Date("2026-12-27T00:00:00.000Z");
const internal = {
  id: "m", seasonId: "s", type: "INTERNAL", internalFormat: "FOUR_TEAM", parseStatus: "CONFIRMED",
  date, updatedAt: date, _count: { internalGames: 6 }
};
const request = (query = "") => new Request("http://localhost/api/admin/matchdays" + query);
const remove = (query = "") => DELETE(new Request("http://localhost/api/matchdays/m" + query, { method: "DELETE" }),
  { params: Promise.resolve({ id: "m" }) });

beforeEach(() => {
  vi.resetAllMocks();
  session.mockResolvedValue(true);
  db.$transaction.mockImplementation((fn) => fn(db));
  db.player.count.mockResolvedValue(32);
  db.teamSetting.findUnique.mockResolvedValue(null);
  db.season.findMany.mockResolvedValue([{ id: "s", name: "冬季赛" }]);
  db.matchDay.groupBy.mockResolvedValue([
    { parseStatus: "PENDING", _count: { _all: 1 } },
    { parseStatus: "PARSED", _count: { _all: 6 } },
    { parseStatus: "FAILED", _count: { _all: 2 } },
    { parseStatus: "CONFIRMED", _count: { _all: 8 } }
  ]);
  db.matchDay.findMany.mockResolvedValue([internal]);
});

describe("dashboard summaries", () => {
  it("denies anonymous requests before loading any data", async () => {
    session.mockResolvedValue(false);
    expect((await getOverview()).status).toBe(401);
    expect((await getMatches(request())).status).toBe(401);
    expect(db.player.count).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("counts players without retrieving the roster and handles missing branding", async () => {
    expect(await (await getOverview()).json()).toEqual({
      playerCount: 32, logoUrl: null, seasons: [{ id: "s", name: "冬季赛" }]
    });
    expect(db.player.count).toHaveBeenCalledOnce();
  });

  it("uses stable ordering, a bounded page and no private details", async () => {
    const result = await (await getMatches(request("?page=50"))).json();
    expect(result).toMatchObject({ page: 3, total: 17, counts: { OPEN: 9, ALL: 17, CONFIRMED: 8 } });
    expect(result.matches[0]).toMatchObject({ hasReport: true, updatedAt: date.toISOString() });
    expect(db.matchDay.groupBy).toHaveBeenCalledOnce();
    const query = db.matchDay.findMany.mock.calls[0][0];
    expect(query).toMatchObject({ skip: 16, take: 8, orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }] });
    expect(JSON.stringify(query.select)).not.toMatch(/rawText|draft|assignments|trialPlayers|goalEvents|parseResults/);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead" });
  });

  it("filters by calendar day and format before counting status, and keeps global totals", async () => {
    db.matchDay.groupBy.mockResolvedValueOnce([{ parseStatus: "PARSED", _count: { _all: 1 } }]);
    db.matchDay.findMany.mockResolvedValueOnce([{ ...internal, parseStatus: "PARSED" }]);
    const response = await getMatches(request("?seasonId=s&format=FOUR_TEAM&date=2026-12-27&status=OPEN&page=2"));
    const result = await response.json();
    const scope = {
      seasonId: "s", type: "INTERNAL", internalFormat: "FOUR_TEAM",
      date: { gte: date, lt: new Date("2026-12-28T00:00:00.000Z") }
    };
    expect(db.matchDay.groupBy.mock.calls[0][0].where).toEqual(scope);
    expect(db.matchDay.findMany.mock.calls[0][0].where).toEqual({ ...scope, parseStatus: { not: "CONFIRMED" } });
    expect(result).toMatchObject({ total: 1, page: 1, counts: { ALL: 1 }, global: { ALL: 17 } });
    expect(result.matches[0].hasReport).toBe(false);
    expect(matchAction(result.matches[0])).toEqual({ href: "/matchdays/m/confirm", label: "去确认" });
  });

  it("does not fetch rows for empty filters, and never constrains an external game to an internal format", async () => {
    db.matchDay.groupBy.mockResolvedValueOnce([]);
    const result = await (await getMatches(request("?format=EXTERNAL&status=FAILED"))).json();
    expect(db.matchDay.groupBy.mock.calls[0][0].where).toEqual({ type: "EXTERNAL" });
    expect(db.matchDay.findMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ matches: [], total: 0, page: 1 });
  });

  it("routes unfinished records to the matching entry form and encodes the ID", () => {
    const day: AdminMatch = {
      id: "m&2", date: date.toISOString(), updatedAt: date.toISOString(), seasonId: "s",
      type: "INTERNAL", internalFormat: "FOUR_TEAM", parseStatus: "FAILED", hasReport: false
    };
    expect(matchAction(day)).toEqual({ href: "/matchdays/internal-four?edit=m%262", label: "检查录入" });
    expect(matchAction({ ...day, parseStatus: "PENDING", type: "EXTERNAL" }).href).toBe("/matchdays/external?edit=m%262");
  });

  it("rejects bad input and keeps server errors out of the response", async () => {
    for (const query of ["?page=0", "?page=1.5", "?page=999999999999", "?take=100", "?date=2026-02-29", "?status=BAD"]) {
      expect((await getMatches(request(query))).status).toBe(400);
    }
    expect(db.$transaction).not.toHaveBeenCalled();
    db.matchDay.groupBy.mockRejectedValue(new Error("database details"));
    const response = await getMatches(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("database details");
  });
});

describe("versioned match deletion", () => {
  it("rejects invalid or duplicate versions before any delete", async () => {
    expect((await remove("?version=bad")).status).toBe(400);
    expect((await remove("?version=" + date.toISOString() + "&version=bad")).status).toBe(400);
    expect(db.matchDay.deleteMany).not.toHaveBeenCalled();
  });

  it("compares and deletes in one write and distinguishes changed from missing records", async () => {
    db.matchDay.deleteMany.mockResolvedValue({ count: 0 });
    db.matchDay.findUnique.mockResolvedValueOnce({ id: "m" }).mockResolvedValueOnce(null);
    const version = "?version=" + date.toISOString();
    expect((await remove(version)).status).toBe(409);
    expect(db.matchDay.deleteMany).toHaveBeenCalledWith({ where: { id: "m", updatedAt: date } });
    expect((await remove(version)).status).toBe(404);
    db.matchDay.deleteMany.mockResolvedValue({ count: 1 });
    expect((await remove(version)).status).toBe(200);
    expect((await remove()).status).toBe(200);
  });
});
