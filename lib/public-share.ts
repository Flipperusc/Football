export const PUBLIC_SEASON_ID_LIMIT = 128;

export function linkedSeason(params: Pick<URLSearchParams, "get">) {
  const season = params.get("season")?.trim();
  return season && season.length <= PUBLIC_SEASON_ID_LIMIT ? season : undefined;
}

// Pass a fresh set of parameters for shared links so unrelated URL fields stay on this device.
export function publicSelection(seasonId: string | undefined, ranking: string, playerId?: string, params = new URLSearchParams()) {
  if (seasonId) params.set("season", seasonId);
  else params.delete("season");
  if (ranking !== "all-goals") params.set("ranking", ranking);
  else params.delete("ranking");
  if (playerId) params.set("player", playerId);
  else params.delete("player");
  return params;
}

export async function sharePublicLink(data: { title: string; text: string; url: string }) {
  if (navigator.share) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (error) {
      // Dismissing the share sheet should leave the clipboard untouched.
      if (error instanceof Error && error.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(data.url);
    return "copied";
  } catch {
    return "manual";
  }
}
