import type { TrialParticipant } from "@/lib/match-events";
import type { ParseResult, ParsedGoalEvent } from "./schemas";
import type { InternalTeam } from "@/lib/match-events";
import { getInternalSchedule, type InternalFormat } from "@/lib/internal-match";
import { isOwnGoalText, parseEventAttribution } from "./event-attribution";

export type ParserPlayer = {
  id: string;
  name: string;
  aliases: { alias: string; aliasType?: string }[];
  trialPlayerId?: string;
};

export type ParserAssignment = {
  teamColor: "RED" | "GREEN" | "BLUE" | "WHITE" | "EXTERNAL";
  playerId: string;
};

const colorMap = {
  RED: "red",
  GREEN: "green",
  BLUE: "blue",
  WHITE: "white",
  EXTERNAL: "external"
} as const;

const chineseNumbers: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6
};

function normalizeName(value: string) {
  return value.replace(/\s+/g, "").trim();
}

function buildNameRecords(players: ParserPlayer[]) {
  return players.flatMap((player) => [
    { player, alias: normalizeName(player.name), type: "name" },
    ...player.aliases.map((entry) => ({
      player,
      alias: normalizeName(entry.alias),
      type: entry.aliasType ?? "alias"
    }))
  ]);
}

function matchPlayer(rawName: string, players: ParserPlayer[]) {
  const normalized = normalizeName(rawName);
  const records = buildNameRecords(players).filter((record) => record.alias.length > 0);
  const exact = records.find((record) => record.alias === normalized);
  if (exact) {
    return {
      rawName,
      playerId: exact.player.trialPlayerId ? null : exact.player.id || null,
      trialPlayerId: exact.player.trialPlayerId,
      matchedName: exact.player.name,
      confidence: exact.type === "name" ? 1 : 0.96,
      candidates: []
    };
  }

  const contains = records.filter((record) => !record.player.trialPlayerId)
    .filter((record) => normalized.includes(record.alias) || record.alias.includes(normalized))
    .slice(0, 3);

  if (contains.length === 1) {
    return {
      rawName,
      playerId: contains[0].player.id,
      matchedName: contains[0].player.name,
      confidence: 0.72,
      candidates: []
    };
  }

  const fuzzy = records.filter((record) => !record.player.trialPlayerId)
    .filter((record) => isOneCharMismatch(normalized, record.alias))
    .slice(0, 3);

  if (fuzzy.length === 1) {
    return {
      rawName,
      playerId: fuzzy[0].player.id,
      matchedName: fuzzy[0].player.name,
      confidence: 0.78,
      candidates: []
    };
  }

  return {
    rawName,
    playerId: null,
    matchedName: null,
    confidence: 0.2,
    candidates: contains.map((record) => ({
      playerId: record.player.id,
      name: record.player.name,
      confidence: 0.5
    }))
  };
}

function mismatchCount(left: string, right: string) {
  const leftChars = Array.from(left);
  const rightChars = Array.from(right);
  if (leftChars.length !== rightChars.length) return Number.POSITIVE_INFINITY;
  return leftChars.reduce((count, char, index) => count + (char === rightChars[index] ? 0 : 1), 0);
}

function isOneCharMismatch(left: string, right: string) {
  return Array.from(left).length >= 2 && mismatchCount(left, right) === 1;
}

