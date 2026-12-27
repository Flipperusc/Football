"use client";

import { startTransition, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Spin } from "antd";
import { requestJson, getRequestErrorMessage, type MatchDay, type Player, type Season } from "@/lib/client-types";
import { normalizeInternalFormat, type InternalFormat } from "@/lib/internal-match";
import { replaceAdminFilters } from "./useAdminQuery";

export type EntryData = {
  players: Player[];
  seasons: Season[];
  match: MatchDay | null;
};

type Response = { id: string | null } & ({ data: EntryData } | { error: string });

export function MatchEntryLoader({ type, internalFormat, children }: {
  type: MatchDay["type"];
  internalFormat: InternalFormat;
  children: (data: EntryData, onCreated: (id: string) => void) => ReactNode;
}) {
  const params = useSearchParams();
  const id = params.get("edit");
  const [response, setResponse] = useState<Response>();
  const loaded = response?.id === id;

  useEffect(() => {
    if (loaded) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        if (id !== null && !id.trim()) throw new Error("比赛编号无效，请从控制台重新打开");
        const [players, seasons, match] = await Promise.all([
          requestJson<Player[]>("/api/players?view=roster", { signal }),
          requestJson<Season[]>("/api/seasons?view=options", { signal }),
          id ? requestJson<MatchDay>(`/api/matchdays/${encodeURIComponent(id)}?view=entry`, { signal }) : null
        ]);
        if (signal.aborted) return;
        if (id && match?.id !== id) throw new Error("未找到这场比赛，请从控制台重新打开");
        if (match && match.type !== type) throw new Error("比赛类型与当前录入页面不一致");
        if (match && type === "INTERNAL" && normalizeInternalFormat(match.internalFormat) !== internalFormat) {
          throw new Error("队内赛制与当前录入页面不一致");
        }
        setResponse({ id, data: { players, seasons, match } });
      } catch (error) {
        if (!signal.aborted) setResponse({ id, error: getRequestErrorMessage(error, "加载基础数据失败") });
      }
    }
    void load();
    return () => controller.abort();
  }, [id, loaded, type, internalFormat]);

  if (!loaded) return <Spin className="detail-loading" />;
  if ("error" in response) {
    return <Alert type="error" showIcon message="无法打开比赛录入" description={response.error}
      action={<Button onClick={() => setResponse(undefined)}>重试</Button>} />;
  }
  if (!response.data.seasons.length) {
    return <Alert type="info" showIcon message="请先创建赛季" action={<Button href="/seasons">管理赛季</Button>} />;
  }
  if (!response.data.players.length) {
    return <Alert type="info" showIcon message="请先添加球员" action={<Button href="/players">管理球员</Button>} />;
  }

  // Bind a new record to the open form without reloading its unsaved source
  // text, starting a second request or losing the parser's pending feedback.
  function onCreated(newId: string) {
    startTransition(() => {
      replaceAdminFilters({ edit: newId });
      setResponse((current) => current && { ...current, id: newId });
    });
  }
  return children(response.data, onCreated);
}
