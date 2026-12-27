"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Alert, App, Button, Input, Popconfirm, Select, Space, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Users, Plus, Search, SlidersHorizontal, Trash2, UserPlus, X } from "lucide-react";
import { RecordTable } from "@/components/RecordTable";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerBulkImport } from "@/components/PlayerBulkImport";
import { PlayerEditor } from "@/components/PlayerEditor";
import { PlayerAdjustmentModal } from "@/components/PlayerAdjustmentModal";
import { useAdminQuery } from "@/components/useAdminQuery";
import { ApiRequestError, getRequestErrorMessage, requestJson, type Player } from "@/lib/client-types";
import { filterPlayersByName } from "@/lib/player-search";
import type { ImportReceipt } from "@/lib/player-import-preview";

type Alias = NonNullable<Player["aliases"]>[number];

export default function PlayersPage() {
  const { message } = App.useApp();
  const [revision, setRevision] = useState(0);
  const roster = useAdminQuery<Player[]>("/api/players", revision);
  const [importing, setImporting] = useState(false);
  const [receipt, setReceipt] = useState<ImportReceipt>();
  const [editing, setEditing] = useState<Player | "new" | null>(null);
  const [adjusting, setAdjusting] = useState<Player | null>(null);
  const [playerSearch, setPlayerSearch] = useState("");
  const [status, setStatus] = useState("");
  const [position, setPosition] = useState("");
  const [page, setPage] = useState(1);
  const [aliasInputs, setAliasInputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const refresh = () => setRevision((n) => n + 1);
  const positions = useMemo(() => {
    const names = new Set(roster.data?.map((player) => player.position?.trim()).filter((x): x is string => !!x));
    return [...names].sort((a, b) => a.localeCompare(b, "zh-CN")).map((value) => ({ label: value, value }));
  }, [roster.data]);
  const filteredPlayers = useMemo(() =>
    filterPlayersByName(roster.data ?? [], playerSearch).filter((player) =>
      (!status || player.status === status) && (!position || player.position?.trim() === position)
    ), [playerSearch, status, position, roster.data]);
  const filtered = !!(playerSearch.trim() || status || position);

  function updatePlayer(id: string, update: (previous: Player) => Player) {
    roster.updateData((rows) => rows.map((row) => row.id === id ? update(row) : row));
  }

  function saved(player: Player) {
    if (editing && editing !== "new" && editing.name === player.name) updatePlayer(player.id, () => player);
    else refresh(); // Let the database order new or renamed players consistently.
    setEditing(null);
  }

  async function addAlias(playerId: string) {
    const alias = aliasInputs[playerId]?.trim();
    if (!alias || busy || roster.loading) return;
    setBusy(playerId);
    try {
      const added = await requestJson<Alias>(`/api/players/${playerId}/aliases`, {
        method: "POST", body: JSON.stringify({ alias, aliasType: "MANUAL" })
      });
      updatePlayer(playerId, (row) => ({ ...row, aliases: [...(row.aliases ?? []), added] }));
      setAliasInputs((current) => ({ ...current, [playerId]: "" }));
      message.success("已保存别名");
    } catch (error) {
      message.error(getRequestErrorMessage(error, "保存球员别名失败"));
    } finally {
      setBusy(undefined);
    }
  }

  async function deletePlayer(player: Player) {
    if (busy || roster.loading) return;
    setBusy(player.id);
    try {
      const version = player.updatedAt ? "?version=" + encodeURIComponent(player.updatedAt) : "";
      await requestJson(`/api/players/${player.id}${version}`, { method: "DELETE" });
      roster.updateData((rows) => rows.filter((row) => row.id !== player.id));
      message.success(`已删除球员“${player.name}”`);
    } catch (error) {
      message.error(getRequestErrorMessage(error, "删除球员失败"));
      if (error instanceof ApiRequestError && (error.status === 404 || error.code === "PLAYER_CHANGED")) refresh();
    } finally {
      setBusy(undefined);
    }
  }

  async function deleteAlias(playerId: string, aliasId: string) {
    if (busy || roster.loading) return;
    setBusy(aliasId);
    try {
      await requestJson<void>(`/api/players/${playerId}/aliases/${aliasId}`, { method: "DELETE" });
      updatePlayer(playerId, (row) => ({ ...row, aliases: row.aliases?.filter((alias) => alias.id !== aliasId) }));
      message.success("已删除别名");
    } catch (error) {
      message.error(getRequestErrorMessage(error, "删除别名失败"));
    } finally {
      setBusy(undefined);
    }
  }

  const columns: ColumnsType<Player> = [
    {
      title: "球员",
      width: 154,
      render: (_, player) => (
        <Link href={`/players/${player.id}`} className="player-cell">
          <PlayerAvatar player={player} />
          <span>
            {player.name}
            {player.jerseyName != null && player.jerseyName !== player.name && (
              <small style={{ display: "block" }} className="muted">{player.jerseyName || "仅号码"}</small>
            )}
          </span>
        </Link>
      )
    },
    { title: "号码", dataIndex: "jerseyNumber", width: 68, render: (value) => value ?? "—" },
    { title: "位置", dataIndex: "position", width: 82, render: (value) => value || "—" },
    {
      title: "状态",
      dataIndex: "status",
      width: 84,
      render: (status: Player["status"]) => (
        <Tag color={status === "ACTIVE" ? "green" : "default"}>
          {status === "ACTIVE" ? "活跃" : "停用"}
        </Tag>
      )
    },
    {
      title: "别名",
      dataIndex: "aliases",
      render: (aliases: Player["aliases"], player) => (
        <Space wrap className="alias-list">
          {!aliases?.length && <span className="muted">—</span>}
          {(aliases ?? []).map((alias) => {
            const isDeleting = busy === alias.id;

            return (
              <Tag key={alias.id}>
                {alias.alias}
                {isDeleting ? "（删除中）" : ""}
                <Popconfirm
                  title={`确认删除别名“${alias.alias}”？`}
                  onConfirm={() => deleteAlias(player.id, alias.id)}
                  disabled={!!busy}
                >
                  <Button
                    aria-label={`删除别名 ${alias.alias}`}
                    danger
                    disabled={!!busy}
                    icon={<X size={14} />}
                    loading={isDeleting}
                    size="small"
                    type="text"
                    style={{ height: 18, marginInlineStart: 4, padding: 0, width: 18 }}
                  />
                </Popconfirm>
              </Tag>
            );
          })}
        </Space>
      )
    },
    {
      title: "维护别名",
      width: 172,
      render: (_, player) => (
        <Space.Compact style={{ width: "100%" }}>
          <Input
            aria-label={`${player.name}的新别名`}
            disabled={busy === player.id}
            onPressEnter={(event) => { if (!event.nativeEvent.isComposing) void addAlias(player.id); }}
            value={aliasInputs[player.id] ?? ""}
            onChange={(event) =>
              setAliasInputs((current) => ({ ...current, [player.id]: event.target.value }))
            }
            placeholder="新增别名"
          />
          <Button aria-label={`给${player.name}新增别名`} icon={<Plus size={16} />}
            disabled={!!busy || !aliasInputs[player.id]?.trim()} onClick={() => addAlias(player.id)} />
        </Space.Compact>
      )
    },
    {
      title: "操作",
      width: 262,
      render: (_, player) => (
        <Space size={4}>
          <Button type="link" size="small" disabled={!!busy} onClick={() => setEditing(player)}>编辑</Button>
          <Button size="small" type="link" icon={<SlidersHorizontal size={16} />} onClick={() => setAdjusting(player)}>
            手动加减
          </Button>
          <Popconfirm
            title={`确定删除球员“${player.name}”吗？`}
            description="仅可删除没有比赛或人工数据记录的球员，删除后无法恢复。"
            okText="确认删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => deletePlayer(player)}
          >
            <Button danger type="text" size="small" disabled={!!busy} icon={<Trash2 size={16} />} loading={busy === player.id}>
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
        <h1>球员管理</h1>
        <div className="toolbar">
          <Button icon={<Users size={16} />} onClick={() => setImporting(true)}>批量录入</Button>
          <Button type="primary" icon={<UserPlus size={16} />} onClick={() => setEditing("new")}>新增球员</Button>
        </div>
      </div>
      {roster.error && <Alert showIcon type="error" message={roster.error} action={<Button onClick={refresh}>重试</Button>} />}
      {receipt && <Alert showIcon type="warning" closable onClose={() => setReceipt(undefined)}
        message={`本次提交已导入 ${receipt.createdCount} 名球员，另有 ${receipt.skipped.length} 名被跳过`}
        description={<details>
          <summary>查看跳过的姓名和原因</summary>
          <ul>{receipt.skipped.map(({ name, reason }, index) => <li key={index}>{name} · {reason}</li>)}</ul>
        </details>} />}
      <div className="section-panel">
        <div className="roster-filters">
          <Input prefix={<Search size={16} />} allowClear value={playerSearch}
            onChange={(event) => { setPlayerSearch(event.target.value); setPage(1); }}
            placeholder="搜索姓名、别名、印名或号码" aria-label="搜索球员姓名或别名、印名或号码" />
          <Select value={status} aria-label="筛选球员状态" onChange={(value) => { setStatus(value); setPage(1); }}
            options={[{ value: "", label: "全部状态" }, { value: "ACTIVE", label: "活跃" }, { value: "INACTIVE", label: "停用" }]} />
          <Select value={position} aria-label="筛选球员位置" onChange={(value) => { setPosition(value); setPage(1); }}
            options={[{ value: "", label: "全部位置" }, ...positions]} />
          <span className="muted" role="status">{roster.loading ? "正在加载…" :
            `${filtered ? "找到" : "共"} ${filteredPlayers.length} 名球员`}</span>
        </div>
        <RecordTable
          rowKey="id" className="players-list" loading={roster.loading} columns={columns}
          dataSource={filteredPlayers} scroll={{ x: 994 }}
          locale={{ emptyText: roster.error ? "球员加载失败" : filtered ? "未找到匹配的球员" : "暂无球员" }}
          pagination={{
            current: Math.min(page, Math.ceil(filteredPlayers.length / 10) || 1), onChange: setPage,
            pageSize: 10, hideOnSinglePage: true, showSizeChanger: false
          }}
        />
      </div>
      <PlayerBulkImport open={importing} players={roster.data} onClose={() => setImporting(false)}
        onImported={(result) => {
          setReceipt(result.skipped.length ? result : undefined);
          setImporting(false);
          refresh();
        }} />
      {editing && <PlayerEditor player={editing === "new" ? undefined : editing}
        onClose={() => setEditing(null)} onSaved={saved} onStale={refresh} />}
      {adjusting && <PlayerAdjustmentModal player={adjusting} onClose={() => setAdjusting(null)} />}
    </>
  );
}
