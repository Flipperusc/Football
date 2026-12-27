"use client";

import { useState } from "react";
import { App, AutoComplete, Button, Checkbox, Form, Input, InputNumber, Modal, Select, Upload } from "antd";
import { Save, UserPlus } from "lucide-react";
import { getRequestErrorMessage, requestJson, type Player } from "@/lib/client-types";
import { getDisplayImageUrl, normalizeImageUrl } from "@/lib/image-url";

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

function AvatarUpload({ value, onChange }: { value?: string; onChange?: (value?: string) => void }) {
  const { message } = App.useApp();
  const previewUrl = getDisplayImageUrl(value);

  return (
    <div className="avatar-upload-field">
      <Upload.Dragger
        accept="image/*"
        customRequest={(options) => {
          const uploadFile = options.file;
          if (!(uploadFile instanceof File)) {
            options.onError?.(new Error("请选择本地图片文件"));
            return;
          }

          const body = new FormData();
          body.append("file", uploadFile);

          fetch("/api/uploads/player-avatar", {
            method: "POST",
            body
          })
            .then(async (response) => {
              if (!response.ok) {
                const payload = (await response.json().catch(() => null)) as { message?: string } | null;
                throw new Error(payload?.message ?? "头像上传失败");
              }
              return response.json() as Promise<{ url: string }>;
            })
            .then((payload) => {
              onChange?.(payload.url);
              options.onSuccess?.(payload);
            })
            .catch((error) => {
              options.onError?.(error instanceof Error ? error : new Error("头像上传失败"));
            });
        }}
        onChange={({ file }) => {
          if (file.status === "error") message.error(file.error?.message ?? "上传头像失败");
        }}
        maxCount={1}
        showUploadList={false}
      >
        <div className="avatar-upload-content">
          {previewUrl ? (
            <span className="admin-player-avatar admin-player-avatar-large">
              <img src={previewUrl} alt="球员头像" />
            </span>
          ) : (
            <span className="avatar-upload-placeholder">+</span>
          )}
          <div>
            <strong>点击上传或拖入头像</strong>
            <span>支持 JPG、PNG、WEBP、GIF，最大 5MB</span>
          </div>
        </div>
      </Upload.Dragger>
      {value ? (
        <Button size="small" style={{ marginTop: 8 }} onClick={() => onChange?.(undefined)}>
          移除头像
        </Button>
      ) : null}
    </div>
  );
}

export function PlayerEditor({ player, onClose, onSaved }: {
  player?: Player;
  onClose: () => void;
  onSaved: (player: Player) => void;
}) {
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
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
    if (saving) return;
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
    <Modal title={player ? "编辑球员" : "新增球员"} open closable={!saving} footer={null} width={560}
      onCancel={() => { if (!saving) onClose(); }}>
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
          <AvatarUpload />
        </Form.Item>
        {!player && <Form.Item name="aliasesText" label="初始别名">
          <Input.TextArea rows={2} placeholder="用逗号或换行分隔" />
        </Form.Item>}
        <Button type="primary" htmlType="submit" loading={saving}
          icon={player ? <Save size={16} /> : <UserPlus size={16} />}>
          {player ? "保存" : "新增球员"}
        </Button>
      </Form>
    </Modal>
  );
}
