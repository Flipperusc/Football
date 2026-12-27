"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { Alert, Button, Empty, Grid, Input, Segmented, Select, Spin, Table, Tabs } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ChevronDown, RefreshCw, Search } from "lucide-react";
import { replaceAdminFilters, useAdminQuery, useAdminSeason } from "@/components/useAdminQuery";
import type { PlayerStats } from "@/lib/client-types";
import { filterPlayersByName } from "@/lib/player-search";
import { AVERAGE_RANKING_MIN_APPEARANCES, meetsAverageRankingAttendance } from "@/lib/stats/ranking-eligibility";
import { rankSeasonPlayers, type SeasonRankingKey } from "@/lib/stats/season-rankings";

const tabs = [
  { key: "all", label: "总数据" },
  { key: "goals", label: "射手榜" },
  { key: "assists", label: "助攻榜" },
  { key: "appearances", label: "出勤榜" },
  { key: "internalPoints", label: "队内积分" },
  { key: "goalkeepers", label: "门将榜" },
  { key: "bestDefenders", label: "最佳后卫榜" },
  { key: "goalsPerAppearance", label: "场均" }
] as const satisfies ReadonlyArray<{ key: "all" | SeasonRankingKey; label: string }>;

type Board = "all" | SeasonRankingKey;
const averageOptions = [
  { value: "goalsPerAppearance", label: "场均进球" },
  { value: "pointsPerInternalAppearance", label: "队内场均积分" }
];

type NumericStat = { [K in keyof PlayerStats]-?: PlayerStats[K] extends number ? K : never }[keyof PlayerStats];

function metric(title: string, dataIndex: NumericStat, highlight = false) {
  const rate = dataIndex === "goalsPerAppearance" || dataIndex === "pointsPerInternalAppearance";
  return {
    title, dataIndex, align: "right" as const, className: highlight ? "score-column" : undefined,
    render: (value: number) => rate ? value.toFixed(2) : value
  };
}

function averageColumns(points: boolean): ColumnsType<PlayerStats> {
  const key = points ? "pointsPerInternalAppearance" : "goalsPerAppearance";
  const attendance = points ? "internalAppearances" : "totalAppearances";
  const label = points ? "队内出勤" : "总出勤";
  return [
    {
      ...metric(points ? "场均积分" : "场均进球", key, true),
      render: (value: number, row) => (
        <>{value.toFixed(2)}<small className="board-attendance">{label} {row[attendance]} 场</small></>
      )
    },
    { ...metric(label, attendance), responsive: ["md"] }
  ];
}

const boardMetrics = {
  all: [
    metric("总进球", "totalGoals", true), metric("总助攻", "totalAssists"), metric("总出勤", "totalAppearances"),
    metric("队内进球", "internalGoals"), metric("队内助攻", "internalAssists"), metric("队内乌龙", "internalOwnGoals"),
    metric("队内出勤", "internalAppearances"), metric("队内积分", "internalSeasonPoints"),
    metric("最佳后卫", "bestDefenderAwards"), metric("队外进球", "externalGoals"),
    metric("队外助攻", "externalAssists"), metric("队外出勤", "externalAppearances"),
    metric("场均进球", "goalsPerAppearance"), metric("队内场均积分", "pointsPerInternalAppearance")
  ],
  goals: [metric("总进球", "totalGoals", true)],
  assists: [metric("总助攻", "totalAssists", true)],
  appearances: [metric("总出勤", "totalAppearances", true)],
  internalPoints: [metric("积分", "internalSeasonPoints", true)],
  goalkeepers: [
    metric("队内积分", "internalSeasonPoints", true), metric("队内出勤", "internalAppearances"),
    metric("队内进球", "internalGoals"), metric("队内助攻", "internalAssists"),
    metric("场均积分", "pointsPerInternalAppearance")
  ],
  bestDefenders: [metric("次数", "bestDefenderAwards", true)],
  goalsPerAppearance: averageColumns(false),
  pointsPerInternalAppearance: averageColumns(true)
} satisfies Record<Board, ColumnsType<PlayerStats>>;

