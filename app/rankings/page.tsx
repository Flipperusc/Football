"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Alert, Button, Empty, Select, Table, Tabs } from "antd";
import type { ColumnsType } from "antd/es/table";
import { RefreshCw } from "lucide-react";
import type { PlayerStats, Season } from "@/lib/client-types";
import { requestJson } from "@/lib/client-types";
import { AVERAGE_RANKING_MIN_APPEARANCES } from "@/lib/stats/ranking-eligibility";

type RankingPayload = {
  goals: PlayerStats[];
  assists: PlayerStats[];
  appearances: PlayerStats[];
  internalPoints: PlayerStats[];
  goalkeepers: PlayerStats[];
  bestDefenders: PlayerStats[];
  goalsPerAppearance: PlayerStats[];
  pointsPerInternalAppearance: PlayerStats[];
};

const playerColumn: ColumnsType<PlayerStats>[number] = {
  title: "球员", dataIndex: "name",
  render: (_, row) => <Link href={`/players/${row.playerId}`}>{row.name}</Link>
};

function metric(title: string, dataIndex: keyof PlayerStats, highlight = false): ColumnsType<PlayerStats>[number] {
  const rate = dataIndex === "goalsPerAppearance" || dataIndex === "pointsPerInternalAppearance";
  return {
    title, dataIndex, align: "right", className: highlight ? "score-column" : undefined,
    render: (value: number) => rate ? value.toFixed(2) : value
  };
}

const baseColumns: ColumnsType<PlayerStats> = [
  { ...playerColumn, fixed: "left", width: 130 },
  metric("总进球", "totalGoals", true), metric("总助攻", "totalAssists"), metric("总出勤", "totalAppearances"),
  metric("队内进球", "internalGoals"), metric("队内助攻", "internalAssists"),
  metric("队内出勤", "internalAppearances"), metric("队内积分", "internalSeasonPoints"),
  metric("最佳后卫", "bestDefenderAwards"), metric("队外进球", "externalGoals"),
  metric("队外助攻", "externalAssists"), metric("队外出勤", "externalAppearances"),
  metric("场均进球", "goalsPerAppearance"), metric("场均积分", "pointsPerInternalAppearance")
];

function rankedColumns(rows: PlayerStats[], ...metrics: ColumnsType<PlayerStats>): ColumnsType<PlayerStats> {
  const ranks = new Map(rows.map((player, index) => [player.playerId, index + 1]));
  return [
    { title: "排名", width: 72, render: (_, row) => {
      const rank = ranks.get(row.playerId);
      return <span className="rank-number" data-rank={rank}>{rank}</span>;
    } },
    playerColumn, ...metrics
  ];
}

export default function RankingsPage() {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [seasonId, setSeasonId] = useState<string>();
  const [rankings, setRankings] = useState<RankingPayload>();
  const [players, setPlayers] = useState<PlayerStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const latestLoad = useRef(0);

  async function load(nextSeasonId?: string) {
    const current = ++latestLoad.current;
    setLoading(true);
    setError(undefined);
    setRankings(undefined);
    setPlayers([]);
    try {
      const seasonRows = seasons.length ? seasons : await requestJson<Season[]>("/api/seasons");
      if (current !== latestLoad.current) return;
      if (!seasons.length) setSeasons(seasonRows);
      const id =
        nextSeasonId ??
        seasonId ??
        (typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("seasonId") ?? undefined
          : undefined) ??
        seasonRows.find((season) => season.status === "ACTIVE")?.id ??
        seasonRows[0]?.id;
      setSeasonId(id);
      if (id) {
        const [rankingRows, playerRows] = await Promise.all([
          requestJson<RankingPayload>(`/api/stats/season/${id}/rankings`),
          requestJson<PlayerStats[]>(`/api/stats/season/${id}/players`)
        ]);
        if (current !== latestLoad.current) return;
        setRankings(rankingRows);
        setPlayers(playerRows);
      }
    } catch (error) {
      if (current === latestLoad.current) setError(error instanceof Error ? error.message : "榜单加载失败");
    } finally {
      if (current === latestLoad.current) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function leaderboard(
    key: keyof RankingPayload, label: string, columns: ColumnsType<PlayerStats>, minWidth = 320,
    emptyText = "暂无上榜球员"
  ) {
    const rows = rankings?.[key] ?? [];
    return {
      key, label,
      children: <Table rowKey="playerId" loading={loading} columns={rankedColumns(rows, ...columns)}
        dataSource={rows} locale={{ emptyText }} scroll={{ x: minWidth }} pagination={{ hideOnSinglePage: true }} />
    };
  }

  return (
    <>
      <div className="page-title">
        <h1>赛季榜单</h1>
        <div className="toolbar">
          <Select className="season-picker" aria-label="赛季" placeholder="选择赛季" value={seasonId}
            options={seasons.map((season) => ({ label: season.name, value: season.id }))}
            onChange={(value) => void load(value)} />
          <Button icon={<RefreshCw size={16} />} onClick={() => load()} loading={loading}>刷新</Button>
        </div>
      </div>
      <section className="section-panel rankings-panel">
        {error ? <Alert type="error" showIcon message={error} /> : !seasonId && !loading ? (
          <Empty description="还没有赛季"><Link className="action-link" href="/seasons">创建赛季</Link></Empty>
        ) : (
          <Tabs items={[
            {
              key: "all", label: "总数据",
              children: <Table rowKey="playerId" loading={loading} columns={baseColumns}
                dataSource={players} scroll={{ x: 1420 }} pagination={{ hideOnSinglePage: true }} />
            },
            leaderboard("goals", "射手榜", [metric("总进球", "totalGoals", true)]),
            leaderboard("assists", "助攻榜", [metric("总助攻", "totalAssists", true)]),
            leaderboard("appearances", "出勤榜", [metric("总出勤", "totalAppearances", true)]),
            leaderboard("internalPoints", "队内积分", [metric("积分", "internalSeasonPoints", true)]),
            leaderboard("goalkeepers", "门将榜", [
              metric("队内积分", "internalSeasonPoints", true), metric("队内出勤", "internalAppearances"),
              metric("队内进球", "internalGoals"), metric("队内助攻", "internalAssists"),
              metric("场均积分", "pointsPerInternalAppearance")
            ], 760, "暂无位置为门将的球员"),
            leaderboard("bestDefenders", "最佳后卫榜", [metric("次数", "bestDefenderAwards", true)]),
            leaderboard("goalsPerAppearance", "场均", [
              metric("场均进球", "goalsPerAppearance", true), metric("场均积分", "pointsPerInternalAppearance")
            ], 440, `暂无球员达到 ${AVERAGE_RANKING_MIN_APPEARANCES} 场出勤门槛`)
          ]} />
        )}
      </section>
    </>
  );
}
