"use client";

import { useEffect, useState } from "react";
import {
  Alert,
  App,
  Modal,
  Button,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Space,
  Switch,
  Upload
} from "antd";
import { RecordTable } from "@/components/RecordTable";
import type { ColumnsType } from "antd/es/table";
import { ImagePlus, Save, Trash2 } from "lucide-react";
import type { TeamPhoto } from "@/lib/client-types";
import { requestJson } from "@/lib/client-types";
import { getDisplayImageUrl, normalizeImageUrl } from "@/lib/image-url";

type TeamPhotoFormValues = {
  imageUrl?: string;
  caption?: string;
  sortOrder?: number;
  isActive?: boolean;
};

type TeamPhotoDraft = {
  caption?: string;
  sortOrder: number;
  isActive: boolean;
};

function TeamPhotoUpload({
  value,
  onChange
}: {
  value?: string;
  onChange?: (value?: string) => void;
}) {
  const { message } = App.useApp();
  const previewUrl = getDisplayImageUrl(value);

  return (
    <div className="team-photo-upload-field">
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

          fetch("/api/uploads/team-photo", {
            method: "POST",
            body
          })
            .then(async (response) => {
              if (!response.ok) {
                const payload = (await response.json().catch(() => null)) as { message?: string } | null;
                throw new Error(payload?.message ?? "球队风采图片上传失败");
              }
              return response.json() as Promise<{ url: string }>;
            })
            .then((payload) => {
              onChange?.(normalizeImageUrl(payload.url));
              options.onSuccess?.(payload);
            })
            .catch((error) => {
              options.onError?.(
                error instanceof Error ? error : new Error("球队风采图片上传失败")
              );
            });
        }}
        onChange={({ file }) => {
          if (file.status === "error") message.error(file.error?.message ?? "球队风采图片上传失败");
        }}
        maxCount={1}
        showUploadList={false}
      >
        <div className="team-photo-upload-content">
          {previewUrl ? (
            <img className="team-photo-upload-preview" src={previewUrl} alt="球队风采预览" />
          ) : (
            <span className="team-photo-upload-placeholder">
              <ImagePlus size={30} />
            </span>
          )}
          <div>
            <strong>点击上传或拖入球队照片</strong>
            <span>支持 JPG、PNG、WEBP、GIF，最大 8MB</span>
          </div>
        </div>
      </Upload.Dragger>
      {value ? (
        <Button size="small" style={{ marginTop: 8 }} onClick={() => onChange?.(undefined)}>
          移除图片
        </Button>
      ) : null}
    </div>
  );
}

