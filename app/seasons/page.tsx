"use client";

import { useEffect, useState } from "react";
import { Alert, App, Button, Form, Input, Modal, Popconfirm, Select, Space, Tag } from "antd";
import { RecordTable } from "@/components/RecordTable";
import type { ColumnsType } from "antd/es/table";
import { CalendarPlus, Pencil, Save, Trash2 } from "lucide-react";
import type { Season } from "@/lib/client-types";
import { requestJson } from "@/lib/client-types";

type SeasonFormValues = {
  name: string;
  startDate: string;
  endDate: string;
  status: "ACTIVE" | "ENDED";
};

type SeasonRow = Season & {
  _count?: {
    matchDays: number;
  };
};

function toDateInput(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addMonths(date: Date, months: number) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function defaultSeasonValues(): SeasonFormValues {
  const start = new Date();
  return {
    name: `${start.getFullYear()}-${start.getMonth() + 1} 赛季`,
    startDate: toDateInput(start),
    endDate: toDateInput(addMonths(start, 3)),
    status: "ACTIVE"
  };
}

export default function SeasonsPage() {
  const { message } = App.useApp();
  const [form] = Form.useForm<SeasonFormValues>();
  const [editForm] = Form.useForm<SeasonFormValues>();
  const [seasons, setSeasons] = useState<SeasonRow[]>([]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SeasonRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string>();

  async function load() {
    setLoading(true);
    try {
      setLoadError(undefined);
      setSeasons(await requestJson<SeasonRow[]>("/api/seasons"));
    } catch (error) {
      const text = error instanceof Error ? error.message : "加载赛季失败";
      setLoadError(text);
      message.error(text);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createSeason(values: SeasonFormValues) {
    setSaving(true);
    try {
      await requestJson<Season>("/api/seasons", {
        method: "POST",
        body: JSON.stringify(values)
      });
      message.success("已创建赛季");
      setCreating(false);
      form.resetFields();
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "创建赛季失败");
    } finally {
      setSaving(false);
    }
  }

  function openEdit(season: SeasonRow) {
    setEditing(season);
    editForm.setFieldsValue({
      name: season.name,
      startDate: season.startDate.slice(0, 10),
      endDate: season.endDate.slice(0, 10),
      status: season.status
    });
  }

  async function updateSeason(values: SeasonFormValues) {
    if (!editing) return;
    setSaving(true);
    try {
      await requestJson<Season>(`/api/seasons/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify(values)
      });
      message.success("已更新赛季");
      setEditing(null);
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "更新赛季失败");
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(season: SeasonRow, status: "ACTIVE" | "ENDED") {
    try {
      await requestJson<Season>(`/api/seasons/${season.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      message.success("已更新赛季状态");
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "更新赛季失败");
    }
  }

  async function deleteSeason(season: SeasonRow) {
    try {
      await requestJson<{ ok: boolean }>(`/api/seasons/${season.id}`, { method: "DELETE" });
      message.success("已删除赛季");
      if (editing?.id === season.id) setEditing(null);
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "删除赛季失败");
    }
  }

  function renderSeasonFields() {
    return (
      <div className="form-grid">
        <Form.Item name="name" label="名称" rules={[{ required: true, message: "请输入赛季名称" }]}>
          <Input />
        </Form.Item>
        <Form.Item name="startDate" label="开始日期" rules={[{ required: true, message: "请选择开始日期" }]}>
          <Input type="date" />
        </Form.Item>
        <Form.Item name="endDate" label="结束日期" rules={[{ required: true, message: "请选择结束日期" }]}>
          <Input type="date" />
        </Form.Item>
        <Form.Item name="status" label="状态">
          <Select
            options={[
              { label: "进行中", value: "ACTIVE" },
              { label: "已结束", value: "ENDED" }
            ]}
          />
        </Form.Item>
      </div>
    );
  }

  const columns: ColumnsType<SeasonRow> = [
    { title: "赛季名称", dataIndex: "name", render: (name) => <strong>{name}</strong> },
    { title: "开始日期", width: 134, dataIndex: "startDate", render: (value: string) => value.slice(0, 10) },
    { title: "结束日期", width: 134, dataIndex: "endDate", render: (value: string) => value.slice(0, 10) },
    { title: "比赛日", width: 100, render: (_, season) => season._count?.matchDays ?? 0 },
    {
      title: "状态",
      width: 104,
      dataIndex: "status",
      render: (status: Season["status"]) => (
        <Tag color={status === "ACTIVE" ? "green" : "default"}>
          {status === "ACTIVE" ? "进行中" : "已结束"}
        </Tag>
      )
    },
    {
      title: "操作",
      width: 310,
      render: (_, season) => (
        <Space wrap>
          <Button type="link" size="small" icon={<Pencil size={16} />} onClick={() => openEdit(season)}>编辑</Button>
          <Button
            icon={<Save size={16} />}
            onClick={() => updateStatus(season, season.status === "ACTIVE" ? "ENDED" : "ACTIVE")}
          >
            标记为{season.status === "ACTIVE" ? "已结束" : "进行中"}
          </Button>
          <Popconfirm
            title={`确定删除“${season.name}”吗？`}
            description={
              (season._count?.matchDays ?? 0) > 0
                ? `该赛季的 ${season._count?.matchDays} 个比赛日及统计记录将一并删除，无法恢复。`
                : "删除后不可恢复。"
            }
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => deleteSeason(season)}
          >
            <Button type="text" danger aria-label={`删除赛季 ${season.name}`} icon={<Trash2 size={16} />} />
          </Popconfirm>
        </Space>
      )
    }
  ];

  return (
    <>
      <div className="page-title">
        <h1>赛季管理</h1>
        <Button type="primary" icon={<CalendarPlus size={16} />} onClick={() => setCreating(true)}>创建赛季</Button>
      </div>
      <section className="section-panel">
        <div className="panel-heading">
          <h2>全部赛季</h2>
          <span className="muted">共 {seasons.length} 个赛季，{seasons.filter((season) => season.status === "ACTIVE").length} 个进行中</span>
        </div>
        {loadError ? <Alert type="error" showIcon message={loadError} action={<Button onClick={load}>重试</Button>} /> :
          <RecordTable rowKey="id" className="seasons-list" loading={loading} columns={columns} dataSource={seasons} scroll={{ x: 930 }}
            pagination={{ hideOnSinglePage: true }} locale={{ emptyText: "还没有赛季" }} />}
      </section>

      <Modal title="创建赛季" open={creating} footer={null} onCancel={() => setCreating(false)}>
        <Form form={form} layout="vertical" initialValues={defaultSeasonValues()} onFinish={createSeason}>
          {renderSeasonFields()}
          <Button type="primary" htmlType="submit" icon={<CalendarPlus size={16} />} loading={saving}>
            创建赛季
          </Button>
        </Form>
      </Modal>
      <Modal
        title={editing ? `编辑赛季：${editing.name}` : "编辑赛季"}
        open={Boolean(editing)}
        footer={null}
        onCancel={() => setEditing(null)}
        destroyOnClose
      >
        <Form form={editForm} layout="vertical" onFinish={updateSeason}>
          {renderSeasonFields()}
          <Button type="primary" htmlType="submit" icon={<Save size={16} />} loading={saving}>
            保存赛季
          </Button>
        </Form>
      </Modal>
    </>
  );
}
