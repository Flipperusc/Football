"use client";

import { useMemo, useState } from "react";
import { Button, Empty, Input, Segmented, Select } from "antd";
import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { PublicPlayerAvatar } from "@/components/PublicPlayerAvatar";
import { searchPublicPlayers } from "@/lib/player-search";
import type { Player, PlayerStats } from "@/lib/client-types";

const previewCount = 12;

export function PublicRoster({ players, stats, onOpenPlayer }: {
  players: Player[];
  stats: ReadonlyMap<string, PlayerStats>;
  onOpenPlayer: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [position, setPosition] = useState("all");
  const [mode, setMode] = useState<"active" | "all">("active");
  const [expanded, setExpanded] = useState(false);

  const positions = useMemo(() => Array.from(new Set(
    players.map(player => player.position?.trim()).filter((value): value is string => Boolean(value))
  )).sort((a, b) => a.localeCompare(b, "zh-CN")), [players]);

  const ordered = useMemo(() => {
    function score(player: Player) {
      const row = stats.get(player.id);
      return (row?.internalSeasonPoints ?? 0) + (row?.totalGoals ?? 0);
    }
    return [...players].sort((a, b) => {
      if (a.status !== b.status) return a.status === "ACTIVE" ? -1 : 1;
      return score(b) - score(a) || a.name.localeCompare(b.name, "zh-CN");
    });
  }, [players, stats]);

  const matching = useMemo(() => searchPublicPlayers(ordered, search)
    .filter(player => position === "all" || player.position?.trim() === position), [ordered, position, search]);
  const filtered = mode === "active" ? matching.filter(player => player.status === "ACTIVE") : matching;
  const hasFilters = Boolean(search.trim()) || position !== "all";
  const canExpand = !hasFilters && filtered.length > previewCount;
  const visible = canExpand && !expanded ? filtered.slice(0, previewCount) : filtered;
  const hidden = matching.length - filtered.length;

  function resetFilters() {
    setSearch("");
    setPosition("all");
    setMode("active");
    setExpanded(false);
  }

  return (
    <section className="public-section" id="players">
      <div className="public-section-heading public-roster-heading">
        <div><h2>球员阵容</h2><p>按姓名、印名、号码或位置查找球员，输入 #7 精确查找 7 号。</p></div>
        <span className="public-section-count" role="status">{filtered.length} 名球员</span>
      </div>
      <div className="public-roster-toolbar">
        <Input prefix={<Search size={16} aria-hidden />} allowClear value={search} onChange={event => setSearch(event.target.value)}
          placeholder="搜索姓名、印名、号码或位置" aria-label="搜索球员" />
        <Select value={position} onChange={setPosition} virtual={false} aria-label="按位置筛选球员"
          options={[{ label: "全部位置", value: "all" }, ...positions.map(value => ({ label: value, value }))]} />
        <Segmented<"active" | "all"> value={mode} block aria-label="球员状态" onChange={setMode}
          options={[{ label: "活跃", value: "active" }, { label: "全部", value: "all" }]} />
      </div>

      {visible.length ? (
        <div className="public-roster-grid" id="roster-list">
          {visible.map(player => {
            const row = stats.get(player.id);
            return (
              <button className="public-player-card" key={player.id} type="button" onClick={() => onOpenPlayer(player.id)}>
                <PublicPlayerAvatar player={player} className="public-avatar" showJersey />
                <strong>{player.name}</strong>
                <span>{player.position?.trim() || "球员"}{player.status === "INACTIVE" && " · 停用"}</span>
                <span className="public-player-metrics">
                  <span><b>{row?.internalSeasonPoints ?? 0}</b>积分</span>
                  <span><b>{row?.totalGoals ?? 0}</b>进球</span>
                  <span><b>{row?.totalAssists ?? 0}</b>助攻</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="public-roster-empty">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={!players.length ? "暂无球员名单"
            : hidden ? "仅匹配到 " + hidden + " 名停用球员" : "没有找到符合条件的球员"}>
            {hidden > 0 && <Button type="link" onClick={() => setMode("all")}>显示停用球员</Button>}
            {hasFilters && <Button onClick={resetFilters}>清空筛选</Button>}
          </Empty>
        </div>
      )}

      {canExpand && (
        <Button className="public-roster-more" aria-controls="roster-list" aria-expanded={expanded}
          icon={expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />} onClick={() => setExpanded(value => !value)}>
          {expanded ? "收起阵容" : "查看全部 " + filtered.length + " 名球员"}
        </Button>
      )}
    </section>
  );
}
