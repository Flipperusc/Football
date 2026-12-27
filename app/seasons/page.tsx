"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert, App, Button, Form, Input, Modal, Popconfirm, Select, Space, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowUpRight, CalendarPlus, Pencil, Save, Search, Trash2 } from "lucide-react";
import { RecordTable } from "@/components/RecordTable";
import { useAdminQuery } from "@/components/useAdminQuery";
import { ApiRequestError, getRequestErrorMessage, requestJson, type Season } from "@/lib/client-types";
import { defaultSeasonValues, invalidSeasonRange } from "@/lib/season-dates";

type SeasonFields = Omit<Season, "id">;
type SeasonRow = Season & {
  updatedAt: string;
  _count: { matchDays: number; statAdjustments: number };
};

const statuses = [
  { label: "进行中", value: "ACTIVE" },
  { label: "已结束", value: "ENDED" }
];

function editValues(row: SeasonRow): SeasonFields {
  return {
    name: row.name, status: row.status,
    startDate: row.startDate.slice(0, 10), endDate: row.endDate.slice(0, 10)
  };
}

export default function SeasonsPage() {
  const { message } = App.useApp();
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<SeasonRow | "new" | null>(null);
  const [busy, setBusy] = useState<string>();
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const { data: seasons = [], loading, error } = useAdminQuery<SeasonRow[]>("/api/seasons", revision);
  const refresh = () => setRevision((n) => n + 1);
  const keyword = search.trim().toLocaleLowerCase("zh-CN");
  const filtered = seasons.filter((row) => (!status || row.status === status) &&
    row.name.toLocaleLowerCase("zh-CN").includes(keyword));
  const current = editing && editing !== "new" ? editing : undefined;
  const latest = current ? seasons.find((row) => row.id === current.id) : undefined;
  const stale = !!current && !loading && current.updatedAt !== latest?.updatedAt;

  async function mutate(row: SeasonRow | undefined, values?: Partial<SeasonFields>) {
    if (busy || loading) return;
    const path = row ? `/api/seasons/${row.id}` : "/api/seasons";
    setBusy(row?.id ?? "new");
    try {
      if (!values && row) {
        const check = new URLSearchParams({
          version: row.updatedAt, matches: String(row._count.matchDays), adjustments: String(row._count.statAdjustments)
        });
        await requestJson(path + "?" + check, { method: "DELETE" });
        message.success("已删除赛季");
      } else {
        await requestJson(path, {
          method: row ? "PATCH" : "POST",
          body: JSON.stringify({ ...values, version: row?.updatedAt })
        });
        message.success(row ? "已更新赛季" : "已创建赛季");
        setEditing(null);
      }
      refresh();
    } catch (cause) {
      message.error(getRequestErrorMessage(cause, "操作失败，请重试"));
      if (cause instanceof ApiRequestError && [404, 409].includes(cause.status)) refresh();
    } finally {
      setBusy(undefined);
    }
  }

  const columns: ColumnsType<SeasonRow> = [
    {
      title: "赛季名称", dataIndex: "name",
      render: (name, row) => (
        <Link className="row-link" href={`/rankings?seasonId=${row.id}`} title="查看赛季榜单">
          {name}<ArrowUpRight size={14} />
        </Link>
      )
    },
    { title: "开始日期", width: 130, dataIndex: "startDate", render: (value: string) => value.slice(0, 10) },
    { title: "结束日期", width: 130, dataIndex: "endDate", render: (value: string) => value.slice(0, 10) },
    {
      title: "比赛日", width: 100,
      render: (_, row) => <Link className="row-link" href={`/admin?seasonId=${row.id}`} title="查看比赛录入">
        {row._count.matchDays} 场<ArrowUpRight size={14} />
      </Link>
    },
    {
      title: "状态", width: 104, dataIndex: "status",
      render: (value: Season["status"]) => (
        <Tag color={value === "ACTIVE" ? "green" : "default"}>{value === "ACTIVE" ? "进行中" : "已结束"}</Tag>
      )
    },
    {
      title: "操作", width: 310,
      render: (_, row) => (
        <Space wrap>
          <Button type="link" size="small" disabled={!!busy || loading} icon={<Pencil size={16} />}
            onClick={() => setEditing(row)}>编辑</Button>
          <Button icon={<Save size={16} />} disabled={!!busy || loading}
            onClick={() => mutate(row, { status: row.status === "ACTIVE" ? "ENDED" : "ACTIVE" })}>
            标记为{row.status === "ACTIVE" ? "已结束" : "进行中"}
          </Button>
          <Popconfirm
            title={`确定删除“${row.name}”吗？`}
            description={`将同时删除 ${row._count.matchDays} 个比赛日和 ${row._count.statAdjustments} 条人工调整，无法恢复。`}
            okText="确认删除" cancelText="取消" okButtonProps={{ danger: true }}
            disabled={!!busy || loading} onConfirm={() => mutate(row)}
          >
            <Button type="text" danger disabled={!!busy || loading} aria-label={`删除赛季 ${row.name}`} icon={<Trash2 size={16} />} />
          </Popconfirm>
        </Space>
      )
    }
  ];

  return (
    <>
      <div className="page-title">
        <h1>赛季管理</h1>
        <Button type="primary" disabled={!!busy || loading} icon={<CalendarPlus size={16} />}
          onClick={() => setEditing("new")}>创建赛季</Button>
      </div>
      <section className="section-panel">
        <div className="panel-heading">
          <h2>全部赛季</h2>
          <span className="muted" role="status">
            {status || keyword ? `找到 ${filtered.length} 个赛季` :
              `共 ${seasons.length} 个赛季，${seasons.filter((season) => season.status === "ACTIVE").length} 个进行中`}
          </span>
        </div>
        <div className="roster-filters">
          <Input aria-label="搜索赛季" placeholder="搜索赛季名称" prefix={<Search size={16} />} allowClear
            value={search} onChange={(event) => setSearch(event.target.value)} />
          <Select aria-label="筛选赛季状态" value={status} onChange={setStatus}
            options={[{ value: "", label: "全部状态" }, ...statuses]} />
        </div>
        {error ? <Alert type="error" showIcon message={error} action={<Button onClick={refresh}>重试</Button>} /> :
          <RecordTable rowKey="id" className="seasons-list" loading={loading} columns={columns} dataSource={filtered}
            scroll={{ x: 930 }} pagination={{ hideOnSinglePage: true }}
            locale={{ emptyText: seasons.length ? "未找到匹配的赛季" : "还没有赛季" }} />}
      </section>
      <Modal title={current ? `编辑赛季 · ${current.name}` : "创建赛季"} open={!!editing} footer={null}
        closable={!busy} onCancel={() => { if (!busy) setEditing(null); }} destroyOnClose>
        {stale && <Alert type="warning" showIcon message={latest ? "该赛季已更新，请核对最新内容" : "该赛季已不存在"}
          action={latest && <Button onClick={() => setEditing(latest)}>载入最新内容</Button>} />}
        <Form<SeasonFields> key={current?.updatedAt ?? "new"} layout="vertical" disabled={!!busy}
          initialValues={current ? editValues(current) : defaultSeasonValues()} onFinish={(values) => mutate(current, values)}>
          <div className="form-grid">
            <Form.Item name="name" label="名称" rules={[{ required: true, whitespace: true, message: "请输入赛季名称" }]}>
              <Input />
            </Form.Item>
            <Form.Item name="status" label="状态"><Select options={statuses} /></Form.Item>
            <Form.Item name="startDate" label="开始日期" rules={[{ required: true, message: "请选择开始日期" }]}>
              <Input type="date" />
            </Form.Item>
            <Form.Item name="endDate" label="结束日期" dependencies={["startDate"]} rules={[
              { required: true, message: "请选择结束日期" },
              ({ getFieldValue }) => ({
                validator: (_, value) => value && value < getFieldValue("startDate")
                  ? Promise.reject(new Error(invalidSeasonRange)) : Promise.resolve()
              })
            ]}>
              <Input type="date" />
            </Form.Item>
          </div>
          <Button type="primary" htmlType="submit" icon={current ? <Save size={16} /> : <CalendarPlus size={16} />}
            loading={!!busy} disabled={loading || stale}>{current ? "保存赛季" : "创建赛季"}</Button>
        </Form>
      </Modal>
    </>
  );
}
