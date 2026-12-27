import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { MATCH_PAGE_SIZE, type AdminMatchPage, type StatusCounts } from "@/lib/admin-matches";
import type { adminMatchQuerySchema } from "@/lib/validations";
import { prisma } from "@/lib/prisma";

export async function loadAdminOverview() {
  const [playerCount, seasons, settings] = await Promise.all([
    prisma.player.count(),
    prisma.season.findMany({
      select: { id: true, name: true, status: true, startDate: true, endDate: true },
      orderBy: [{ startDate: "desc" }, { id: "asc" }]
    }),
    prisma.teamSetting.findUnique({ where: { id: "default" }, select: { logoUrl: true } })
  ]);
  return { playerCount, seasons, logoUrl: settings?.logoUrl ?? null };
}

async function countStatuses(db: Prisma.TransactionClient, where: Prisma.MatchDayWhereInput) {
  const groups = await db.matchDay.groupBy({
    by: ["parseStatus"], where, _count: { _all: true }
  });
  const counts: StatusCounts = { ALL: 0, OPEN: 0, PENDING: 0, PARSED: 0, FAILED: 0, CONFIRMED: 0 };
  for (const group of groups) {
    counts[group.parseStatus] = group._count._all;
    counts.ALL += group._count._all;
  }
  counts.OPEN = counts.ALL - counts.CONFIRMED;
  return counts;
}

type MatchQuery = z.infer<typeof adminMatchQuerySchema>;

function matchScope({ seasonId, format, date }: MatchQuery): Prisma.MatchDayWhereInput {
  const scope: Prisma.MatchDayWhereInput = {};
  if (seasonId) scope.seasonId = seasonId;
  if (format) {
    scope.type = format === "EXTERNAL" ? "EXTERNAL" : "INTERNAL";
    if (format !== "EXTERNAL") scope.internalFormat = format;
  }
  if (date) {
    // Dates on the entry form and in the list use the ISO calendar day.
    const start = new Date(date);
    scope.date = { gte: start, lt: new Date(start.getTime() + 86_400_000) };
  }
  return scope;
}

export function loadAdminMatches(query: MatchQuery): Promise<AdminMatchPage> {
  const scope = matchScope(query);
  return prisma.$transaction(async (db) => {
    // Keep the last page and the filter counts consistent when a match is added or deleted.
    const counts = await countStatuses(db, scope);
    const global = Object.keys(scope).length ? await countStatuses(db, {}) : counts;
    const total = counts[query.status ?? "ALL"];
    const page = Math.min(query.page, Math.ceil(total / MATCH_PAGE_SIZE) || 1);
    const days = total ? await db.matchDay.findMany({
      where: { ...scope, parseStatus: query.status === "OPEN" ? { not: "CONFIRMED" } : query.status },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * MATCH_PAGE_SIZE,
      take: MATCH_PAGE_SIZE,
      select: {
        id: true, seasonId: true, date: true, type: true, internalFormat: true, parseStatus: true,
        updatedAt: true, _count: { select: { internalGames: true } }
      }
    }) : [];
    const matches = days.map(({ _count, date, updatedAt, ...day }) => ({
      ...day,
      date: date.toISOString(),
      updatedAt: updatedAt.toISOString(),
      hasReport: day.type === "INTERNAL" && day.parseStatus === "CONFIRMED" && _count.internalGames > 0
    }));
    return { counts, global, total, page, matches };
  }, { isolationLevel: "RepeatableRead" });
}
