"use client";

import { useState } from "react";
import { App, AutoComplete, Button, Checkbox, Form, Input, InputNumber, Modal, Select } from "antd";
import { Save, UserPlus } from "lucide-react";
import { getRequestErrorMessage, requestJson, type Player } from "@/lib/client-types";
import { normalizeImageUrl } from "@/lib/image-url";
import { AdminImageUpload } from "./AdminImageUpload";

type PlayerFormValues = {
  name: string;
  jerseyNumber?: number;
  jerseyName?: string;
  omitJerseyName?: boolean;
  position?: string;
  avatarUrl?: string;
  status?: "ACTIVE" | "INACTIVE";
  aliasesText?: string;
};

function JerseyNameFields() {
  const omit = Form.useWatch("omitJerseyName");
  return (
    <div className="form-grid" style={{ alignItems: "end" }}>
      <Form.Item name="jerseyName" label="球衣印名">
        <Input disabled={omit} maxLength={32} placeholder="留空沿用球员姓名" />
      </Form.Item>
      <Form.Item name="omitJerseyName" valuePropName="checked">
        <Checkbox>背面只印号码</Checkbox>
      </Form.Item>
    </div>
  );
}

function jerseyFields(values: PlayerFormValues) {
  return {
    jerseyNumber: values.jerseyNumber ?? null,
    jerseyName: values.omitJerseyName ? "" : values.jerseyName?.trim() || null
  };
}

const positionOptions = [
  { value: "前锋" },
  { value: "中场" },
  { value: "后卫" },
  { value: "门将" }
];

export function PlayerEditor({ player, onClose, onSaved }: {
  player?: Player;
  onClose: () => void;
  onSaved: (player: Player) => void;
}) {
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const busy = saving || uploading;
  const initial: PlayerFormValues = player ? {
    name: player.name,
    jerseyNumber: player.jerseyNumber ?? undefined,
    jerseyName: player.jerseyName || undefined,
    omitJerseyName: player.jerseyName === "",
    position: player.position ?? undefined,
    avatarUrl: player.avatarUrl ?? undefined,
    status: player.status
  } : { name: "", status: "ACTIVE" };

  async function save(values: PlayerFormValues) {
    if (busy) return;
    setSaving(true);
    try {
      const aliases = player ? undefined : (values.aliasesText ?? "")
        .split(/[,，\n]/).map((alias) => alias.trim()).filter(Boolean)
        .map((alias) => ({ alias, aliasType: "MANUAL" }));
      const result = await requestJson<Player>(player ? `/api/players/${player.id}` : "/api/players", {
        method: player ? "PATCH" : "POST",
        body: JSON.stringify({
          name: values.name, ...jerseyFields(values), aliases,
          position: values.position ?? null, avatarUrl: normalizeImageUrl(values.avatarUrl) || null,
          status: values.status
        })
      });
      message.success(player ? "已更新球员" : "已新增球员");
      onSaved(result);
    } catch (error) {
      message.error(getRequestErrorMessage(error, "保存球员失败"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={player ? "编辑球员" : "新增球员"} open closable={!busy} footer={null} width={560}
      onCancel={() => { if (!busy) onClose(); }}>
      <Form<PlayerFormValues> initialValues={initial} disabled={saving} layout="vertical" onFinish={save}>
        <div className="form-grid">
          <Form.Item name="name" label="姓名" rules={[{ required: true, whitespace: true, message: "请输入球员姓名" }]}>
            <Input placeholder="标准姓名" />
          </Form.Item>
          <Form.Item name="jerseyNumber" label="号码" rules={[{ type: "integer", min: 1, message: "请输入正整数" }]}>
            <InputNumber min={1} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="position" label="位置">
            <AutoComplete options={positionOptions} placeholder="选择或输入位置" />
          </Form.Item>
          <Form.Item name="status" label="状态">
            <Select options={[{ label: "活跃", value: "ACTIVE" }, { label: "停用", value: "INACTIVE" }]} />
          </Form.Item>
        </div>
        <JerseyNameFields />
        <Form.Item name="avatarUrl" label="头像">
          <AdminImageUpload kind="player-avatar" disabled={saving} uploading={uploading} onUploading={setUploading} />
        </Form.Item>
        {!player && <Form.Item name="aliasesText" label="初始别名">
          <Input.TextArea rows={2} placeholder="用逗号或换行分隔" />
        </Form.Item>}
        <Button type="primary" htmlType="submit" loading={saving} disabled={uploading}
          icon={player ? <Save size={16} /> : <UserPlus size={16} />}>
          {player ? "保存" : "新增球员"}
        </Button>
      </Form>
    </Modal>
  );
}
