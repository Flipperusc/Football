"use client";

import { useState } from "react";
import Image from "next/image";
import { App, Button, Space, Upload } from "antd";
import { ImagePlus, Save, Undo2 } from "lucide-react";
import { getRequestErrorMessage, requestJson, type TeamSetting } from "@/lib/client-types";
import { getDisplayImageUrl, normalizeImageUrl } from "@/lib/image-url";

type LogoProps = {
  saved: string | null;
  disabled: boolean;
  onSaved: (url: string | null) => void;
};

export function TeamLogoSettings({ saved, disabled, onSaved }: LogoProps) {
  const { message } = App.useApp();
  // undefined means untouched, null is an explicit request to remove the current logo.
  const [draft, setDraft] = useState<string | null>();
  const [busy, setBusy] = useState<"upload" | "save">();
  const value = draft === undefined ? saved : draft;
  const preview = getDisplayImageUrl(value, "logo");
  const dirty = value !== saved;

  async function save() {
    if (busy || !dirty || disabled) return;
    setBusy("save");
    try {
      const result = await requestJson<TeamSetting>("/api/team-settings", {
        method: "PATCH",
        body: JSON.stringify({ logoUrl: value })
      });
      onSaved(result.logoUrl ?? null);
      setDraft(undefined);
      message.success("球队 Logo 已保存并同步到首页");
    } catch (error) {
      message.error(getRequestErrorMessage(error, "保存失败，请重试"));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="section-panel team-brand-settings-panel">
      <div>
        <h2>球队 Logo</h2>
        <p className="muted" role="status">
          {busy === "upload" ? "正在上传图片…" : dirty
            ? value ? "新图片尚未保存，保存后同步到首页和导航。" : "保存后将恢复默认图标。"
            : "保存后会同步显示在球队首页和顶部导航。"}
        </p>
        <Space wrap>
          <Button type="primary" icon={<Save size={16} />} loading={busy === "save"}
            disabled={disabled || !dirty || busy === "upload"} onClick={save}>保存 Logo</Button>
          {dirty && <Button icon={<Undo2 size={16} />} disabled={!!busy} onClick={() => setDraft(undefined)}>撤销</Button>}
          {value && <Button disabled={disabled || !!busy} onClick={() => setDraft(null)}>移除 Logo</Button>}
        </Space>
      </div>
      <Upload.Dragger
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled || !!busy}
        maxCount={1}
        showUploadList={false}
        beforeUpload={(file, files) => {
          if (file !== files[0]) return Upload.LIST_IGNORE;
          if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 4 * 1024 * 1024) {
            message.error("请选择不超过 4MB 的 JPG、PNG 或 WEBP 图片");
            return Upload.LIST_IGNORE;
          }
          return true;
        }}
        customRequest={async ({ file, onSuccess, onError }) => {
          if (!(file instanceof File)) {
            onError?.(new Error("请选择本地图片文件"));
            return;
          }
          const body = new FormData();
          body.append("file", file);
          setBusy("upload");
          try {
            const result = await requestJson<{ url: string }>("/api/uploads/team-logo", { method: "POST", body });
            setDraft(normalizeImageUrl(result.url));
            onSuccess?.(result);
          } catch (error) {
            const reason = getRequestErrorMessage(error, "上传失败，请重试");
            onError?.(new Error(reason));
            message.error(reason);
          } finally {
            setBusy(undefined);
          }
        }}
      >
        <div className="team-logo-upload-content">
          {preview ? (
            <Image unoptimized src={preview} width={80} height={80} alt="球队 Logo 预览" />
          ) : (
            <span className="team-logo-upload-placeholder"><ImagePlus size={30} /></span>
          )}
          <div>
            <strong>点击上传或拖入球队 Logo</strong>
            <span>建议使用正方形图片，支持 JPG、PNG、WEBP，最大 4MB</span>
          </div>
        </div>
      </Upload.Dragger>
    </section>
  );
}