function SeasonRankings() {
  const screens = Grid.useBreakpoint();
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const season = useAdminSeason(revision);
  const { seasonId, params } = season;
  const players = useAdminQuery<PlayerStats[]>(
    seasonId ? `/api/stats/season/${encodeURIComponent(seasonId)}/players` : null, revision
  );
  const error = season.error ?? players.error;
  const loading = season.loading || players.loading;
  const requested = params.get("board");
  const board: Board = requested === "pointsPerInternalAppearance"
    ? requested : tabs.find(({ key }) => key === requested)?.key ?? "all";
  const isPointsRate = board === "pointsPerInternalAppearance";
  const isAverage = board === "goalsPerAppearance" || isPointsRate;
  const activeTab = isAverage ? "goalsPerAppearance" : board;
  const rows = useMemo(() => {
    const source = players.data ?? [];
    return board === "all" ? source : rankSeasonPlayers(source, board);
  }, [board, players.data]);
  const ranks = useMemo(() => new Map(rows.map((p, i) => [p.playerId, i + 1])), [rows]);
  const results = filterPlayersByName(rows, query);
  // Keep the same fields, order and number formatting on both layouts.
  const compact = screens.lg === false && (board === "all" || board === "goalkeepers") ? board : null;
  const visibleCount = board === "all" ? 3 : 1;
  const extra = compact ? boardMetrics[compact].slice(visibleCount) : [];
  const metrics = compact ? boardMetrics[compact].slice(0, visibleCount).map((field) => ({
    ...field, width: compact === "all" ? "18%" : "26%"
  })) : boardMetrics[board];
  const detailQuery = new URLSearchParams({ from: "rankings", seasonId: seasonId ?? "", board });
  const columns: ColumnsType<PlayerStats> = [
    {
      title: "球员", dataIndex: "name", fixed: board === "all" && !compact ? "left" : undefined,
      width: board === "all" && !compact ? 148 : undefined,
      render: (_, row) => (
        <Link className="board-player" href={`/players/${row.playerId}?${detailQuery}`}>
          {row.jerseyNumber != null && <span>#{row.jerseyNumber}</span>}{row.name}
        </Link>
      )
    },
    ...metrics
  ];
  if (board !== "all") {
    columns.unshift({
      title: "排名", width: compact ? 44 : 62,
      render: (_, row) => {
        const rank = ranks.get(row.playerId);
        return <span className="rank-number" data-rank={rank}>{rank}</span>;
      }
    });
  }
  if (compact) columns.push(Table.EXPAND_COLUMN);

  function changeBoard(value: string) {
    setPage(1);
    replaceAdminFilters({ board: value === "all" ? undefined : value });
  }
  const refresh = () => setRevision((n) => n + 1);
  const scope = isPointsRate ? "队内出勤" : "总出勤";
  const minWidth = board === "all" ? 1560 : board === "goalkeepers" ? 760 : undefined;
  let empty = board === "goalkeepers" ? "暂无位置为门将的球员" : "暂无球员";
  if (query.trim()) empty = "本榜没有匹配的球员";
  else if (isAverage && !rows.length) {
    const eligible = players.data?.some((row) => meetsAverageRankingAttendance(row, isPointsRate ? "internal" : "all"));
    empty = eligible ? "达标球员的场均值均未超过 0" : `暂无球员达到 ${AVERAGE_RANKING_MIN_APPEARANCES} 场出勤门槛`;
  }

  return (
    <>
      <div className="page-title">
        <h1>赛季榜单</h1>
        <div className="toolbar">
          <Select className="season-picker" aria-label="赛季" placeholder="选择赛季" value={seasonId}
            options={season.options} loading={season.loading}
            onChange={(value) => { setPage(1); season.onChange(value); }} />
          <Button icon={<RefreshCw size={16} />} onClick={refresh} loading={loading}>刷新</Button>
        </div>
      </div>
      <section className="section-panel rankings-panel">
        {error ? (
          <Alert type="error" showIcon message={error} action={<Button onClick={refresh}>重试</Button>} />
        ) : !seasonId && !loading ? (
          <Empty description="还没有赛季"><Link className="action-link" href="/seasons">创建赛季</Link></Empty>
        ) : (
          <Tabs activeKey={activeTab} onChange={changeBoard} destroyInactiveTabPane items={tabs.map((tab) => ({
            ...tab,
            children: tab.key === activeTab && (
              <>
                <div className="board-tools">
                  <Input allowClear aria-label="榜单内搜索" prefix={<Search size={16} />}
                    placeholder="姓名或号码，如 #7" value={query}
                    onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
                  <span className="muted" role="status">
                    {loading ? "加载中…" : query.trim() ? `找到 ${results.length} / ${rows.length} 人` : `共 ${rows.length} 人`}
                  </span>
                  {isAverage && <Segmented value={board} options={averageOptions} onChange={changeBoard} />}
                </div>
                {isAverage && <p className="board-rule muted">
                  {scope}至少 {AVERAGE_RANKING_MIN_APPEARANCES} 场，按{isPointsRate ? "队内场均积分" : "场均进球"}从高到低排列，仅显示正值。
                </p>}
                <Table<PlayerStats> key={board} rowKey="playerId" loading={loading} columns={columns}
                  className={compact ? "compact-ranking" : undefined}
                  tableLayout={compact ? "fixed" : undefined}
                  expandable={!compact ? undefined : {
                    columnWidth: 40, columnTitle: "详情",
                    expandIcon: ({ expanded, onExpand, record }) => (
                      <button type="button" className="board-expand" aria-expanded={expanded}
                        aria-label={`${expanded ? "收起" : "展开"}${record.name}的更多数据`}
                        onClick={(event) => onExpand(record, event)}>
                        <ChevronDown aria-hidden size={17} />
                      </button>
                    ),
                    expandedRowRender: (row) => (
                      <dl className="board-breakdown" aria-label={row.name + "的更多数据"}>
                        {extra.map(({ title, dataIndex, render }) => (
                          <div key={dataIndex}><dt>{title}</dt><dd>{render(row[dataIndex])}</dd></div>
                        ))}
                      </dl>
                    )
                  }}
                  dataSource={results} locale={{ emptyText: loading ? "加载中…" : empty }}
                  scroll={!compact && minWidth ? { x: minWidth } : undefined} pagination={{
                    current: Math.min(page, Math.ceil(results.length / 10) || 1), onChange: setPage,
                    pageSize: 10, hideOnSinglePage: true, showSizeChanger: false
                  }} />
              </>
            )
          }))} />
        )}
      </section>
    </>
  );
}

export default function RankingsPage() {
  return <Suspense fallback={<Spin className="detail-loading" />}><SeasonRankings /></Suspense>;
}
