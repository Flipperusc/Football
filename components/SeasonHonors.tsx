"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Modal, Spin } from "antd";
import { CalendarCheck2, ChevronDown, Hand, Handshake, Medal, RefreshCw, Shield, Target, Trophy } from "lucide-react";
import { PublicPlayerAvatar } from "@/components/PublicPlayerAvatar";
import { requestJson, type Season } from "@/lib/client-types";
import type { SeasonHonor } from "@/lib/stats/season-honors";

type HonorsResponse = {
  seasons: Pick<Season, "id" | "name" | "startDate" | "endDate">[];
  selectedSeasonId: string | null;
  honors: SeasonHonor[];
};

const icons = { goals: Target, assists: Handshake, attendance: CalendarCheck2, points: Medal, goalkeeper: Hand, defender: Shield };

function Honor({ honor }: { honor: SeasonHonor }) {
  const Icon = icons[honor.key];
  return (
    <section className="season-honor" aria-label={honor.title}>
      <h3>
        <Icon size={19} aria-hidden />{honor.title}
        {honor.winners.length > 1 && <span>并列</span>}
      </h3>
      {honor.winners.length ? (
        <ul>
          {honor.winners.map((winner) => (
            <li key={winner.playerId}>
              <PublicPlayerAvatar player={winner} className="public-mini-avatar" />
              <strong>{winner.name}{winner.jerseyNumber != null && <small>#{winner.jerseyNumber}</small>}</strong>
              <b>{honor.value}<small>{honor.unit}</small></b>
            </li>
          ))}
        </ul>
      ) : <p>暂缺</p>}
      {honor.key === "goalkeeper" && <small>按当前登记位置评选</small>}
    </section>
  );
}

function HonorsContent() {
  const [data, setData] = useState<HonorsResponse>();
  const [requested, setRequested] = useState<string>();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const active = useRef<AbortController | undefined>(undefined);

  async function load(id?: string) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setRequested(id);
    setStatus("loading");
    try {
      const query = id ? "?seasonId=" + encodeURIComponent(id) : "";
      const result = await requestJson<HonorsResponse>("/api/public/honors" + query, {
        signal: controller.signal, cache: "no-store"
      });
      if (controller.signal.aborted) return;
      setData(result);
      setRequested(result.selectedSeasonId ?? undefined);
      setStatus("ready");
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    }
  }

  useEffect(() => {
    void load();
    return () => active.current?.abort();
  }, []);

  const selected = data?.seasons.find((season) => season.id === requested);
  return (
    <>
      <div className="honors-controls">
        {selected && (
          <label>
            <span>{selected.name}</span>
            <small>{selected.startDate.slice(0, 10)} 至 {selected.endDate.slice(0, 10)}</small>
            <ChevronDown size={18} aria-hidden />
            <select aria-label="选择荣誉赛季" value={requested} onChange={(event) => void load(event.target.value)}>
              {data?.seasons.map((season) => (
                <option key={season.id} value={season.id}>
                  {season.name}（{season.startDate.slice(0, 10)} 至 {season.endDate.slice(0, 10)}）
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" disabled={status === "loading"} aria-label="刷新荣誉" onClick={() => void load(requested)}>
          <RefreshCw size={18} />刷新
        </button>
        <p>仅统计本届队内赛，最高成绩相同者并列</p>
      </div>
      {status === "loading" ? (
        <div className="honors-status" role="status"><Spin />正在读取赛季荣誉…</div>
      ) : status === "error" ? (
        <div className="honors-status" role="alert">
          暂时无法获取历届荣誉
          <Button onClick={() => void load(requested)}>重新加载</Button>
        </div>
      ) : !selected ? (
        <div className="honors-status"><Trophy size={32} />还没有已结束的赛季</div>
      ) : (
        <div className="honors-grid" tabIndex={0} aria-label="六项队内荣誉" role="group">
          {data?.honors.map((honor) => <Honor key={honor.key} honor={honor} />)}
        </div>
      )}
    </>
  );
}

export function SeasonHonors({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal title={<><Trophy size={23} aria-hidden />荣誉殿堂</>} className="honors-modal"
      centered width={760} open={open} onCancel={onClose} footer={null} destroyOnClose>
      {open && <HonorsContent />}
    </Modal>
  );
}
