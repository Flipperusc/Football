"use client";

import { useEffect, useRef, useState } from "react";
import { App, Form, Input, InputNumber, Modal, Progress, Switch } from "antd";
import { getRequestErrorMessage, requestJson, type TeamPhoto } from "@/lib/client-types";
import { uploadTeamPhoto, type PhotoSelection } from "@/lib/upload-team-photo";
import { TeamPhotoEditor } from "./TeamPhotoEditor";

type PhotoInput = Pick<TeamPhoto, "caption" | "sortOrder" | "isActive">;
type Props = { onCancel: () => void } & (
  | { cover?: false; nextOrder: number; onSaved: (photo: TeamPhoto) => void }
  | { cover: true; saveCover: (url: string) => Promise<void> }
);

export function AddTeamPhoto(props: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm<PhotoInput>();
  const [photo, setPhoto] = useState<PhotoSelection>();
  const [progress, setProgress] = useState<number>();
  const [uploaded, setUploaded] = useState<{ photo: PhotoSelection; url: string }>();
  const current = useRef<AbortController | null>(null);
  const busy = progress !== undefined;
  const submitting = progress === 100;
  const nextOrder = props.cover ? undefined : props.nextOrder;
  useEffect(() => () => current.current?.abort(), []);

  async function create(values: PhotoInput) {
    if (!photo || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setProgress(0);
    try {
      const imageUrl = uploaded?.photo === photo ? uploaded.url : await uploadTeamPhoto(photo, controller.signal, setProgress);
      if (controller.signal.aborted) return;
      setUploaded({ photo, url: imageUrl });
      setProgress(100);
      if (props.cover) return await props.saveCover(imageUrl);
      const saved = await requestJson<TeamPhoto>("/api/team-photos", {
        method: "POST",
        body: JSON.stringify({ ...values, imageUrl, caption: values.caption?.trim() || null, sortOrder: values.sortOrder ?? nextOrder })
      });
      message.success("已保存球队风采照片");
      props.onSaved(saved);
    } catch (error) {
      if (!controller.signal.aborted) message.error(getRequestErrorMessage(error, "保存图片失败"));
    } finally {
      current.current = null;
      setProgress(undefined);
    }
  }

  return (
    <Modal title={props.cover ? "上传首页封面" : "新增照片"} width={720} open centered closable={!busy}
      maskClosable={!busy} keyboard={!busy} okText={props.cover ? "保存封面" : "保存照片"} onOk={() => form.submit()}
      okButtonProps={{ disabled: !photo, loading: busy }} cancelButtonProps={{ disabled: submitting }}
      cancelText={busy && !submitting ? "取消上传" : "取消"}
      onCancel={() => {
        if (submitting) return;
        if (busy) current.current?.abort();
        else props.onCancel();
      }}>
      <Form<PhotoInput> form={form} layout="vertical" disabled={busy} onFinish={create}
        initialValues={{ isActive: true, sortOrder: nextOrder }}>
        <TeamPhotoEditor cover={!!props.cover} disabled={busy} value={photo} onChange={setPhoto} />
        {busy && <Progress percent={progress} status="active" format={() => submitting ? "保存中" : progress + "%"} />}
        {!props.cover && <div className="photo-fields">
          <Form.Item name="caption" label="展示文案">
            <Input maxLength={100} placeholder="例如，灵眸GPU 周末队内赛" />
          </Form.Item>
          <Form.Item name="sortOrder" label="排序" rules={[{ type: "integer", message: "排序请输入整数" }]}>
            <InputNumber style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="isActive" label="前台展示" valuePropName="checked">
            <Switch checkedChildren="展示" unCheckedChildren="隐藏" />
          </Form.Item>
        </div>}
      </Form>
    </Modal>
  );
}
