export type SearchablePlayer = {
  name: string;
  jerseyName?: string | null;
  jerseyNumber?: number | null;
  aliases?: { alias: string }[];
};

function normalizeSearchText(value: string) {
  return value.trim().toLocaleLowerCase("zh-CN");
}

export function matchesPlayerNameOrJersey(player: SearchablePlayer, keyword: string) {
  return [player.name, player.jerseyName, player.jerseyNumber == null ? null : "#" + player.jerseyNumber]
    .some(value => value != null && normalizeSearchText(value).includes(keyword));
}

export function filterPlayersByName<T extends SearchablePlayer>(players: T[], query: string) {
  const keyword = normalizeSearchText(query);
  if (!keyword) return players;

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
  const normalize = (value: string) => normalizeSearchText(value.normalize("NFKC"));
  const keyword = normalize(query);
  if (!keyword) return players;
  const jersey = keyword.match(/^#?\s*(\d+)\s*号?$/);
  const number = jersey ? Number(jersey[1]) : undefined;
  const exactOnly = jersey && (keyword.startsWith("#") || keyword.endsWith("号"));
  const exact: T[] = [];
  const partial: T[] = [];
  for (const player of players) {
    if (number !== undefined && player.jerseyNumber === number) {
      exact.push(player);
    } else if (!exactOnly) {
      const fields = [player.name, player.jerseyName, player.position].map(value => normalize(value ?? ""));
      if (fields.includes(keyword)) exact.push(player);
      else if (fields.some(value => value.includes(keyword)) || String(player.jerseyNumber ?? "").includes(keyword)) {
        partial.push(player);
      }
    }
  }
  return exact.concat(partial);
}
