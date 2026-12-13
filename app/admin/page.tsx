"use client";

import { useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Alert, App, Button, Empty, Popconfirm, Select, Space, Table, Tag, Upload } from "antd";
import { ArrowUpRight, CalendarRange, CheckCheck, ClipboardList, ImagePlus, Pencil, Plus, Users, RefreshCw, Save, Trash2 } from "lucide-react";
import { UpdateClubLogo } from "@/components/ClubIdentity";
import { RecordTable } from "@/components/RecordTable";
import type { ColumnsType } from "antd/es/table";
import type { MatchDay, Player, PlayerStats, Season, TeamSetting } from "@/lib/client-types";
import { requestJson } from "@/lib/client-types";
import { getDisplayImageUrl, normalizeImageUrl } from "@/lib/image-url";
import { getInternalEntryPath, getInternalMatchLabel, normalizeInternalFormat } from "@/lib/internal-match";

function TeamLogoUpload({
  value,
  onChange
}: {
  value?: string;
  onChange?: (value?: string) => void;
}) {
  const { message } = App.useApp();
  const previewUrl = getDisplayImageUrl(value);

  return (
    <div className="team-logo-upload-field">
      <Upload.Dragger
        accept="image/jpeg,image/png,image/webp"
        customRequest={(options) => {
          const uploadFile = options.file;
          if (!(uploadFile instanceof File)) {
            options.onError?.(new Error("请选择本地图片文件"));
            return;
          }

          const body = new FormData();
          body.append("file", uploadFile);

          fetch("/api/uploads/team-logo", { method: "POST", body })
            .then(async (response) => {
              if (!response.ok) {
                const payload = (await response.json().catch(() => null)) as { message?: string } | null;
                throw new Error(payload?.message ?? "球队 Logo 上传失败");
              }
              return response.json() as Promise<{ url: string }>;
            })
            .then((payload) => {
              onChange?.(normalizeImageUrl(payload.url));
              options.onSuccess?.(payload);
            })
            .catch((error) => {
              options.onError?.(error instanceof Error ? error : new Error("球队 Logo 上传失败"));
            });
        }}
        onChange={({ file }) => {
          if (file.status === "error") message.error(file.error?.message ?? "球队 Logo 上传失败");
        }}
        maxCount={1}
        showUploadList={false}
      >
        <div className="team-logo-upload-content">
          {previewUrl ? (
            <img src={previewUrl} alt="球队 Logo 预览" />
          ) : (
            <span className="team-logo-upload-placeholder"><ImagePlus size={30} /></span>
          )}
          <div>
            <strong>点击上传或拖入球队 Logo</strong>
            <span>建议使用正方形图片，支持 JPG、PNG、WEBP，最大 4MB</span>
          </div>
        </div>
      </Upload.Dragger>
      {value ? (
        <Button size="small" onClick={() => onChange?.(undefined)}>移除 Logo</Button>
      ) : null}
    </div>
  );
}

