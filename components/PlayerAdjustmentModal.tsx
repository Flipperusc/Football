"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select, Spin, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowRight, Save } from "lucide-react";
import { RecordTable } from "@/components/RecordTable";
import { selectSeasonId, useAdminQuery } from "@/components/useAdminQuery";
import {
  getRequestErrorMessage, requestJson, type AdjustmentPreview, type Player,
  type PlayerStatAdjustment, type Season
} from "@/lib/client-types";
import {
  adjustedValue, adjustmentFields, formatStatAdjustmentValue, statAdjustmentMetricLabels
} from "@/lib/stat-adjustments";

type AdjustmentFields = Pick<PlayerStatAdjustment, "seasonId" | "metric" | "operation" | "value" | "reason">;

const metrics = Object.entries(statAdjustmentMetricLabels).map(([value, label]) => ({ value, label }));
const columns: ColumnsType<PlayerStatAdjustment> = [
  {
    title: "时间", dataIndex: "createdAt", width: 146,
    render: (value: string) => new Date(value).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "medium", hour12: false })
  },
  { title: "指标", width: 112, render: (_, row) => statAdjustmentMetricLabels[row.metric] },
  {
    title: "操作", width: 120,
    render: (_, row) => (
      <Tag color={row.operation === "ADJUST" && row.value < 0 ? "red" : "blue"}>
        {formatStatAdjustmentValue(row.operation, row.value)}
      </Tag>
    )
  },
  { title: "原因", dataIndex: "reason" }
];

export function PlayerAdjustmentModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const [revision, setRevision] = useState(0);
  const seasons = useAdminQuery<Season[]>("/api/seasons?view=options", revision);
  if (seasons.data) return <AdjustmentForm player={player} seasons={seasons.data} onClose={onClose} />;
  return (
    <Modal title={`手动加减数据 · ${player.name}`} open onCancel={onClose} footer={null}>
      {seasons.error ? <Alert type="error" showIcon message={seasons.error}
        action={<Button onClick={() => setRevision((n) => n + 1)}>重试</Button>} /> : <Spin />}
    </Modal>
  );
}

function AdjustmentForm({ player, seasons, onClose }: {
  player: Player;
  seasons: Season[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<AdjustmentFields>();
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const summary = useRef<HTMLDivElement>(null);
  const seasonId = Form.useWatch("seasonId", form) ?? selectSeasonId(seasons);
  const metric = Form.useWatch("metric", form) ?? "INTERNAL_SEASON_POINTS";
  const operation = Form.useWatch("operation", form) ?? "ADJUST";
  const value = Form.useWatch("value", form);
  const path = `/api/players/${encodeURIComponent(player.id)}/stat-adjustments`;
  const preview = useAdminQuery<AdjustmentPreview>(
    seasonId ? path + "?view=preview&seasonId=" + encodeURIComponent(seasonId) : null, revision
  );
  const current = preview.data?.stats[adjustmentFields[metric]];
  const projected = current !== undefined && Number.isInteger(value)
    ? adjustedValue(current, operation, value) : undefined;
  const refresh = () => setRevision((n) => n + 1);

  async function save(values: AdjustmentFields) {
    if (saving || preview.loading || !preview.data || preview.data.seasonId !== values.seasonId) return;
    setSaving(true);
    setSaveError(undefined);
    try {
      await requestJson(path, {
        method: "POST",
        body: JSON.stringify({ ...values, expectedValue: preview.data.stats[adjustmentFields[values.metric]] })
      });
      form.setFieldsValue({ value: values.operation === "ADJUST" ? 1 : undefined, reason: "" });
      message.success("手动数据变动已保存");
    } catch (error) {
      setSaveError(getRequestErrorMessage(error, "保存失败，请先核对调整历史"));
    } finally {
      // The submit button becomes disabled after a SET. Keep focus inside the dialog.
      summary.current?.focus({ preventScroll: true });
      setSaving(false);
      refresh();
    }
  }

  return (
    <Modal title={`手动加减数据 · ${player.name}`} open closable={!saving}
      onCancel={() => { if (!saving) onClose(); }} footer={null} width={790}>
      {!seasons.length ? (
        <Alert type="info" showIcon message="请先创建赛季" action={<Link href="/seasons">赛季管理</Link>} />
      ) : (
        <Form form={form} layout="vertical" disabled={saving} onFinish={save}
          initialValues={{ seasonId, metric, operation, value: 1 }}>
          <div className="form-grid adjustment-fields">
            <Form.Item name="seasonId" label="赛季" rules={[{ required: true }]}>
              <Select options={seasons.map(({ id, name }) => ({ label: name, value: id }))}
                onChange={() => setSaveError(undefined)} />
            </Form.Item>
            <Form.Item name="metric" label="指标" rules={[{ required: true }]}>
              <Select options={metrics} />
            </Form.Item>
            <Form.Item name="operation" label="方式" rules={[{ required: true }]}>
              <Select onChange={() => form.setFieldValue("value", undefined)} options={[
                { label: "增加或减少", value: "ADJUST" }, { label: "直接设置为", value: "SET" }
              ]} />
            </Form.Item>
            <Form.Item name="value" label={operation === "SET" ? "目标数值" : "加减数值"}
              rules={[{ required: true, type: "integer", min: -2147483648, max: 2147483647, message: "请输入有效整数" }]}>
              <InputNumber style={{ width: "100%" }} placeholder={operation === "SET" ? "输入调整后的值" : "正数增加，负数减少"} />
            </Form.Item>
          </div>
          {preview.error ? (
            <Alert type="error" showIcon message={preview.error} action={<Button onClick={refresh}>重试</Button>} />
          ) : (
            <div className="adjustment-preview" role="status" tabIndex={-1} ref={summary}>
              <span>{statAdjustmentMetricLabels[metric]}</span>
              <span>当前 <strong>{preview.loading ? "—" : current}</strong></span>
              <ArrowRight size={16} aria-hidden />
              <span>调整后 <strong>{preview.loading ? "—" : projected ?? "—"}</strong></span>
              <span className="muted">{operation === "SET" ? "将直接覆盖当前值" : "正数增加，负数减少"}</span>
            </div>
          )}
          {saveError && <Alert type="warning" showIcon message={saveError} />}
          <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, message: "请填写调整原因" }]}>
            <Input.TextArea rows={2} maxLength={500} showCount placeholder="例如，补录第一节进球" />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={saving} icon={<Save size={16} />}
            disabled={saving || preview.loading || !preview.data || projected === undefined}>保存变动记录</Button>
          <RecordTable title={() => <strong>本赛季调整历史</strong>} key={seasonId} className="adjustment-history"
            rowKey="id" size="small" loading={preview.loading} columns={columns} dataSource={preview.data?.history ?? []}
            pagination={{ pageSize: 5, hideOnSinglePage: true }}
            locale={{ emptyText: preview.error ? "历史记录加载失败" : "本赛季暂无人工调整" }} />
        </Form>
      )}
    </Modal>
  );
}