function findKnownNames(text: string, players: ParserPlayer[]) {
  const records = buildNameRecords(players)
    .filter((record) => record.alias.length > 0 && text.includes(record.alias))
    .sort((a, b) => b.alias.length - a.alias.length);

  const seen = new Set<string>();
  return records.filter((record) => {
    const key = `${record.player.id}:${record.alias}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function nearestNameBefore(text: string, index: number, players: ParserPlayer[]) {
  const records = findKnownNames(text.slice(0, index), players);
  return records
    .map((record) => ({ record, position: text.lastIndexOf(record.alias, index) }))
    .filter((item) => item.position >= 0)
    .sort((a, b) => b.position - a.position)[0]?.record;
}

function nearestNameAfter(text: string, index: number, players: ParserPlayer[]) {
  const records = findKnownNames(text.slice(index), players);
  return records
    .map((record) => ({ record, position: text.indexOf(record.alias, index) }))
    .filter((item) => item.position >= 0)
    .sort((a, b) => a.position - b.position)[0]?.record;
}

function teamForPlayer(playerId: string | null, assignments: ParserAssignment[]) {
  if (!playerId) return undefined;
  const assignment = assignments.find((entry) => entry.playerId === playerId);
  return assignment ? colorMap[assignment.teamColor] : undefined;
}

function parseSectionNo(line: string, fallback: number) {
  const digit = line.match(/第\s*(\d+)\s*节/);
  if (digit) return Number(digit[1]);
  const zh = line.match(/第\s*([一二三四五六])\s*节/);
  if (zh) return chineseNumbers[zh[1]] ?? fallback;
  return fallback;
}

function parseTeams(line: string, sectionNo: number, format: InternalFormat): [InternalTeam, InternalTeam] {
  const compact = normalizeName(line);
  const scoreIndex = compact.search(/\d/);
  const matchupPrefix = scoreIndex >= 0 ? compact.slice(0, scoreIndex) : compact;
  const colorByText: Record<string, InternalTeam> = {
    红: "red",
    绿: "green",
    蓝: "blue",
    白: "white"
  };
  const teams = Array.from(matchupPrefix.matchAll(/[红绿蓝白]队?/g))
    .map((match) => colorByText[match[0][0]])
    .filter((team): team is InternalTeam => Boolean(team));
  if (teams.length >= 2 && teams[0] !== teams[1]) return [teams[0], teams[1]];
  const schedule = getInternalSchedule(format);
  return [...(schedule[sectionNo - 1] ?? schedule[0])];
}

function parseExplicitScore(line: string) {
  const score = line.match(/(\d+)\s*[:：比-]\s*(\d+)/);
  if (!score) return null;
  return [Number(score[1]), Number(score[2])] as const;
}

function eventNeedsReview(event: ParsedGoalEvent) {
  return (
    event.needsReview ||
    event.scorer.confidence < 0.75 ||
    Boolean(event.assist && event.assist.confidence < 0.75)
  );
}

function parseGoalEvents(
  line: string,
  players: ParserPlayer[],
  assignments: ParserAssignment[],
  teams?: readonly [InternalTeam, InternalTeam]
): { events: ParsedGoalEvent[]; uncertainItems: ParseResult["uncertainItems"] } {
  const events: ParsedGoalEvent[] = [];
  const uncertainItems: ParseResult["uncertainItems"] = [];

  function fragment(start: number, after: number) {
    const nextName = findKnownNames(line.slice(after), players)
      .map((record) => line.indexOf(record.alias, after)).filter((index) => index >= 0);
    let end = nextName.length ? Math.min(...nextName) : line.length;
    const boundary = line.slice(after, end).search(/[，,；;。]/);
    if (boundary >= 0) {
      const position = after + boundary;
      // Keep a beneficiary clause, but never absorb the following player's event.
      const beneficiary = line.slice(position).match(/^[，,；;]\s*[红绿蓝白]队?(?:得分|获益|受益)/);
      end = Math.min(end, position + (beneficiary?.[0].length ?? 0));
    }
    const actions = [...line.slice(start, end).matchAll(/进球|(?:自摆)?乌龙(?:球)?/g)];
    if (actions.length > 1) {
      // A second action starts another event even when its player is unknown and no comma is present.
      end = start + actions[0].index! + actions[0][0].length;
    }
    return line.slice(start, end).replace(/[，,；;\s]+$/, "");
  }
  function attribute(event: ParsedGoalEvent) {
    if (teams) {
      const result = parseEventAttribution({ rawText: event.rawText, ownGoal: event.type === "own_goal",
        rosterTeam: teamForPlayer(event.scorer.playerId, assignments), teamA: teams[0], teamB: teams[1] });
      event.team = result.team;
      event.needsTeamSelection = result.needsTeamSelection;
      event.needsReview = event.needsReview || result.special || result.needsTeamSelection;
      if (result.needsTeamSelection) uncertainItems.push({ rawText: event.rawText, reason: "请确认本次得分队伍；当天分队不会改变", candidates: [event.scorer] });
    }
    return event;
  }

  if (teams) {
    for (const match of line.matchAll(/(?:自摆)?乌龙(?:球)?/g)) {
      const prefix = line.slice(0, match.index ?? 0);
      const previousBoundary = [...prefix.matchAll(/[，,；;。]|进球|助攻|乌龙(?:球)?/g)].at(-1);
      const clauseStart = previousBoundary ? previousBoundary.index! + previousBoundary[0].length : 0;
      const clause = prefix.slice(clauseStart);
      const record = nearestNameBefore(clause, clause.length, players);
      if (!record) {
        uncertainItems.push({ rawText: fragment(clauseStart, (match.index ?? 0) + match[0].length),
          reason: "乌龙球球员未识别，请人工补充事件", candidates: [] });
        continue;
      }
      const scorer = matchPlayer(record.alias, players);
      events.push(attribute({ type: "own_goal", scorer, assist: null, count: 1,
        rawText: fragment(line.lastIndexOf(record.alias, match.index), (match.index ?? 0) + match[0].length),
        confidence: scorer.confidence, needsReview: true }));
    }
  }

  for (const match of line.matchAll(/助攻/g)) {
    const assistRecord = nearestNameBefore(line, match.index ?? 0, players);
    const scorerRecord = nearestNameAfter(line, (match.index ?? 0) + 2, players);
    if (!assistRecord || !scorerRecord) continue;

    const scorerIndex = line.indexOf(scorerRecord.alias, (match.index ?? 0) + 2);
    const rawText = fragment(line.lastIndexOf(assistRecord.alias, match.index), scorerIndex + scorerRecord.alias.length);
    if (teams && isOwnGoalText(rawText)) continue;
    const scorer = matchPlayer(scorerRecord.alias, players);
    const assist = matchPlayer(assistRecord.alias, players);
    const hasDouble = line.slice(match.index ?? 0, (match.index ?? 0) + 18).includes("梅开二度");
    const event: ParsedGoalEvent = {
      type: "goal",
      team: teamForPlayer(scorer.playerId, assignments),
      scorer,
      assist,
      count: hasDouble ? 2 : 1,
      rawText,
      confidence: hasDouble ? 0.68 : 0.86,
      needsReview: hasDouble
    };
    event.needsReview = eventNeedsReview(event);
    events.push(attribute(event));

    if (hasDouble) {
      uncertainItems.push({
        rawText,
        reason: "文本包含梅开二度，无法确认两个进球是否均由同一名球员助攻",
        candidates: [scorer, assist]
      });
    }
  }

  for (const match of line.matchAll(/进球/g)) {
    const scorerRecord = nearestNameBefore(line, match.index ?? 0, players);
    if (!scorerRecord) continue;
    const rawText = fragment(line.lastIndexOf(scorerRecord.alias, match.index), (match.index ?? 0) + 2);
    if (teams && isOwnGoalText(rawText)) continue;
    const alreadyCovered = events.some((event) => event.type === "goal" && event.scorer.rawName === scorerRecord.alias);
    if (alreadyCovered) continue;

    const scorer = matchPlayer(scorerRecord.alias, players);
    const event: ParsedGoalEvent = {
      type: "goal",
      team: teamForPlayer(scorer.playerId, assignments),
      scorer,
      assist: null,
      count: 1,
      rawText,
      confidence: 0.82,
      needsReview: scorer.confidence < 0.75
    };
    events.push(attribute(event));
  }

  return { events, uncertainItems };
}

function countGoalsByTeam(events: ParsedGoalEvent[], team: string) {
  return events
    .filter((event) => event.team === team)
    .reduce((sum, event) => sum + event.count, 0);
}

function parseBonusPoints(line: string, players: ParserPlayer[]) {
  if (!/加\s*(一|1)\s*分?/.test(line)) return [];
  return findKnownNames(line, players)
    .filter((record) => line.indexOf(record.alias) <= line.search(/加\s*(一|1)\s*分?/))
    .slice(-1)
    .map((record) => ({
      player: matchPlayer(record.alias, players),
      points: 1,
      reason: "赛后文本提到加一分",
      rawText: line
    }));
}

function splitKnownPlayers(rawText: string, players: ParserPlayer[]) {
  const text = normalizeName(rawText);
  const records = buildNameRecords(players)
    .filter((record) => record.alias.length > 0)
    .sort((a, b) => b.alias.length - a.alias.length);
  const matched: ReturnType<typeof matchPlayer>[] = [];
  let index = 0;

  while (index < text.length) {
    const record = records.find((candidate) => {
      const segment = text.slice(index, index + candidate.alias.length);
      return segment === candidate.alias || isOneCharMismatch(segment, candidate.alias);
    });

    if (!record) {
      index += 1;
      continue;
    }

    const rawName = text.slice(index, index + record.alias.length);
    const player = matchPlayer(rawName, players);
    if (player.playerId) {
      matched.push(player);
    }
    index += record.alias.length;
  }

  return matched;
}

function parseAwards(line: string, players: ParserPlayer[]) {
  const bestDefender = "\u6700\u4f73\u540e\u536b";
  const index = line.indexOf(bestDefender);
  if (index < 0) return [];

  const rawPlayers = line
    .slice(index + bestDefender.length)
    .replace(/[：:，,、\s]/g, "");

  return [
    {
      name: bestDefender,
      players: splitKnownPlayers(rawPlayers, players),
      points: 0,
      rawText: line
    }
  ];
}

export function localParseMatch(input: {
  rawText: string;
  matchType: "INTERNAL" | "EXTERNAL";
  internalFormat?: InternalFormat;
  players: ParserPlayer[];
  teamAssignments: ParserAssignment[];
  trialPlayers?: TrialParticipant[];
}): ParseResult {
  // These recognition records never become formal Player identities.
  const eventPlayers = [...input.players, ...(input.matchType === "INTERNAL" ? input.trialPlayers ?? [] : []).map((trial) => ({ id: "", trialPlayerId: trial.id, name: trial.name, aliases: [] }))];
  if (input.matchType === "INTERNAL") {
    // Extract only explicit event clauses, not arbitrary narrative text.
    for (const clause of input.rawText.split(/[，,；;。\n]|(?<=进球)/)) {
      const text = clause.trim().replace(/^第[一二三四五六七八九十\d]+节[\s\S]*?\d+\s*[:：]\s*\d+\s*/, "");
      const match = text.match(/^([\p{Script=Han}A-Za-z0-9·]+?)(?:助攻([\p{Script=Han}A-Za-z0-9·]+?))?(?:(?:替|为|代表)[红绿蓝白]队)?(?:进球|自摆乌龙|乌龙球?)/u);
      if (!match) continue;
      for (const rawName of [match[1], match[2]]) {
        const name = rawName?.replace(/(?:临时)?代打$/, "");
        if (!name || eventPlayers.some((p) => p.name === name || p.aliases.some((a) => a.alias === name))) continue;
        // An empty formal id is resolved into a matchday trial after parsing.
        eventPlayers.push({ id: "", name, aliases: [] });
      }
    }
  }
  const lines = input.rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const bonusPoints = lines.flatMap((line) => parseBonusPoints(line, input.players));
  const awards = lines.flatMap((line) => parseAwards(line, input.players));

  if (input.matchType === "EXTERNAL") {
    const parsed = lines.flatMap((line) =>
      parseGoalEvents(line, input.players, input.teamAssignments).events
    );
    return {
      matchType: "external",
      events: parsed,
      awards,
      bonusPoints,
      uncertainItems: parsed
        .filter((event) => event.needsReview)
        .map((event) => ({
          rawText: event.rawText,
          reason: "球员匹配置信度较低，需要人工确认",
          candidates: [event.scorer, ...(event.assist ? [event.assist] : [])]
        }))
    };
  }

  const uncertainItems: ParseResult["uncertainItems"] = [];
  const games = lines
    .filter((line) => /第\s*([一二三四五六\d]+)\s*节/.test(line))
    .map((line, index) => {
      const sectionNo = parseSectionNo(line, index + 1);
      const [teamA, teamB] = parseTeams(line, sectionNo, input.internalFormat ?? "THREE_TEAM");
      const { events, uncertainItems: lineUncertain } = parseGoalEvents(
        line,
        eventPlayers,
        input.teamAssignments,
        [teamA, teamB]
      );
      uncertainItems.push(...lineUncertain);
      const explicitScore = parseExplicitScore(line);
      const scoreA = explicitScore?.[0] ?? countGoalsByTeam(events, teamA);
      const scoreB = explicitScore?.[1] ?? countGoalsByTeam(events, teamB);

      return {
        sectionNo,
        teamA,
        teamB,
        scoreA,
        scoreB,
        events,
        rawText: line
      };
    });

  return {
    matchType: "internal",
    format: input.internalFormat ?? "THREE_TEAM",
    games,
    awards,
    bonusPoints,
    uncertainItems: [
      ...uncertainItems,
      ...games.flatMap((game) =>
        game.events
          .filter((event) => event.needsReview)
          .map((event) => ({
            rawText: event.rawText,
            reason: "球员匹配置信度较低，需要人工确认",
            candidates: [event.scorer, ...(event.assist ? [event.assist] : [])]
          }))
      )
    ]
  };
}
