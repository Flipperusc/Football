export const invalidSeasonRange = "结束日期不能早于开始日期";

export function isSeasonRangeValid({ startDate, endDate }: { startDate?: Date; endDate?: Date }) {
  return !startDate || !endDate || startDate <= endDate;
}

export function localDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// The entry form offers three calendar months. This does not constrain saved season lengths.
export function defaultSeasonValues(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDay = new Date(year, month + 4, 0).getDate();
  const end = new Date(year, month + 3, Math.min(now.getDate(), lastDay));
  return {
    name: `${year}-${month + 1} 赛季`,
    startDate: localDate(now),
    endDate: localDate(end),
    status: "ACTIVE" as const
  };
}
