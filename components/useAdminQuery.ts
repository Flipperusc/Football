"use client";

import { useSearchParams } from "next/navigation";
import type { Season } from "@/lib/client-types";
import { useJsonQuery as useAdminQuery } from "@/lib/use-json-query";

export { useAdminQuery };

export function replaceAdminFilters(values: Record<string, string | undefined>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", url);
}

export function selectSeasonId(seasons: Season[], requested?: string | null) {
  return seasons.find((season) => season.id === requested)?.id
    ?? seasons.find((season) => season.status === "ACTIVE")?.id
    ?? seasons[0]?.id;
}

export function useAdminSeason(revision: number) {
  const params = useSearchParams();
  const seasons = useAdminQuery<Season[]>("/api/seasons?view=options", revision);
  const seasonId = selectSeasonId(seasons.data ?? [], params.get("seasonId"));
  return {
    params,
    seasonId,
    loading: seasons.loading,
    error: seasons.error,
    options: seasons.data?.map(({ id, name }) => ({ value: id, label: name })),
    onChange: (nextId: string) => replaceAdminFilters({ seasonId: nextId })
  };
}
