import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSeasonValues, invalidSeasonRange } from "@/lib/season-dates";
import { seasonCreateSchema, seasonUpdateSchema } from "@/lib/validations";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(), season: {
    create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), deleteMany: vi.fn()
  }
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { GET, POST } from "@/app/api/seasons/route";
import { DELETE, PATCH } from "@/app/api/seasons/[id]/route";

const fields = { name: "春季联赛", startDate: "2027-02-01", endDate: "2027-05-31" };
const version = "2026-12-27T00:00:00.000Z";
const params = Promise.resolve({ id: "s" });
const write = (body: unknown) => new Request("http://localhost/api/seasons", {
  method: "POST", body: JSON.stringify(body)
});
const remove = (query: string) => DELETE(new Request("http://localhost/api/seasons/s?" + query, {
  method: "DELETE"
}), { params });

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((fn) => fn(db));
  db.season.findUnique.mockResolvedValue({
    updatedAt: new Date(version), _count: { matchDays: 4, statAdjustments: 2 }
  });
  db.season.deleteMany.mockResolvedValue({ count: 1 });
});

describe("season date handling", () => {
  it("skips counts for pickers and includes dependency counts for deletion previews", async () => {
    db.season.findMany.mockResolvedValue([]);
    const url = "http://localhost/api/seasons";
    expect((await GET(new Request(url + "?view=invalid"))).status).toBe(400);
    await GET(new Request(url + "?view=options"));
    expect(db.season.findMany.mock.calls[0][0]).not.toHaveProperty("include");
    await GET(new Request(url));
    expect(db.season.findMany.mock.calls[1][0].include._count.select).toEqual({
      matchDays: true, statAdjustments: true
    });
  });

  it("uses local calendar dates and clamps the default end to the last valid day", () => {
    expect(defaultSeasonValues(new Date(2026, 0, 31, 0, 5))).toMatchObject({
      startDate: "2026-01-31", endDate: "2026-04-30"
    });
    expect(defaultSeasonValues(new Date(2027, 10, 30, 23, 55)).endDate).toBe("2028-02-29");
    expect(defaultSeasonValues(new Date(2026, 10, 30, 0, 0)).endDate).toBe("2027-02-28");
  });

  it("accepts same-day and long seasons, rejects nonexistent dates and reversed ranges", async () => {
    expect(seasonCreateSchema.safeParse({ ...fields, endDate: fields.startDate }).success).toBe(true);
    expect(seasonCreateSchema.safeParse({ ...fields, endDate: "2030-07-01" }).success).toBe(true);
    expect(seasonUpdateSchema.safeParse({ status: "ENDED" }).success).toBe(true);
    for (const endDate of ["2027-02-29", "2026-01-12", null, "", "invalid"]) {
      expect((await POST(write({ ...fields, endDate }))).status).toBe(400);
    }
    const invalid = await PATCH(write({ ...fields, endDate: "2026-12-31" }), { params });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ message: invalidSeasonRange });
    expect(db.season.create).not.toHaveBeenCalled();
    expect(db.season.update).not.toHaveBeenCalled();
  });

  it("checks partial updates against the persisted opposite date and the editing version in one write", async () => {
    db.season.update.mockResolvedValue({ id: "s" });
    await PATCH(write({ version, endDate: fields.endDate }), { params });
    expect(db.season.update).toHaveBeenCalledWith({
      where: { id: "s", updatedAt: new Date(version), startDate: { lte: new Date(fields.endDate) } },
      data: { endDate: new Date(fields.endDate) }
    });
    await PATCH(write({ startDate: fields.startDate }), { params });
    expect(db.season.update).toHaveBeenLastCalledWith({
      where: { id: "s", endDate: { gte: new Date(fields.startDate) } }, data: { startDate: new Date(fields.startDate) }
    });
  });
});

describe("season deletion", () => {
  it("will not delete a different version or a changed number of matches or corrections", async () => {
    expect((await remove("matches=4&adjustments=2")).status).toBe(400);
    expect((await remove(`version=${version}&matches=3&adjustments=2`)).status).toBe(409);
    expect((await remove(`version=${version}&matches=4&adjustments=1`)).status).toBe(409);
    expect((await remove("version=2026-12-01T00:00:00.000Z&matches=4&adjustments=2")).status).toBe(409);
    expect(db.season.deleteMany).not.toHaveBeenCalled();
    expect((await remove(`version=${version}&matches=4&adjustments=2`)).status).toBe(200);
    expect(db.season.deleteMany).toHaveBeenCalledOnce();
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });
});
