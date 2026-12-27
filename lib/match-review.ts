import type { ExternalParseResult, InternalParseResult, MatchedPlayer, ParsedGoalEvent, ParseResult } from "@/lib/ai/schemas";

// Historical parses can omit optional sections. Reuse the parser's field
// types while allowing the editor to add the first event, award or bonus.
export type ReviewMatch = Pick<ParseResult, "matchType"> & Partial<
  Pick<InternalParseResult, "games" | "format" | "awards" | "bonusPoints" | "uncertainItems"> &
  Pick<ExternalParseResult, "events">
>;

export function updateAt<T>(rows: T[], index: number, update: (row: T) => T) {
  if (index < 0 || index >= rows.length) return rows;
  const row = update(rows[index]);
  if (row === rows[index]) return rows;
  const next = rows.slice();
  next[index] = row;
  return next;
}

export function changeEvents(
  match: ReviewMatch,
  gameIndex: number | undefined,
  edit: (events: ParsedGoalEvent[]) => ParsedGoalEvent[]
): ReviewMatch {
  if (match.matchType === "external") return { ...match, events: edit(match.events ?? []) };
  if (gameIndex === undefined || !match.games?.[gameIndex]) return match;
  const games = updateAt(match.games, gameIndex, (game) => ({ ...game, events: edit(game.events) }));
  return { ...match, games };
}

export function moveReviewEvent(match: ReviewMatch, from: number, index: number, sectionNo: number): ReviewMatch {
  const games = match.games;
  const event = games?.[from]?.events[index];
  if (!games || !event) return match;
  const target = games.findIndex((game) => game.sectionNo === sectionNo);
  if (target < 0 || target === from) return match;
  const next = games.slice();
  next[from] = { ...games[from], events: games[from].events.filter((_, i) => i !== index) };
  next[target] = { ...games[target], events: [...games[target].events, event] };
  return { ...match, games: next };
}

export function assignPendingTrials(match: ReviewMatch, trials: { id: string; name: string }[]): ReviewMatch {
  if (!match.games?.length || !trials.length) return match;
  const byName = new Map<string, { id: string; name: string }>();
  for (const trial of trials) if (!byName.has(trial.name)) byName.set(trial.name, trial);
  function link(ref: MatchedPlayer) {
    if (ref.playerId || ref.trialPlayerId) return ref;
    const trial = byName.get(ref.rawName.trim());
    return trial ? { ...ref, trialPlayerId: trial.id, matchedName: trial.name } : ref;
  }

  const games = match.games.map((game) => {
    let changed = false;
    const events = game.events.map((event) => {
      const scorer = link(event.scorer);
      const assist = event.assist && link(event.assist);
      if (scorer === event.scorer && assist === event.assist) return event;
      changed = true;
      return { ...event, scorer, assist };
    });
    return changed ? { ...game, events } : game;
  });
  return { ...match, games };
}