export default function AdminDashboardPage() {
  const { message } = App.useApp();
  const [players, setPlayers] = useState<Player[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [matchDays, setMatchDays] = useState<MatchDay[]>([]);
  const [deletingMatchDayId, setDeletingMatchDayId] = useState<string>();
  const [stats, setStats] = useState<PlayerStats[]>([]);
  const [seasonId, setSeasonId] = useState<string>();
  const updateClubLogo = useContext(UpdateClubLogo);
  const [logoDraft, setLogoDraft] = useState<string>();
  const [logoSaving, setLogoSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState<string>();

  async function load(nextSeasonId?: string) {
    setLoading(true);
    try {
      setLoadError(undefined);
      const [playerRows, seasonRows, matchRows, settings] = await Promise.all([
        requestJson<Player[]>("/api/players"),
        requestJson<Season[]>("/api/seasons"),
        requestJson<MatchDay[]>("/api/matchdays"),
        requestJson<TeamSetting>("/api/team-settings")
      ]);
      setPlayers(playerRows);
      setSeasons(seasonRows);
      setMatchDays(matchRows);
      setLogoDraft(settings.logoUrl ?? undefined);
      updateClubLogo(settings.logoUrl ?? null);
      const active =
        nextSeasonId ??
        seasonId ??
        seasonRows.find((season) => season.status === "ACTIVE")?.id ??
        seasonRows[0]?.id;
      setSeasonId(active);
      setRefresh((n) => n + 1);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "加载控制台数据失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    setStats([]);
    setStatsError(undefined);
    if (!seasonId) return;
    let current = true;
    setStatsLoading(true);
    requestJson<PlayerStats[]>(`/api/stats/season/${seasonId}/players`)
      .then((rows) => { if (current) setStats(rows); })
      .catch((error) => { if (current) setStatsError(error.message); })
      .finally(() => { if (current) setStatsLoading(false); });
    return () => { current = false; };
  }, [seasonId, refresh]);

  async function saveTeamLogo() {
    setLogoSaving(true);
    try {
      const settings = await requestJson<TeamSetting>("/api/team-settings", {
        method: "PATCH",
        body: JSON.stringify({ logoUrl: normalizeImageUrl(logoDraft) || null })
      });
      setLogoDraft(settings.logoUrl ?? undefined);
      updateClubLogo(settings.logoUrl ?? null);
      message.success("球队 Logo 已保存并同步到首页");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "球队 Logo 保存失败");
    } finally {
      setLogoSaving(false);
    }
  }

  async function deleteMatchDay(matchDay: MatchDay) {
    setDeletingMatchDayId(matchDay.id);
    try {
      await requestJson<{ ok: true }>(`/api/matchdays/${matchDay.id}`, {
        method: "DELETE"
      });
      message.success(`${matchDay.date.slice(0, 10)} 的${matchDay.type === "INTERNAL" ? getInternalMatchLabel(normalizeInternalFormat(matchDay.internalFormat)) : "队外赛"}录入已删除`);
      await load(seasonId);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "删除比赛录入失败");
    } finally {
      setDeletingMatchDayId(undefined);
    }
  }

  const confirmedMatchDays = useMemo(
    () => matchDays.filter((matchDay) => matchDay.parseStatus === "CONFIRMED").length,
    [matchDays]
  );

  const topScorers = [...stats].sort((a, b) => b.totalGoals - a.totalGoals).slice(0, 8);
  const columns: ColumnsType<PlayerStats> = [
    { title: "排名", width: 72, render: (_, __, i) => <span className="rank-number" data-rank={i + 1}>{i + 1}</span> },
    { title: "球员", render: (_, row) => <Link href={`/players/${row.playerId}`}>{row.name}</Link> },
    { title: "进球", dataIndex: "totalGoals", className: "score-column", align: "right", width: 90 },
    { title: "助攻", dataIndex: "totalAssists", align: "right", width: 90 },
    { title: "出勤", dataIndex: "totalAppearances", align: "right", width: 90 },
    { title: "队内积分", dataIndex: "internalSeasonPoints", align: "right", width: 110 }
  ];


  const matchDayColumns: ColumnsType<MatchDay> = [
    {
      title: "比赛日期",
      dataIndex: "date",
      width: 130,
      render: (date: string) => date.slice(0, 10)
    },
    {
      title: "赛季",
      width: 180,
      render: (_, matchDay) => matchDay.season?.name ?? "-"
    },
    {
      title: "类型",
      width: 130,
      render: (_, matchDay) => (
        <Tag color={matchDay.type === "INTERNAL" ? "blue" : "cyan"}>
          {matchDay.type === "INTERNAL" ? getInternalMatchLabel(normalizeInternalFormat(matchDay.internalFormat)) : "队外赛"}
        </Tag>
      )
    },
    {
      title: "状态",
      width: 110,
      render: (_, matchDay) => {
        const statusMap = {
          PENDING: { label: "待解析", color: "default" },
          PARSED: { label: "待确认", color: "gold" },
          CONFIRMED: { label: "已入库", color: "green" },
          FAILED: { label: "解析失败", color: "red" }
        } as const;
        const status = statusMap[matchDay.parseStatus];
        return <Tag color={status.color}>{status.label}</Tag>;
      }
    },
    {
      title: "操作",
      width: 170,
      render: (_, matchDay) => (
        <Space size={12}>
          <Link className="row-link"
            href={
              matchDay.parseStatus === "PARSED" || matchDay.parseStatus === "CONFIRMED"
                ? `/matchdays/${matchDay.id}/confirm`
                : `${matchDay.type === "INTERNAL" ? getInternalEntryPath(normalizeInternalFormat(matchDay.internalFormat)) : "/matchdays/external"}?edit=${matchDay.id}`
            }
          >
            <Pencil size={15} />修改
          </Link>
          <Popconfirm
            title={`确定删除 ${matchDay.date.slice(0, 10)} 的${matchDay.type === "INTERNAL" ? getInternalMatchLabel(normalizeInternalFormat(matchDay.internalFormat)) : "队外赛"}录入吗？`}
            description="该场的比分、进球、助攻、出勤、积分、奖项和解析记录将一并删除，且无法恢复。"
            okText="确认删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => deleteMatchDay(matchDay)}
          >
            <Button danger type="text" size="small" icon={<Trash2 size={15} />} loading={deletingMatchDayId === matchDay.id}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      )
    }
  ];
  return (
    <>
      <div className="page-title">
        <h1>控制台</h1>
        <div className="toolbar">
          <Button icon={<RefreshCw size={16} />} onClick={() => load()} loading={loading}>刷新</Button>
          <Link className="action-link primary" href="/matchdays/internal"><Plus size={17} />录入三队赛</Link>
          <Link className="action-link" href="/matchdays/internal-four"><Plus size={17} />录入四队赛</Link>
          <Link className="action-link" href="/matchdays/external"><Plus size={17} />录入队外赛</Link>
        </div>
      </div>
      {loadError && <Alert type="error" showIcon message={loadError} />}
      <div className="metric-grid dashboard-metrics" aria-label="全队概览">
        {[
          { label: "球员总数", value: players.length, Icon: Users },
          { label: "赛季总数", value: seasons.length, Icon: CalendarRange },
          { label: "全部比赛日", value: matchDays.length, Icon: ClipboardList },
          { label: "已确认", value: confirmedMatchDays, Icon: CheckCheck }
        ].map(({ label, value, Icon }) => (
          <div className="metric-card" key={label}>
            <span><Icon size={17} />{label}</span>
            <strong>{loading || loadError ? "—" : value}</strong>
          </div>
        ))}
      </div>

      <section className="section-panel">
        <div className="panel-heading">
          <h2>比赛录入管理</h2>
          <span className="muted">删除录入后，榜单将按剩余比赛重新计算</span>
        </div>
        <RecordTable
          rowKey="id" className="matches-list"
          loading={loading}
          columns={matchDayColumns}
          dataSource={matchDays}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          scroll={{ x: 720 }}
          locale={{ emptyText: loadError ? "比赛加载失败" : "暂无比赛录入" }}
        />
      </section>

      <section className="section-panel">
        <div className="panel-heading">
          <h2>赛季射手榜</h2>
          <div className="toolbar">
            <Select className="season-picker" aria-label="射手榜赛季" value={seasonId}
              options={seasons.map((season) => ({ label: season.name, value: season.id }))}
              onChange={setSeasonId} placeholder="选择赛季" />
            <Link className="row-link" href={seasonId ? "/rankings?seasonId=" + seasonId : "/rankings"}>
              查看完整榜单<ArrowUpRight size={16} />
            </Link>
          </div>
        </div>
        {statsError ? <Alert type="error" showIcon message={statsError} /> :
          !loading && !loadError && !seasons.length ? (
            <Empty description="还没有赛季"><Link className="action-link primary" href="/seasons">创建赛季</Link></Empty>
          ) : (
            <Table rowKey="playerId" loading={loading || statsLoading} columns={columns}
              dataSource={topScorers} scroll={{ x: 600 }} pagination={false} />
          )}
      </section>

      <section className="section-panel team-brand-settings-panel">
        <div>
          <h2>球队 Logo</h2>
          <p className="muted">保存后会同步显示在球队首页和顶部导航。</p>
          <Button type="primary" icon={<Save size={16} />} disabled={loading || !!loadError} loading={logoSaving} onClick={saveTeamLogo}>
            保存 Logo
          </Button>
        </div>
        <TeamLogoUpload value={logoDraft} onChange={setLogoDraft} />
      </section>
    </>
  );
}
