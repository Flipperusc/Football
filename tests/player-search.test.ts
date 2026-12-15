import { describe, expect, it } from "vitest";
import { filterPlayersByName } from "@/lib/player-search";

const players = [
  { id: "p1", name: "张三", aliases: [{ alias: "老张" }] },
  { id: "p2", name: "BOBO", aliases: [{ alias: "波波" }] },
  { id: "p3", name: "李四", aliases: [] }
];

describe("filterPlayersByName", () => {
  it("matches a standard name by substring", () => {
    expect(filterPlayersByName(players, "张").map((player) => player.id)).toEqual(["p1"]);
  });

  it("matches a player alias", () => {
    expect(filterPlayersByName(players, "老张").map((player) => player.id)).toEqual(["p1"]);
  });

  it("finds mixed-case shirt lettering and keeps players with the same number distinct", () => {
    const roster = [
      { ...players[0], jerseyNumber: 17, jerseyName: "A.Coach" },
      { ...players[1], jerseyNumber: 17, jerseyName: "" },
      players[2]
    ];
    expect(filterPlayersByName(roster, " a.coach ")).toEqual([roster[0]]);
    expect(filterPlayersByName(roster, "#17")).toEqual(roster.slice(0, 2));
    expect(filterPlayersByName(roster, "17")).toEqual(roster.slice(0, 2));
  });

  it("ignores surrounding whitespace and English case", () => {
    expect(filterPlayersByName(players, "  bOb  ").map((player) => player.id)).toEqual(["p2"]);
  });

  it("returns all players for an empty query", () => {
    expect(filterPlayersByName(players, "   ")).toBe(players);
  });

  it("returns an empty list when no name or alias matches", () => {
    expect(filterPlayersByName(players, "王五")).toEqual([]);
  });
});
