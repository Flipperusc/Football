"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { getRequestErrorMessage, requestJson, type Season } from "@/lib/client-types";

// Hide data from a previous URL immediately, even before the effect for a new filter runs.
export function useAdminQuery<T>(url: string | null, revision = 0) {
  const request = useMemo(() => ({ url, revision }), [url, revision]);
  const [response, setResponse] = useState<{ request: typeof request; data?: T; error?: string }>();

  useEffect(() => {
    if (!request.url) return;
    const controller = new AbortController();
    const { signal } = controller;
    requestJson<T>(request.url, { signal })
      .then((data) => {
        if (!signal.aborted) setResponse({ request, data });
      })
      .catch((error) => {
        if (!signal.aborted) setResponse({ request, error: getRequestErrorMessage(error, "加载失败，请重试") });
      });
    return () => controller.abort();
  }, [request]);

  const loading = !!url && response?.request !== request;
  return {
    loading,
    data: response?.request.url === url ? response.data : undefined,
    // Global counters can remain visible while the filtered list is loading.
    lastData: response?.data,
    error: response?.request === request ? response.error : undefined,
    updateData(update: (current: T) => T) {
      setResponse((current) => current?.request === request && current.data !== undefined
        ? { request, data: update(current.data) }
        : current);
    }
  };
}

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
