"use client";

import Image from "next/image";
import { useState } from "react";
import { Alert, App, Button, Modal, Popconfirm, Space, Tag } from "antd";
import { Check, Images, RotateCcw, Upload } from "lucide-react";
import { ApiRequestError, getRequestErrorMessage, requestJson, type TeamPhoto, type TeamSetting } from "@/lib/client-types";
import { getDisplayImageUrl } from "@/lib/image-url";
import { AddTeamPhoto } from "./AddTeamPhoto";
import { TeamCoverPreview, TeamCoverPreviews } from "./TeamCoverPreview";
import { useAdminQuery } from "./useAdminQuery";

export function TeamCoverSettings({ photos, disabled, refresh }: {
  photos: TeamPhoto[]; disabled: boolean; refresh: () => void;
}) {
  const { message } = App.useApp();
  const [revision, setRevision] = useState(0);
  const settings = useAdminQuery<TeamSetting>("/api/team-settings", revision);
  const [dialog, setDialog] = useState<"pick" | "upload">();
  const [choice, setChoice] = useState<string>();
  const [saving, setSaving] = useState(false);
  const visible = photos.filter((photo) => photo.isActive);
  const saved = photos.find((photo) => photo.id === settings.data?.coverPhotoId);
  const uploaded = settings.data?.coverUrl;
  const current = uploaded || (saved?.isActive ? saved : visible[0])?.imageUrl;
  const selected = visible.find((photo) => photo.id === choice);
  const preview = getDisplayImageUrl(selected?.imageUrl, "cover");
  const busy = disabled || saving || settings.loading || !settings.data;

  async function save(coverPhotoId: string | null, coverUrl: string | null) {
    setSaving(true);
    try {
      const result = await requestJson<TeamSetting>("/api/team-settings", {
        method: "PATCH", body: JSON.stringify({ coverPhotoId, coverUrl })
      });
      settings.updateData(() => result);
      setDialog(undefined);
      message.success(coverPhotoId || coverUrl ? "已更新首页封面" : "已恢复自动选择封面");
    } catch (error) {
      message.error(getRequestErrorMessage(error, "封面保存失败"));
      if (error instanceof ApiRequestError && error.status === 409) {
        refresh();
        setRevision((n) => n + 1);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="section-panel cover-settings" aria-label="首页封面">
      <div>
        <h2>首页封面
          <Tag color="blue">{uploaded ? "独立上传" : saved?.isActive ? "已指定照片" : "自动选择"}</Tag>
        </h2>
        {settings.error ? (
          <Alert type="error" message={settings.error} action={<Button onClick={() => setRevision((n) => n + 1)}>重试</Button>} />
        ) : (
          <p className="muted">{uploaded ? "仅用于首页顶部，不会加入照片列表。" : saved?.isActive
            ? "封面已固定，调整相册排序不会更换封面。" : saved
              ? "指定的照片已隐藏，暂时使用自动选择。"
              : "默认使用第一张展示中的照片，也可以单独设置封面。"}</p>
        )}
        <Space wrap>
          <Button disabled={busy || !visible.length} icon={<Images size={16} />} onClick={() => {
            setChoice(saved?.isActive ? saved.id : visible[0]?.id);
            setDialog("pick");
          }}>从相册选择</Button>
          <Button disabled={busy} icon={<Upload size={16} />} onClick={() => setDialog("upload")}>上传封面</Button>
          {(saved || uploaded) && (
            <Popconfirm title="恢复自动选择封面？" description="首页将使用第一张展示中的照片。"
              okText="恢复自动" cancelText="取消" onConfirm={() => save(null, null)}>
              <Button disabled={busy} type="text" icon={<RotateCcw size={15} />}>恢复自动</Button>
            </Popconfirm>
          )}
        </Space>
      </div>
      <TeamCoverPreview src={getDisplayImageUrl(current, "cover")} />
      {dialog === "upload" && <AddTeamPhoto cover saveCover={(url) => save(null, url)} onCancel={() => setDialog(undefined)} />}
      {dialog === "pick" && (
        <Modal open centered width={720} title="从相册选择封面" okText="保存封面" cancelText="取消"
          confirmLoading={saving} okButtonProps={{ disabled: busy || !selected }}
          onCancel={() => { if (!saving) setDialog(undefined); }}
          onOk={() => selected && save(selected.id, null)}>
          {selected && <TeamCoverPreviews src={preview} />}
          <p className="muted">仅列出前台展示中的照片。选为封面不会改变相册排序。</p>
          <div className="cover-choices">
            {visible.map((photo, index) => (
              <button type="button" key={photo.id} aria-pressed={choice === photo.id} disabled={saving}
                onClick={() => setChoice(photo.id)}>
                <Image unoptimized src={getDisplayImageUrl(photo.imageUrl, "gallery")} width={180} height={120} alt="" />
                <span>{photo.caption || `照片 ${index + 1}`}</span>
                {choice === photo.id && <Check size={19} />}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </section>
  );
}
