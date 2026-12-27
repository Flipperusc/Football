"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Alert, App, Button, Input, Popconfirm, Select, Space, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowUpRight, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { RecordTable } from "@/components/RecordTable";
import { replaceAdminFilters } from "@/components/useAdminQuery";
import {
  MATCH_PAGE_SIZE, matchAction, matchFormats, matchLabel, matchStatus,
  type AdminMatch, type AdminMatchPage, type StatusCounts
} from "@/lib/admin-matches";
import { ApiRequestError, getRequestErrorMessage, requestJson, type Season } from "@/lib/client-types";

const statuses: { key: keyof StatusCounts; label: string }[] = [
  { key: "ALL", label: "全部" },
  { key: "OPEN", label: "待处理" },
  { key: "PENDING", label: matchStatus.PENDING.label },
  { key: "PARSED", label: matchStatus.PARSED.label },
  { key: "FAILED", label: matchStatus.FAILED.label },
  { key: "CONFIRMED", label: matchStatus.CONFIRMED.label }
];

export function resetMatchFilters(openOnly = false) {
  replaceAdminFilters({
    seasonId: undefined, format: undefined, date: undefined, page: undefined,
    status: openOnly ? "OPEN" : undefined
  });
}

type ListProps = {
  filters: URLSearchParams;
  seasons: Season[];
  data?: AdminMatchPage;
  loading: boolean;
  error?: string;
  onRefresh: () => void;
};

export function AdminMatchList({ filters, seasons, data, loading, error, onRefresh }: ListProps) {
  const { message } = App.useApp();
  const [deleting, setDeleting] = useState<string>();
  const seasonNames = useMemo(() => new Map(seasons.map(({ id, name }) => [id, name])), [seasons]);
  const currentStatus = filters.get("status") ?? "ALL";
  const filtered = filters.size > 0;

  function changeScope(key: string, value?: string) {
    replaceAdminFilters({ [key]: value, page: undefined });
  }

  async function remove(day: AdminMatch) {
    if (deleting) return;
    setDeleting(day.id);
    try {
      const params = new URLSearchParams({ version: day.updatedAt });
      await requestJson(`/api/matchdays/${encodeURIComponent(day.id)}?${params}`, { method: "DELETE" });
      message.success(`已删除 ${day.date.slice(0, 10)} 的${matchLabel(day)}录入`);
      onRefresh();
    } catch (cause) {
      message.error(getRequestErrorMessage(cause, "删除比赛录入失败"));
      if (cause instanceof ApiRequestError && [404, 409].includes(cause.status)) onRefresh();
    } finally {
      setDeleting(undefined);
    }
  }

  const columns: ColumnsType<AdminMatch> = [
    { title: "比赛日期", dataIndex: "date", width: 132, render: (date: string) => date.slice(0, 10) },
    { title: "赛季", render: (_, day) => seasonNames.get(day.seasonId) ?? "—" },
    {
      title: "类型", width: 150,
      render: (_, day) => <Tag color={day.type === "INTERNAL" ? "blue" : "cyan"}>{matchLabel(day)}</Tag>
    },
    {
      title: "状态", width: 112,
      render: (_, day) => {
        const status = matchStatus[day.parseStatus];
        return <Tag color={status.color}>{status.label}</Tag>;
      }
    },
    {
      title: "操作", width: 240,
      render: (_, day) => {
        const action = matchAction(day);
        return (
          <Space size={14}>
            <Link className="row-link" href={action.href}><Pencil size={15} />{action.label}</Link>
            {day.hasReport && (
              <Link className="row-link" href={`/matchdays/${day.id}/share`}>战报<ArrowUpRight size={15} /></Link>
            )}
            <Popconfirm
              title={`删除 ${day.date.slice(0, 10)} 的${matchLabel(day)}录入？`}
              description={`${seasonNames.get(day.seasonId) ?? ""} 这场比赛的录入、解析记录和统计将永久删除，榜单会重新计算。`}
              okText="确认删除" cancelText="取消" okButtonProps={{ danger: true }}
              disabled={loading || !!deleting} onConfirm={() => remove(day)}
            >
              <Button danger type="text" size="small" icon={<Trash2 size={15} />}
                disabled={loading || !!deleting} loading={deleting === day.id}>删除</Button>
            </Popconfirm>
          </Space>
        );
      }
    }
  ];

  return (
    <section className="section-panel match-management" aria-labelledby="match-management-title">
      <div className="panel-heading">
        <h2 id="match-management-title">比赛录入管理</h2>
        <span role="status" className="muted">
          {loading ? "正在加载比赛…" : data ? `共 ${data.total} 场` : "加载失败"}
        </span>
      </div>
      <div className="match-scope">
        <Select aria-label="筛选赛季" value={filters.get("seasonId") ?? ""}
          options={[{ value: "", label: "全部赛季" }, ...seasons.map(({ id, name }) => ({ value: id, label: name }))]}
          onChange={(value) => changeScope("seasonId", value)} />
        <Select aria-label="筛选赛制" value={filters.get("format") ?? ""}
          options={[{ value: "", label: "全部赛制" }, ...matchFormats]}
          onChange={(value) => changeScope("format", value)} />
        <div className="match-date">
          <Input type="date" aria-label="筛选比赛日期" value={filters.get("date") ?? ""}
            onChange={(event) => changeScope("date", event.target.value)} />
          {!filters.has("date") && <span aria-hidden>全部日期</span>}
        </div>
        <Button icon={<RotateCcw size={15} />} disabled={!filtered} onClick={() => resetMatchFilters()}>重置</Button>
      </div>
      <div className="match-status-filters" role="group" aria-label="比赛状态">
        {statuses.map(({ key, label }) => (
          <button type="button" key={key} aria-pressed={currentStatus === key}
            onClick={() => changeScope("status", key === "ALL" ? undefined : key)}>
            {label}<span>{data?.counts[key] ?? "—"}</span>
          </button>
        ))}
      </div>
      {error ? <Alert showIcon type="error" message={error} action={<Button onClick={onRefresh}>重试</Button>} /> : (
        <RecordTable
          rowKey="id" className="matches-list"
          loading={loading} columns={columns} dataSource={data?.matches ?? []}
          pagination={{
            pageSize: MATCH_PAGE_SIZE, current: data?.page ?? 1, total: data?.total ?? 0,
            showSizeChanger: false, hideOnSinglePage: true,
            onChange: (page) => replaceAdminFilters({ page: page > 1 ? String(page) : undefined })
          }}
          scroll={{ x: 780 }}
          locale={{ emptyText: loading ? "正在加载…" : filtered ? "没有符合筛选条件的比赛，可重置筛选" : "暂无比赛录入" }}
        />
      )}
    </section>
  );
}
