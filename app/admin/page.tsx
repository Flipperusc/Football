"use client";

import { Suspense, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Empty, Select, Spin, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowUpRight, CalendarRange, ClipboardCheck, ClipboardList, Plus, Users, RefreshCw } from "lucide-react";
import { AdminMatchList, resetMatchFilters } from "@/components/AdminMatchList";
import { UpdateClubLogo } from "@/components/ClubIdentity";
import { TeamLogoSettings } from "@/components/TeamLogoSettings";
import { selectSeasonId, useAdminQuery } from "@/components/useAdminQuery";
import type { AdminMatchPage, AdminOverview } from "@/lib/admin-matches";
import type { ScoringLeader, Season } from "@/lib/client-types";

function Scorers({ seasons, revision }: { seasons: Season[]; revision: number }) {
  const [selected, setSelected] = useState<string>();
  const seasonId = selectSeasonId(seasons, selected);
  const query = new URLSearchParams({ seasonId: seasonId ?? "", board: "goals" });
  const stats = useAdminQuery<ScoringLeader[]>(
    seasonId ? `/api/stats/season/${encodeURIComponent(seasonId)}/players?view=leaders` : null, revision
  );
  const columns: ColumnsType<ScoringLeader> = [
    { title: "排名", width: 72, render: (_, __, i) => <span className="rank-number" data-rank={i + 1}>{i + 1}</span> },
    { title: "球员", render: (_, row) => <Link href={`/players/${row.playerId}?${query}`}>{row.name}</Link> },
    { title: "进球", dataIndex: "totalGoals", className: "score-column", align: "right", width: 90 },
    { title: "助攻", dataIndex: "totalAssists", align: "right", width: 90 },
    { title: "出勤", dataIndex: "totalAppearances", align: "right", width: 90 },
    { title: "队内积分", dataIndex: "internalSeasonPoints", align: "right", width: 110 }
  ];

  return (
    <section className="section-panel">
      <div className="panel-heading">
        <h2>赛季射手榜</h2>
        <div className="toolbar">
          <Select className="season-picker" aria-label="射手榜赛季" value={seasonId}
            options={seasons.map((season) => ({ label: season.name, value: season.id }))}
            onChange={setSelected} placeholder="选择赛季" />
          <Link className="row-link" href={seasonId ? `/rankings?${query}` : "/rankings"}>
            查看完整榜单<ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
      {stats.error ? <Alert type="error" showIcon message={stats.error} /> : !seasons.length ? (
        <Empty description="还没有赛季"><Link className="action-link primary" href="/seasons">创建赛季</Link></Empty>
      ) : (
        <Table rowKey="playerId" loading={stats.loading} columns={columns}
          dataSource={stats.data ?? []} scroll={{ x: 600 }} pagination={false} />
      )}
    </section>
  );
}

function Dashboard() {
  const [revision, setRevision] = useState(0);
  const params = useSearchParams();
  const filters = new URLSearchParams();
  for (const key of ["seasonId", "format", "date", "status", "page"]) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }
  const overview = useAdminQuery<AdminOverview>("/api/admin/dashboard", revision);
  const list = useAdminQuery<AdminMatchPage>("/api/admin/matchdays" + (filters.size ? "?" + filters : ""), revision);
  const refresh = () => setRevision((n) => n + 1);
  const updateClubLogo = useContext(UpdateClubLogo);
  const logoUrl = overview.data?.logoUrl;
  const counts = list.lastData?.global;
  useEffect(() => {
    if (logoUrl !== undefined) updateClubLogo(logoUrl);
  }, [logoUrl, updateClubLogo]);

  return (
    <>
      <div className="page-title">
        <h1>控制台</h1>
        <div className="toolbar">
          <Button icon={<RefreshCw size={16} />} onClick={refresh} loading={overview.loading || list.loading}>刷新</Button>
          <Link className="action-link primary" href="/matchdays/internal"><Plus size={17} />录入三队赛</Link>
          <Link className="action-link" href="/matchdays/internal-four"><Plus size={17} />录入四队赛</Link>
          <Link className="action-link" href="/matchdays/external"><Plus size={17} />录入队外赛</Link>
        </div>
      </div>
      {overview.error && <Alert type="error" showIcon message={overview.error} action={<Button onClick={refresh}>重试</Button>} />}
      <div className="metric-grid dashboard-metrics" aria-label="全队概览">
        <Link className="metric-card" href="/players">
          <span><Users size={17} />球员总数</span><strong>{overview.data?.playerCount ?? "—"}</strong>
        </Link>
        <Link className="metric-card" href="/seasons">
          <span><CalendarRange size={17} />赛季总数</span><strong>{overview.data?.seasons.length ?? "—"}</strong>
        </Link>
        <button type="button" className="metric-card" onClick={() => resetMatchFilters()}>
          <span><ClipboardList size={17} />全部比赛日</span><strong>{counts?.ALL ?? "—"}</strong>
        </button>
        <button type="button" className="metric-card" onClick={() => resetMatchFilters(true)}>
          <span><ClipboardCheck size={17} />全队待处理<ArrowUpRight size={14} /></span><strong>{counts?.OPEN ?? "—"}</strong>
        </button>
      </div>
      <AdminMatchList filters={filters} seasons={overview.data?.seasons ?? []}
        data={list.data} loading={list.loading} error={list.error} onRefresh={refresh} />
      {overview.data && <Scorers seasons={overview.data.seasons} revision={revision} />}
      <TeamLogoSettings saved={logoUrl ?? null} disabled={overview.loading || !overview.data}
        onSaved={(url) => overview.updateData((prev) => ({ ...prev, logoUrl: url }))} />
    </>
  );
}

export default function AdminDashboardPage() {
  return <Suspense fallback={<Spin className="detail-loading" />}><Dashboard /></Suspense>;
}
