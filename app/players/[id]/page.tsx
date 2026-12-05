"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Descriptions, Empty, Select, Space, Table, Tag } from "antd";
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
  const [loading, setLoading] = useState(false);
  const latestLoad = useRef(0);

  async function load(nextSeasonId?: string) {
    const requestId = ++latestLoad.current;
    setLoading(true);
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
      render: (status: string) => <Tag>{status}</Tag>
    }
  ];

  if (!detail && !loading) {
    return (
      <div className="section-panel">
        <Empty description="未找到球员" />
      </div>
    );
  }

  return (
    <>
      <div className="page-title">
        <div>
          <h1>{detail?.player.name ?? "球员详情"}</h1>
          <p>基础信息、本赛季数据、历史比赛记录、进球、助攻和乌龙明细</p>
        </div>
        <Select
          style={{ width: 240 }}
          value={seasonId}
          options={seasons.map((season) => ({ label: season.name, value: season.id }))}
          onChange={(value) => {
            setSeasonId(value);
            void load(value);
          }}
        />
      </div>

      <div className="section-panel">
        <Descriptions bordered column={{ xs: 1, md: 3 }}>
          <Descriptions.Item label="姓名">{detail?.player.name}</Descriptions.Item>
          <Descriptions.Item label="号码">{detail?.player.jerseyNumber ?? "-"}</Descriptions.Item>
          <Descriptions.Item label="位置">{detail?.player.position ?? "-"}</Descriptions.Item>
          <Descriptions.Item label="状态">
            {detail?.player.status === "ACTIVE" ? "活跃" : "停用"}
          </Descriptions.Item>
          <Descriptions.Item label="别名" span={2}>
            <Space wrap>
              {(detail?.player.aliases ?? []).map((alias) => (
                <Tag key={alias.id}>{alias.alias}</Tag>
              ))}
            </Space>
          </Descriptions.Item>
        </Descriptions>
      </div>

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
        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          scroll={{ x: 780 }}
          dataSource={detail?.matchRecords ?? []}
        />
      </div>
    </>
  );
}
