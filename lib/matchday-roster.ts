import { getInternalTeams, internalTeamLabels, type InternalFormat } from "@/lib/internal-match";

type RosterInput = {
  type: "INTERNAL" | "EXTERNAL";
  internalFormat: InternalFormat;
  assignments?: { playerId: string; teamColor: string }[];
  trialPlayers?: unknown[];
};

// Used both before submitting and inside the write transaction. A player can
// appear in the roster once, even when they play for another team in an event.
export function matchRosterError({ type, internalFormat, assignments, trialPlayers }: RosterInput) {
  if (type === "EXTERNAL" && trialPlayers?.length) return "队外赛不支持试训身份";
  if (!assignments) return;
  const teams = getInternalTeams(internalFormat);
  if (type === "INTERNAL" && !assignments.length) return "队内赛必须先填写当天分队球员，才能创建比赛日并分配名次积分。";
  const allowedTeams = new Set<string>(type === "INTERNAL" ? teams : ["EXTERNAL"]);
  const selected = new Set<string>();
  for (const row of assignments) {
    if (!allowedTeams.has(row.teamColor)) {
      return type === "INTERNAL"
        ? `当前赛制只能使用${teams.map((team) => internalTeamLabels[team]).join("、")}。`
        : "队外赛只能填写出勤名单";
    }
    if (selected.has(row.playerId)) return "同一名球员不能重复分队，请检查各队名单和守门员";
    selected.add(row.playerId);
  }
}
