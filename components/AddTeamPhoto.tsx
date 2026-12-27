"use client";

import { useState } from "react";
import { App, Button, Form, Input, InputNumber, Modal, Switch } from "antd";
import { ImagePlus } from "lucide-react";
import { getRequestErrorMessage, requestJson, type TeamPhoto } from "@/lib/client-types";
import { AdminImageUpload } from "./AdminImageUpload";

type PhotoInput = Pick<TeamPhoto, "imageUrl" | "caption" | "sortOrder" | "isActive">;

export function AddTeamPhoto({ nextOrder, onSaved, onCancel }: {
  nextOrder: number;
  onSaved: (photo: TeamPhoto) => void;
  onCancel: () => void;
}) {
  const { message } = App.useApp();
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const busy = creating || uploading;

  async function create(values: PhotoInput) {
    if (busy) return;
    setCreating(true);
    try {
      const saved = await requestJson<TeamPhoto>("/api/team-photos", {
        method: "POST",
        body: JSON.stringify({ ...values, caption: values.caption?.trim() || null, sortOrder: values.sortOrder ?? nextOrder })
      });
      message.success("已保存球队风采照片");
      onSaved(saved);
    } catch (error) {
      message.error(getRequestErrorMessage(error, "添加照片失败"));
    } finally {
      setCreating(false);
    }
  }

  return (
    <Modal title="新增照片" width={620} open footer={null} closable={!busy}
      onCancel={() => { if (!busy) onCancel(); }}>
      <Form<PhotoInput> layout="vertical" disabled={creating} onFinish={create}
        initialValues={{ isActive: true, sortOrder: nextOrder }}>
        <Form.Item name="imageUrl" label="照片" rules={[{ required: true, message: "请先上传照片" }]}>
          <AdminImageUpload kind="team-photo" disabled={creating} uploading={uploading} onUploading={setUploading} />
        </Form.Item>
        <div className="form-grid">
          <Form.Item name="caption" label="展示文案">
            <Input maxLength={100} placeholder="例如，灵眸GPU 周末队内赛" />
          </Form.Item>
          <Form.Item name="sortOrder" label="排序" rules={[{ type: "integer", message: "排序请输入整数" }]}>
            <InputNumber style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="isActive" label="前台展示" valuePropName="checked">
            <Switch checkedChildren="展示" unCheckedChildren="隐藏" />
          </Form.Item>
        </div>
        <Button loading={creating} disabled={uploading} type="primary" htmlType="submit" icon={<ImagePlus size={16} />}>
          保存照片
        </Button>
      </Form>
    </Modal>
  );
}
