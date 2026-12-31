"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Alert, App, Button, Input, InputNumber, Popconfirm, Space, Switch, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ImagePlus, Save, Trash2, Undo2 } from "lucide-react";
import { AddTeamPhoto } from "@/components/AddTeamPhoto";
import { TeamCoverSettings } from "@/components/TeamCoverSettings";
import { RecordTable } from "@/components/RecordTable";
import { useAdminQuery } from "@/components/useAdminQuery";
import { ApiRequestError, getRequestErrorMessage, requestJson, type TeamPhoto } from "@/lib/client-types";
import { getDisplayImageUrl } from "@/lib/image-url";
import {
  discardPhotoDrafts, editPhotoDraft, mergePhotos, type PhotoDraft, type PhotoDrafts
} from "@/lib/team-photo-drafts";

export default function TeamPhotosPage() {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [drafts, setDrafts] = useState<PhotoDrafts>({});
  const [pendingAction, setPendingAction] = useState<string>();
  const list = useAdminQuery<TeamPhoto[]>("/api/team-photos?all=1", revision);
  const photos = list.data ?? [];
  const dirty = photos.filter((photo) => drafts[photo.id]);
  const stale = dirty.some((photo) => drafts[photo.id].version !== photo.updatedAt);
  const removed = list.data && Object.keys(drafts).length > dirty.length
    ? Object.keys(drafts).filter((id) => !photos.some((p) => p.id === id)) : [];
  const busy = list.loading || !!pendingAction;
  const pending = Object.keys(drafts).length;
  const retry = () => setRevision((n) => n + 1);

  useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  function change(photo: TeamPhoto, patch: Partial<PhotoDraft>) {
    setDrafts((old) => editPhotoDraft(old, photo, patch));
  }

  function discard(ids: string[]) {
    setDrafts((old) => discardPhotoDrafts(old, ids));
  }

  function reportError(error: unknown) {
    message.error(getRequestErrorMessage(error, "照片操作失败"));
    if (error instanceof ApiRequestError && [404, 409].includes(error.status)) retry();
  }

  async function save(rows: TeamPhoto[], action: string) {
    if (busy || !rows.length) return;
    const updates = rows.map(({ id }) => {
      const draft = drafts[id];
      return { id, ...draft, caption: draft.caption.trim() || null };
    });
    if (updates.some((item) => !Number.isInteger(item.sortOrder))) {
      message.error("排序请输入整数");
      return;
    }
    setPendingAction(action);
    try {
      const saved = updates.length === 1
        ? [await requestJson<TeamPhoto>(`/api/team-photos/${updates[0].id}`, {
            method: "PATCH", body: JSON.stringify(updates[0])
          })]
        : await requestJson<TeamPhoto[]>("/api/team-photos", { method: "PATCH", body: JSON.stringify({ updates }) });
      list.updateData((current) => mergePhotos(current, saved));
      discard(saved.map((photo) => photo.id));
      message.success(`已保存 ${saved.length} 张照片的修改`);
    } catch (error) {
      reportError(error);
    } finally {
      setPendingAction(undefined);
    }
  }

  async function remove(photo: TeamPhoto) {
    if (busy) return;
    setPendingAction(`remove:${photo.id}`);
    try {
      const query = new URLSearchParams({ version: photo.updatedAt });
      await requestJson(`/api/team-photos/${photo.id}?${query}`, { method: "DELETE" });
      list.updateData((current) => current.filter((item) => item.id !== photo.id));
      discard([photo.id]);
      message.success("已删除球队风采照片");
    } catch (error) {
      reportError(error);
    } finally {
      setPendingAction(undefined);
    }
  }

  const columns: ColumnsType<TeamPhoto> = [
    {
      title: "照片", width: 154,
      render: (_, photo) => (
        <Image unoptimized width={124} height={80} className="team-photo-thumb"
          src={getDisplayImageUrl(photo.imageUrl, "gallery")} alt={photo.caption || "球队风采"} />
      )
    },
    {
      title: "展示文案",
      render: (_, photo) => (
        <Input value={drafts[photo.id]?.caption ?? photo.caption ?? ""} aria-label="展示文案" disabled={busy}
          maxLength={100} placeholder="例如，队内赛合影" onChange={(event) => change(photo, { caption: event.target.value })} />
      )
    },
    {
      title: "排序", width: 102,
      render: (_, photo) => (
        <InputNumber aria-label="排序" disabled={busy} value={drafts[photo.id]?.sortOrder ?? photo.sortOrder}
          style={{ width: "100%" }} onChange={(value) => change(photo, { sortOrder: value ?? 0 })} />
      )
    },
    {
      title: "前台展示", width: 112,
      render: (_, photo) => (
        <Switch aria-label="前台展示" disabled={busy} checked={drafts[photo.id]?.isActive ?? photo.isActive}
          checkedChildren="展示" unCheckedChildren="隐藏" onChange={(isActive) => change(photo, { isActive })} />
      )
    },
    {
      title: "操作", width: 216,
      render: (_, photo) => {
        const draft = drafts[photo.id];
        const conflict = draft && draft.version !== photo.updatedAt;
        return (
          <Space wrap size={6}>
            {conflict ? (
              <Popconfirm title="服务器上的照片已更新"
                description={`最新文案“${photo.caption || "无"}”，排序 ${photo.sortOrder}，${photo.isActive ? "前台展示" : "已隐藏"}。保留编辑后仍需保存。`}
                okText="保留我的编辑" cancelText="取消" onConfirm={() => change(photo, { version: photo.updatedAt })}>
                <Button disabled={busy}>核对更新</Button>
              </Popconfirm>
            ) : (
              <Button icon={<Save size={16} />} disabled={busy || !draft} loading={pendingAction === `save:${photo.id}`}
                onClick={() => save([photo], `save:${photo.id}`)}>保存</Button>
            )}
            {draft && <Button disabled={busy} aria-label="撤销修改" title="撤销修改"
              icon={<Undo2 size={16} />} onClick={() => discard([photo.id])} />}
            <Popconfirm title="确定删除这张照片？" description={photo.caption || "删除后将从首页移除。"}
              okText="确认删除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => remove(photo)}>
              <Button type="text" danger aria-label="删除照片" disabled={busy} loading={pendingAction === `remove:${photo.id}`}
                icon={<Trash2 size={16} />} />
            </Popconfirm>
          </Space>
        );
      }
    }
  ];

  return (
    <>
      <div className="page-title">
        <h1>球队风采</h1>
        <div className="toolbar">
          {dirty.length > 0 && (
            <Button icon={<Save size={16} />} disabled={busy || stale} loading={pendingAction === "batch"}
              onClick={() => save(dirty, "batch")}>保存全部（{dirty.length}）</Button>
          )}
          <Button type="primary" icon={<ImagePlus size={16} />} disabled={busy || !list.data}
            onClick={() => setOpen(true)}>新增照片</Button>
        </div>
      </div>
      {open && <AddTeamPhoto nextOrder={(photos.at(-1)?.sortOrder ?? 0) + 1} onCancel={() => setOpen(false)}
        onSaved={(photo) => { list.updateData((current) => mergePhotos(current, [photo])); setOpen(false); }} />}
      <TeamCoverSettings photos={photos} disabled={busy || !list.data} refresh={retry} />
      {stale && <Alert type="warning" showIcon message="照片已被其他人修改，请核对更新或撤销本地修改。" />}
      {removed.map((id) => (
        <Alert key={id} type="warning" showIcon message="这张照片已被删除，未保存的文案仍可复制"
          description={drafts[id].caption || "无文案"} action={<Button onClick={() => discard([id])}>放弃草稿</Button>} />
      ))}
      <div className="section-panel">
        <div className="panel-heading">
          <h2>照片列表</h2>
          <span className="muted" role="status">
            {pending > 0 && <Tag color="gold">{pending} 张未保存</Tag>}
            共 {photos.length} 张，首页展示 {photos.filter((photo) => photo.isActive).length} 张
          </span>
        </div>
        {list.error && <Alert type="error" showIcon message={list.error} action={<Button onClick={retry}>重试</Button>} />}
        <RecordTable rowKey="id" className="photos-list" loading={list.loading} columns={columns}
          rowClassName={(row) => drafts[row.id] ? "photo-dirty" : ""}
          dataSource={photos} scroll={{ x: 870 }} pagination={{ pageSize: 8, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: list.error ? "照片加载失败" : "还没有球队照片" }} />
      </div>
    </>
  );
}
