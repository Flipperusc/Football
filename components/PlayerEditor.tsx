"use client";

import { useState } from "react";
import { Alert, App, AutoComplete, Button, Checkbox, Form, Input, InputNumber, Modal, Select, Space } from "antd";
import { Save, UserPlus } from "lucide-react";
import { ApiRequestError, getRequestErrorMessage, requestJson, type Player } from "@/lib/client-types";
import {
  changedPlayerFields, playerChangeSummary, playerFields, playerFormValues, type PlayerFormValues
} from "@/lib/player-edit";
import { AdminImageUpload } from "./AdminImageUpload";

function JerseyNameFields() {
  const omit = Form.useWatch("omitJerseyName");
  return (
    <div className="form-grid" style={{ alignItems: "end" }}>
      <Form.Item name="jerseyName" label="球衣印名">
        <Input disabled={omit || undefined} maxLength={32} placeholder="留空沿用球员姓名" />
      </Form.Item>
      <Form.Item name="omitJerseyName" valuePropName="checked">
        <Checkbox>背面只印号码</Checkbox>
      </Form.Item>
    </div>
  );
}

const positionOptions = [
  { value: "前锋" },
  { value: "中场" },
  { value: "后卫" },
  { value: "门将" }
];

export function PlayerEditor({ player: opened, onClose, onSaved, onStale }: {
  player?: Player;
  onClose: () => void;
  onSaved: (player: Player) => void;
  onStale: () => void;
}) {
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [player, setPlayer] = useState(opened);
  const [initial, setInitial] = useState(() => playerFormValues(opened));
  const [conflict, setConflict] = useState<{ latest: Player; mine: ReturnType<typeof changedPlayerFields> }>();
  const [deleted, setDeleted] = useState(false);
  const busy = saving || uploading;
  const blocked = deleted || !!conflict;

  function review(keepMine: boolean) {
    if (!conflict) return;
    const { latest, mine } = conflict;
    setPlayer(latest);
    setInitial(playerFormValues(keepMine ? { ...latest, ...mine } : latest));
    setConflict(undefined);
  }

  async function save(values: PlayerFormValues) {
    if (busy || blocked) return;
    const fields = playerFields(values);
    const changes = player ? changedPlayerFields(player, fields) : fields;
    if (player && !Object.keys(changes).length) {
      message.info("球员资料没有变化");
      onClose();
      return;
    }
    setSaving(true);
    try {
      const aliases = player ? undefined : (values.aliasesText ?? "")
        .split(/[,，\n]/).map((alias) => alias.trim()).filter(Boolean)
        .map((alias) => ({ alias, aliasType: "MANUAL" }));
      const result = await requestJson<Player>(player ? `/api/players/${player.id}` : "/api/players", {
        method: player ? "PATCH" : "POST",
        body: JSON.stringify({ ...changes, aliases, version: player?.updatedAt })
      });
      message.success(player ? "已更新球员" : "已新增球员");
      onSaved(result);
    } catch (error) {
      if (player && error instanceof ApiRequestError && error.code === "PLAYER_CHANGED") {
        onStale();
        try {
          const latest = await requestJson<Player>(`/api/players/${player.id}`);
          setConflict({ latest, mine: changes });
        } catch (readError) {
          if (readError instanceof ApiRequestError && readError.status === 404) setDeleted(true);
          else message.error("暂时无法读取最新资料，输入仍保留，请稍后再次保存");
        }
      } else {
        message.error(getRequestErrorMessage(error, "保存球员失败"));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={player ? "编辑球员" : "新增球员"} open closable={!busy} footer={null} width={560}
      onCancel={() => { if (!busy) onClose(); }}>
      {deleted && <Alert type="warning" showIcon message="球员已被删除，本次输入仍可查看" />}
      {conflict && player && (
        <Alert type="warning" showIcon message="球员资料已更新" ref={(alert) => {
          alert?.nativeElement?.scrollIntoView({ block: "nearest" });
        }}
          description={<Space direction="vertical" size={6}>
            <div><strong>最新资料</strong>　{playerChangeSummary(player, conflict.latest) || "资料版本已更新"}</div>
            <div><strong>我的编辑</strong>　{playerChangeSummary(player, { ...player, ...conflict.mine })}</div>
            <span>保留编辑会用你的值覆盖同一字段，核对后再保存。</span>
            <Space wrap>
              <Button onClick={() => review(true)}>保留我的编辑</Button>
              <Button onClick={() => review(false)}>使用最新资料</Button>
            </Space>
          </Space>} />
      )}
      <Form<PlayerFormValues> key={player?.updatedAt} initialValues={initial} disabled={saving || blocked}
        layout="vertical" onFinish={save}>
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
          <AdminImageUpload kind="player-avatar" disabled={saving || blocked} uploading={uploading} onUploading={setUploading} />
        </Form.Item>
        {!player && <Form.Item name="aliasesText" label="初始别名">
          <Input.TextArea rows={2} placeholder="用逗号或换行分隔" />
        </Form.Item>}
        <Button type="primary" htmlType="submit" loading={saving} disabled={busy || blocked}
          icon={player ? <Save size={16} /> : <UserPlus size={16} />}>
          {player ? "保存" : "新增球员"}
        </Button>
      </Form>
    </Modal>
  );
}
