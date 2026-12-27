import { describe, expect, it } from "vitest";
import { changeEvents, moveReviewEvent, updateAt, assignPendingTrials, type ReviewMatch } from "@/lib/match-review";
import type { ParsedGoalEvent } from "@/lib/ai/schemas";

const goal: ParsedGoalEvent = {
  type: "goal", team: "red", count: 1, confidence: 1, needsReview: false, rawText: "甲进球",
  scorer: { rawName: "甲", playerId: "a", confidence: 1, candidates: [] }
};
const event: ParsedGoalEvent = { ...goal, scorer: { ...goal.scorer, playerId: null, rawName: " 乙 " } };
const first = { sectionNo: 1, teamA: "red" as const, teamB: "blue" as const, scoreA: 2, scoreB: 0, rawText: "", events: [goal, event] };
const second = { ...first, sectionNo: 2, events: [goal] };
const match: ReviewMatch = { matchType: "internal", games: [first, second], awards: [], bonusPoints: [] };

describe("review edits", () => {
  it("edits an internal event without copying unrelated games, players and awards", () => {
    const next = changeEvents(match, 0, (rows) => updateAt(rows, 0, (row) => ({ ...row, count: 2 })));
    expect(next.games?.[0].events[0].count).toBe(2);
    expect(next.games?.[0].events[0].scorer).toBe(goal.scorer);
    expect(next.games?.[0].events[1]).toBe(event);
    expect(next.games?.[1]).toBe(second);
    expect(next.awards).toBe(match.awards);
    expect(goal.count).toBe(1);
  });

  it("moves only the specified event and ignores missing or unchanged targets", () => {
    const next = moveReviewEvent(match, 0, 1, 2);
    expect(next.games?.[0].events).toEqual([goal]);
    expect(next.games?.[1].events).toEqual([goal, event]);
    expect(first.events).toEqual([goal, event]);
    expect(second.events).toEqual([goal]);
    expect(moveReviewEvent(match, 0, 0, 1)).toBe(match);
    expect(moveReviewEvent(match, 0, 5, 2)).toBe(match);
    expect(moveReviewEvent(match, 0, 0, 3)).toBe(match);
  });

  it("supports external goals, including the first, and refuses an invalid index", () => {
    const external: ReviewMatch = { matchType: "external" };
    const next = changeEvents(external, undefined, (rows) => [...rows, goal]);
    expect(next.events).toEqual([goal]);
    expect(changeEvents(next, undefined, (rows) => rows.slice(1)).events).toEqual([]);
    expect(changeEvents(match, 4, () => [])).toBe(match);
    expect(updateAt(first.events, -1, () => event)).toBe(first.events);
  });

  it("links pending trial names in both roles while keeping formal and already assigned identities", () => {
    const other = { ...event, assist: { ...event.scorer, trialPlayerId: "previous" } };
    const assist = { ...goal, assist: event.scorer };
    const mixed = { ...match, games: [{ ...first, events: [other, assist] }, second] };
    const linked = assignPendingTrials(mixed, [{ id: "b", name: "乙" }, { id: "c", name: "甲" }]);
    expect(linked.games?.[0].events[0].scorer.trialPlayerId).toBe("b");
    expect(linked.games?.[0].events[0].assist?.trialPlayerId).toBe("previous");
    expect(linked.games?.[0].events[1].assist?.trialPlayerId).toBe("b");
    expect(linked.games?.[0].events[1].scorer).toBe(goal.scorer);
    expect(linked.games?.[1]).toBe(second);
    expect(event.scorer.trialPlayerId).toBeUndefined();
  });
});
