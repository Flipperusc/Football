import { describe, expect, it } from "vitest";
import { publicReportLinks, reportHomeHref, type PublicMatchDaySummary } from "@/lib/public-matches";

const game: PublicMatchDaySummary = {
  id: "m1", type: "INTERNAL", internalFormat: "FOUR_TEAM", hasReport: true,
  date: "2026-12-14", goalCount: 6, playerCount: 24, teamResults: []
};

describe("public report links", () => {
  it("only links to internal games with confirmed sections", () => {
    const links = publicReportLinks([
      game,
      { ...game, id: "m2", hasReport: false },
      { ...game, id: "m3", type: "EXTERNAL" }
    ], "s", "internal-goals");
    expect([...links]).toEqual([["m1", "/matchdays/m1/share?season=s&ranking=internal-goals"]]);
    expect(publicReportLinks([game], undefined, "all-goals").get("m1")).toBe("/matchdays/m1/share");
  });

  it("keeps only the season and ranking on return, with a local destination", () => {
    const query = new URLSearchParams({ season: "a&b", ranking: "internal-goalkeepers", player: "ignored", admin: "login_required" });
    expect(reportHomeHref(query)).toBe("/?season=a%26b&ranking=internal-goalkeepers#latest");
    expect(reportHomeHref(new URLSearchParams())).toBe("/");
  });
});
