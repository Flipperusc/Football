export type SearchablePlayer = {
  name: string;
  jerseyName?: string | null;
  jerseyNumber?: number | null;
  aliases?: { alias: string }[];
};

function normalizeSearchText(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase("zh-CN");
}

function jerseyQuery(keyword: string) {
  const jersey = keyword.match(/^#?\s*(\d+)\s*号?$/);
  return {
    number: jersey ? Number(jersey[1]) : undefined,
    exactOnly: !!jersey && (keyword.startsWith("#") || keyword.endsWith("号"))
  };
}

export function matchesPlayerNameOrJersey(player: SearchablePlayer, keyword: string) {
  return [player.name, player.jerseyName, player.jerseyNumber == null ? null : "#" + player.jerseyNumber]
    .some(value => value != null && normalizeSearchText(value).includes(keyword));
}

export function filterPlayersByName<T extends SearchablePlayer>(players: T[], query: string) {
  const keyword = normalizeSearchText(query);
  if (!keyword) return players;

  const { number, exactOnly } = jerseyQuery(keyword);
  if (exactOnly) return players.filter((player) => player.jerseyNumber === number);
  return players.filter((player) =>
    matchesPlayerNameOrJersey(player, keyword) ||
    player.aliases?.some(({ alias }) => normalizeSearchText(alias).includes(keyword))
  );
}

type PublicPlayer = Pick<SearchablePlayer, "name" | "jerseyName" | "jerseyNumber"> & {
  position?: string | null;
};

// Only public fields can match. A bare number keeps substring matches, while #7 or 7号
// explicitly asks for that jersey. Stable groups preserve the roster order and duplicate numbers.
export function searchPublicPlayers<T extends PublicPlayer>(players: T[], query: string) {
  const keyword = normalizeSearchText(query);
  if (!keyword) return players;
  const { number, exactOnly } = jerseyQuery(keyword);
  const exact: T[] = [];
  const partial: T[] = [];
  for (const player of players) {
    if (number !== undefined && player.jerseyNumber === number) {
      exact.push(player);
    } else if (!exactOnly) {
      const fields = [player.name, player.jerseyName, player.position].map(value => normalizeSearchText(value ?? ""));
      if (fields.includes(keyword)) exact.push(player);
      else if (fields.some(value => value.includes(keyword)) || String(player.jerseyNumber ?? "").includes(keyword)) {
        partial.push(player);
      }
    }
  }
  return exact.concat(partial);
}
