"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { App, Button, Upload } from "antd";
import { ImagePlus } from "lucide-react";
import { adminImages, imageInputError, imageRequirements, type AdminImageKind } from "@/lib/admin-images";
import { getRequestErrorMessage, requestJson } from "@/lib/client-types";
import { getDisplayImageUrl, normalizeImageUrl } from "@/lib/image-url";

type Props = {
  kind: AdminImageKind;
  value?: string | null;
  onChange?: (url?: string) => void;
  disabled?: boolean;
  uploading: boolean;
  onUploading: (busy: boolean) => void;
};

const styles = {
  "player-avatar": { prefix: "avatar", width: 64, height: 64, alt: "球员头像" },
  "team-logo": { prefix: "team-logo", width: 80, height: 80, alt: "球队 Logo 预览" },
  "team-photo": { prefix: "team-photo", width: 160, height: 112, alt: "球队风采预览" }
};

export function AdminImageUpload({ kind, value, onChange, disabled, uploading, onUploading }: Props) {
  const { message } = App.useApp();
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const { prefix, width, height, alt } = styles[kind];
  const spec = adminImages[kind];
  const src = getDisplayImageUrl(value, spec.variants[0]);
  return (
    <div className={prefix + "-upload-field"}>
      <Upload.Dragger
        accept={spec.accept.join(",")}
        disabled={disabled || uploading}
        maxCount={1}
        showUploadList={false}
        beforeUpload={(file, files) => {
          if (file.uid !== files[0].uid || current.current) return Upload.LIST_IGNORE;
          const error = imageInputError(kind, file);
          if (!error) return true;
          message.error(error);
          return Upload.LIST_IGNORE;
        }}
        customRequest={async ({ file, onSuccess, onError }) => {
          if (!(file instanceof File) || current.current) {
            onError?.(new Error("请一次选择一张本地图片"));
            return;
          }
          const controller = new AbortController();
          current.current = controller;
          onUploading(true);
          try {
            const body = new FormData();
            body.append("file", file);
            const result = await requestJson<{ url: string }>("/api/uploads/" + kind, {
              method: "POST", signal: controller.signal, body
            });
            if (controller.signal.aborted) return;
            onChange?.(normalizeImageUrl(result.url));
            onSuccess?.(result);
          } catch (error) {
            if (controller.signal.aborted) return;
            const reason = getRequestErrorMessage(error, "上传失败，请重试");
            onError?.(new Error(reason));
            message.error(reason);
          } finally {
            current.current = null;
            if (!controller.signal.aborted) onUploading(false);
          }
        }}
      >
        <div className={prefix + "-upload-content"}>
          {src ? (
            <Image unoptimized className={prefix + "-upload-preview"} src={src} width={width} height={height} alt={alt} />
          ) : (
            <span className={prefix + "-upload-placeholder"}><ImagePlus size={30} /></span>
          )}
          <div>
            <strong>{uploading ? "正在上传图片…" : "点击上传或拖入" + spec.label}</strong>
            <span>{kind === "team-logo" ? "建议使用正方形图片，" : ""}{imageRequirements(kind)}</span>
          </div>
        </div>
      </Upload.Dragger>
      {value && kind !== "team-logo" && (
        <Button size="small" disabled={disabled || uploading} onClick={() => onChange?.(undefined)}>
          {kind === "player-avatar" ? "移除头像" : "移除图片"}
        </Button>
      )}
    </div>
  );
}
