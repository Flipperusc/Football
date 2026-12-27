import { describe, expect, it } from "vitest";
import { matchRosterError } from "@/lib/matchday-roster";
import { nextMatchDayVersion } from "@/lib/server/matchday-version";

describe("entry validation", () => {
  const internal = { type: "INTERNAL", internalFormat: "THREE_TEAM" } as const;
  const external = { ...internal, type: "EXTERNAL" } as const;
  const green = { playerId: "one", teamColor: "GREEN" };
  const red = { playerId: "one", teamColor: "RED" };

  it("keeps a partial edit distinct from clearing the internal roster", () => {
    expect(matchRosterError(internal)).toBeUndefined();
    expect(matchRosterError({ ...internal, assignments: [] })).toContain("队内赛必须");
    expect(matchRosterError({ ...internal, assignments: [red] })).toBeUndefined();
  });

  it("checks team colors and player uniqueness across squads", () => {
    expect(matchRosterError({ ...internal, assignments: [green] })).toContain("当前赛制");
    expect(matchRosterError({ ...internal, internalFormat: "FOUR_TEAM", assignments: [green] })).toBeUndefined();
    expect(matchRosterError({ ...internal, internalFormat: "FOUR_TEAM", assignments: [green, red] })).toContain("重复");
    expect(matchRosterError({ ...internal, assignments: [red, red] })).toContain("重复");
  });

  it("rejects internal colors and trial identities in external attendance", () => {
    expect(matchRosterError({ ...external, assignments: [red] })).toContain("出勤");
    expect(matchRosterError({ ...external, trialPlayers: [{}] })).toContain("试训");
    expect(matchRosterError({ ...external, assignments: [{ ...red, teamColor: "EXTERNAL" }] })).toBeUndefined();
  });

  it("advances the receipt even when two writes share a millisecond or the clock moves back", () => {
    const previous = new Date(Date.now() + 60_000);
    expect(nextMatchDayVersion(previous).getTime()).toBe(previous.getTime() + 1);
  });
});
