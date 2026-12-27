import { describe, expect, it } from "vitest";
import { filterPlayersByName, searchPublicPlayers } from "@/lib/player-search";

const players = [
  { id: "p1", name: "张三", aliases: [{ alias: "老张" }] },
  { id: "p2", name: "BOBO", aliases: [{ alias: "波波" }] },
  { id: "p3", name: "李四", aliases: [] }
];

describe("searchPublicPlayers", () => {
  const roster = [
    { ...players[0], jerseyNumber: 17, jerseyName: "S.K.", position: " 中场 " },
    { ...players[1], jerseyNumber: 7, jerseyName: "", position: "前锋" },
    { ...players[2], jerseyNumber: 7, position: "门将" },
    { name: "七七", jerseyNumber: 70 }
  ];
  it("prefers exact numbers without hiding teammates or changing the source", () => {
    expect(searchPublicPlayers(roster, " 7 ")).toEqual([roster[1], roster[2], roster[0], roster[3]]);
    for (const query of ["#7", "＃７", "7号", " ０７ 号 ", "# 7"]) {
      expect(searchPublicPlayers(roster, query)).toEqual(roster.slice(1, 3));
    }
    expect(searchPublicPlayers(roster, "#1")).toEqual([]);
    expect(searchPublicPlayers(roster, "")).toBe(roster);
  });
  it("uses positions, public names and case-insensitive shirt prints, never private aliases", () => {
    expect(searchPublicPlayers(roster, "ｓ.ｋ")).toEqual([roster[0]]);
    expect(searchPublicPlayers(roster, "中场")).toEqual([roster[0]]);
    expect(searchPublicPlayers(roster, "老张")).toEqual([]);
    expect(searchPublicPlayers(roster, "bobo")).toEqual([roster[1]]);
  });
});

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

  it("honors explicit shirt numbers without reordering the admin list", () => {
    const roster = [17, 7, 70, 7].map((jerseyNumber, index) => ({ name: String(index), jerseyNumber }));
    expect(filterPlayersByName(roster, "7")).toEqual(roster);
    for (const query of ["#7", "７号", " # 07 "]) {
      expect(filterPlayersByName(roster, query)).toEqual([roster[1], roster[3]]);
    }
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
