import { prisma } from "@/lib/prisma";

// Season pickers don't need counts of dependent matches or adjustments.
export function loadSeasonOptions() {
  return prisma.season.findMany({
    select: { id: true, name: true, status: true, startDate: true, endDate: true },
    orderBy: [{ startDate: "desc" }, { id: "asc" }]
  });
}
