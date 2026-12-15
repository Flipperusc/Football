"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Alert, Button, Spin, Select, Space, Tag } from "antd";
import { RecordTable } from "@/components/RecordTable";
import type { ColumnsType } from "antd/es/table";
import type { Player, PlayerStats, Season } from "@/lib/client-types";
import { requestJson } from "@/lib/client-types";
import { goalEventMarker, type StoredGoalAttribution } from "@/lib/match-events";
import type { TeamColor } from "@/lib/stats/types";

type PlayerDetail = {
  player: Player;
  stats?: PlayerStats;
  matchRecords: {
    id: string;
    date: string;
    type: "INTERNAL" | "EXTERNAL";
    internalFormat?: "THREE_TEAM" | "FOUR_TEAM";
    parseStatus: string;
    goalEvents: (StoredGoalAttribution & {
      id: string;
      count: number;
      rawText?: string;
      scorerId: string | null;
      assistPlayerId?: string | null;
      internalGame?: { sectionNo: number; teamA: TeamColor; teamB: TeamColor } | null;
    })[];
    playerPoints: {
      totalPoints: number;
      basePoints: number;
      bonusPoints: number;
    }[];
  }[];
};

export default function PlayerDetailPage() {
  const params = useParams<{ id: string }>();
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [seasonId, setSeasonId] = useState<string>();
  const [detail, setDetail] = useState<PlayerDetail>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const latestLoad = useRef(0);

  async function load(nextSeasonId?: string) {
    const requestId = ++latestLoad.current;
    setLoading(true);
    setError(undefined);
    try {
      const seasonRows = seasons.length ? seasons : await requestJson<Season[]>("/api/seasons");
      if (requestId !== latestLoad.current) return;
      if (!seasons.length) setSeasons(seasonRows);
      const id =
        nextSeasonId ??
        seasonId ??
        seasonRows.find((season) => season.status === "ACTIVE")?.id ??
        seasonRows[0]?.id;
      setSeasonId(id);
      if (id) {
        const result = await requestJson<PlayerDetail>(`/api/stats/season/${id}/player/${params.id}`);
        if (requestId === latestLoad.current) setDetail(result);
      } else {
        const player = await requestJson<Player>(`/api/players/${params.id}`);
        if (requestId === latestLoad.current) setDetail({ player, matchRecords: [] });
      }
    } catch (error) {
      if (requestId === latestLoad.current) setError(error instanceof Error ? error.message : "无法获取球员资料");
    } finally {
      if (requestId === latestLoad.current) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    return () => { latestLoad.current += 1; };
  }, [params.id]);

  const columns: ColumnsType<PlayerDetail["matchRecords"][number]> = [
    { title: "日期", dataIndex: "date", render: (value: string) => value.slice(0, 10) },
    {
      title: "类型",
      dataIndex: "type",
      render: (type: string, row) => (
        type === "INTERNAL"
          ? row.internalFormat === "FOUR_TEAM" ? "队内赛（四队）" : "队内赛"
          : "队外赛"
      )
    },
    {
      title: "进球/助攻明细",
      render: (_, row) => row.goalEvents.some((event) => event.kind !== "OWN_GOAL") ? <Space direction="vertical" size={4}>
        {row.goalEvents.filter((event) => event.kind !== "OWN_GOAL").map((event) => {
          const role = event.scorerId === params.id ? "scorer" : "assist";
          return <span key={event.id}>
            {event.internalGame ? `第 ${event.internalGame.sectionNo} 节：` : ""}
            {role === "scorer" ? "进球" : "助攻"} ×{event.count}
            {goalEventMarker(event, event.internalGame, role)}
          </span>;
        })}
      </Space> : "—"
    },
    {
      title: "乌龙球",
      render: (_, row) => {
        const events = row.goalEvents.filter((event) => event.kind === "OWN_GOAL" && event.scorerId === params.id);
        if (!events.length) return "—";
        return <Space direction="vertical" size={4}>
          <span>共 {events.reduce((sum, event) => sum + event.count, 0)} 个</span>
          {events.map((event) => <span key={event.id}>{event.internalGame ? `第 ${event.internalGame.sectionNo} 节：` : ""}乌龙 ×{event.count}{goalEventMarker(event, event.internalGame)}</span>)}
        </Space>;
      }
    },
    {
      title: "积分",
      render: (_, row) => row.playerPoints[0]?.totalPoints ?? "-"
    },
    {
      title: "状态",
      dataIndex: "parseStatus",
      render: (status: string) => <Tag color={status === "CONFIRMED" ? "green" : "default"}>
        {({ CONFIRMED: "已入库", FAILED: "解析失败", PENDING: "待解析", PARSED: "待确认" } as Record<string, string>)[status] ?? status}
      </Tag>
    }
  ];

  const player = detail?.player;
  return (
    <>
      <Link href="/players" className="row-link player-back"><ArrowLeft size={16} />球员管理</Link>
      <div className="page-title">
        <div className="profile-heading">
          {player && <PlayerAvatar player={player} large />}
          <div>
            <h1>{player?.name ?? "球员详情"}</h1>
            {player && (
              <Space wrap>
                <span>{player.jerseyNumber ? player.jerseyNumber + " 号" : "未设号码"}</span>
                {player.jerseyName != null && <span>{player.jerseyName ? "球衣印名　" + player.jerseyName : "背面只印号码"}</span>}
                <span>{player.position || "未设位置"}</span>
                <Tag color={player.status === "ACTIVE" ? "green" : "default"}>{player.status === "ACTIVE" ? "活跃" : "停用"}</Tag>
                <span className="muted">别名　{player.aliases?.map((a) => a.alias).join("、") || "—"}</span>
              </Space>
            )}
          </div>
        </div>
        <Select
          aria-label="赛季" className="season-picker" placeholder="暂无赛季"
          value={seasonId}
          options={seasons.map((season) => ({ label: season.name, value: season.id }))}
          onChange={(value) => void load(value)}
        />
      </div>
      {error ? (
        <Alert type="error" showIcon message={error} action={<Button onClick={() => void load()}>重试</Button>} />
      ) : loading ? <Spin className="detail-loading" /> : (
        <>
          <div className="metric-grid">
            <div className="metric-card">
              <span>总进球</span>
              <strong>{detail?.stats?.totalGoals ?? 0}</strong>
            </div>
            <div className="metric-card">
              <span>总助攻</span>
              <strong>{detail?.stats?.totalAssists ?? 0}</strong>
            </div>
            <div className="metric-card">
              <span>总出勤</span>
              <strong>{detail?.stats?.totalAppearances ?? 0}</strong>
            </div>
            <div className="metric-card">
              <span>队内乌龙球</span>
              <strong>{detail?.stats?.internalOwnGoals ?? 0}</strong>
            </div>
            <div className="metric-card">
              <span>队内积分</span>
              <strong>{detail?.stats?.internalSeasonPoints ?? 0}</strong>
            </div>
          </div>

          <div className="section-panel">
            <div className="panel-heading"><h2>比赛记录</h2><span className="muted">本赛季共 {detail?.matchRecords.length ?? 0} 场</span></div>
            <RecordTable className="player-log"
              locale={{ emptyText: "本赛季暂无比赛记录" }}
              pagination={{ hideOnSinglePage: true }}
              rowKey="id"
              loading={loading}
              columns={columns}
              scroll={{ x: 780 }}
              dataSource={detail?.matchRecords ?? []}
            />
          </div>
        </>
      )}
    </>
  );
}