export default function TeamPhotosPage() {
  const { message } = App.useApp();
  const [form] = Form.useForm<TeamPhotoFormValues>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [photos, setPhotos] = useState<TeamPhoto[]>([]);
  const [drafts, setDrafts] = useState<Record<string, TeamPhotoDraft>>({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string>();

  async function load() {
    setLoading(true);
    try {
      setError(undefined);
      const rows = await requestJson<TeamPhoto[]>("/api/team-photos?all=1");
      setPhotos(rows);
      setDrafts(
        Object.fromEntries(
          rows.map((photo) => [
            photo.id,
            {
              caption: photo.caption ?? "",
              sortOrder: photo.sortOrder,
              isActive: photo.isActive
            }
          ])
        )
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "照片加载失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createPhoto(values: TeamPhotoFormValues) {
    setCreating(true);
    try {
      await requestJson<TeamPhoto>("/api/team-photos", {
        method: "POST",
        body: JSON.stringify({
          imageUrl: normalizeImageUrl(values.imageUrl),
          caption: values.caption?.trim() || null,
          sortOrder: values.sortOrder ?? photos.length + 1,
          isActive: values.isActive ?? true
        })
      });
      message.success("已保存球队风采照片");
      setOpen(false);
      form.resetFields();
      form.setFieldsValue({ sortOrder: photos.length + 2, isActive: true });
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "添加照片失败");
    } finally {
      setCreating(false);
    }
  }

  function updateDraft(id: string, patch: Partial<TeamPhotoDraft>) {
    setDrafts((current) => {
      const currentDraft = current[id] ?? {
        caption: "",
        sortOrder: 0,
        isActive: true
      };

      return {
        ...current,
        [id]: {
          ...currentDraft,
          ...patch
        }
      };
    });
  }

  async function savePhoto(photo: TeamPhoto) {
    const draft = drafts[photo.id];
    if (!draft) return;

    setSavingId(photo.id);
    try {
      await requestJson<TeamPhoto>(`/api/team-photos/${photo.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          caption: draft.caption?.trim() || null,
          sortOrder: draft.sortOrder,
          isActive: draft.isActive
        })
      });
      message.success("已更新球队风采照片");
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存照片失败");
    } finally {
      setSavingId(undefined);
    }
  }

  async function deletePhoto(photo: TeamPhoto) {
    await requestJson<{ ok: boolean }>(`/api/team-photos/${photo.id}`, {
      method: "DELETE"
    });
    message.success("已删除球队风采照片");
    await load();
  }

  const columns: ColumnsType<TeamPhoto> = [
    {
      title: "照片",
      width: 162,
      render: (_, photo) => (
        <img className="team-photo-thumb" src={getDisplayImageUrl(photo.imageUrl, "gallery")} alt={photo.caption ?? "球队风采"} />
      )
    },
    {
      title: "展示文案",
      render: (_, photo) => (
        <Input
          value={drafts[photo.id]?.caption ?? ""}
          aria-label="展示文案"
          maxLength={100}
          placeholder="例如：7.5 队内赛合影"
          onChange={(event) => updateDraft(photo.id, { caption: event.target.value })}
        />
      )
    },
    {
      title: "排序",
      width: 120,
      render: (_, photo) => (
        <InputNumber
          aria-label="排序"
          value={drafts[photo.id]?.sortOrder ?? 0}
          style={{ width: "100%" }}
          onChange={(value) => updateDraft(photo.id, { sortOrder: Number(value ?? 0) })}
        />
      )
    },
    {
      title: "前台展示",
      width: 120,
      render: (_, photo) => (
        <Switch
          aria-label="前台展示"
          checked={drafts[photo.id]?.isActive ?? true}
          checkedChildren="展示"
          unCheckedChildren="隐藏"
          onChange={(checked) => updateDraft(photo.id, { isActive: checked })}
        />
      )
    },
    {
      title: "操作",
      width: 170,
      render: (_, photo) => (
        <Space>
          <Button
            type="default"
            icon={<Save size={16} />}
            loading={savingId === photo.id}
            onClick={() => savePhoto(photo)}
          >
            保存
          </Button>
          <Popconfirm title="确定删除这张照片？" description={photo.caption || "删除后将从首页移除。"}
            okButtonProps={{ danger: true }} onConfirm={() => deletePhoto(photo).catch((error) => message.error(error.message))}>
            <Button type="text" danger aria-label="删除照片" icon={<Trash2 size={16} />} />
          </Popconfirm>
        </Space>
      )
    }
  ];

  return (
    <>
      <div className="page-title">
        <h1>球队风采</h1>
        <Button type="primary" icon={<ImagePlus size={16} />} disabled={loading} onClick={() => setOpen(true)}>新增照片</Button>
      </div>
      <Modal title="新增照片" width={620} open={open} footer={null} onCancel={() => setOpen(false)}>
        <Form
          form={form}
          layout="vertical"
          onFinish={createPhoto}
          initialValues={{ isActive: true, sortOrder: photos.length + 1 }}
        >
          <Form.Item name="imageUrl" label="照片" rules={[{ required: true, message: "请先上传照片" }]}>
            <TeamPhotoUpload />
          </Form.Item>
          <div className="form-grid">
            <Form.Item name="caption" label="展示文案">
              <Input maxLength={100} placeholder="例如：灵眸GPU 周末队内赛" />
            </Form.Item>
            <Form.Item name="sortOrder" label="排序">
              <InputNumber style={{ width: "100%" }} />
            </Form.Item>
            <Form.Item name="isActive" label="前台展示" valuePropName="checked">
              <Switch checkedChildren="展示" unCheckedChildren="隐藏" />
            </Form.Item>
          </div>
          <Button loading={creating} type="primary" htmlType="submit" icon={<ImagePlus size={16} />}>
            保存照片
          </Button>
        </Form>
      </Modal>

      <div className="section-panel">
        <div className="panel-heading">
          <h2>照片列表</h2>
          <span className="muted">共 {photos.length} 张，首页展示 {photos.filter((photo) => photo.isActive).length} 张</span>
        </div>
        {error && <Alert type="error" showIcon message={error} action={<Button onClick={load}>重试</Button>} />}
        <RecordTable
          rowKey="id" className="photos-list"
          loading={loading}
          columns={columns}
          dataSource={photos}
          scroll={{ x: 900 }}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          locale={{ emptyText: error ? "照片加载失败" : "还没有球队照片" }}
        />
      </div>
    </>
  );
}
