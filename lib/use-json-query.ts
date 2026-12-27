"use client";

import { useEffect, useMemo, useState } from "react";
import { getRequestErrorMessage, requestJson } from "@/lib/client-types";

// Hide data from a previous URL immediately, even before the effect for a new filter runs.
export function useJsonQuery<T>(url: string | null, revision = 0, cache?: RequestCache) {
  const request = useMemo(() => ({ url, revision, cache }), [url, revision, cache]);
  const [response, setResponse] = useState<{ request: typeof request; data?: T; lastData?: T; error?: string; cause?: unknown }>();

  useEffect(() => {
    if (!request.url) return;
    const controller = new AbortController();
    const { signal } = controller;
    requestJson<T>(request.url, { signal, cache: request.cache })
      .then((data) => {
        if (!signal.aborted) setResponse({ request, data });
      })
      .catch((error) => {
        if (signal.aborted) return;
        setResponse((previous) => ({
          request, cause: error, error: getRequestErrorMessage(error, "加载失败，请重试"),
          lastData: previous?.data ?? previous?.lastData
        }));
      });
    return () => controller.abort();
  }, [request]);

  const loading = !!url && response?.request !== request;
  return {
    loading,
    data: response?.request.url === url ? response.data : undefined,
    // Keep the filter options or global counters while another selection loads.
    lastData: response?.data ?? response?.lastData,
    cause: response?.request === request ? response.cause : undefined,
    error: response?.request === request ? response.error : undefined,
    updateData(update: (current: T) => T) {
      setResponse((current) => current?.request === request && current.data !== undefined
        ? { request, data: update(current.data) }
        : current);
    }
  };
}
