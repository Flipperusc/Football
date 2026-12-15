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
