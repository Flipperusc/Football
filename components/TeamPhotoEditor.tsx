"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { App, Button, Spin, Upload } from "antd";
import { ImagePlus, Move, RotateCcw, ZoomIn } from "lucide-react";
import { adminImages, imageInputError, imageRequirements } from "@/lib/admin-images";
import { clamp, cropPhoto, fullPhoto, photoPosition } from "@/lib/team-photo-crop";
import type { PhotoSelection } from "@/lib/upload-team-photo";
import { TeamCoverPreviews } from "./TeamCoverPreview";

const ratios = [
  ["原比例", 0], ["1:1", 1], ["3:4", 3 / 4], ["4:3", 4 / 3], ["16:9", 16 / 9], ["封面 3:1", 3]
] as const;

type View = { ratio: number; zoom: number; x: number; y: number };
const centered = (ratio: number): View => ({ ratio, zoom: 1, x: 0.5, y: 0.5 });

function select(file: File, image: HTMLImageElement, view: View) {
  const full = fullPhoto(image);
  return { file, image, crop: cropPhoto(full, view.ratio || full.width / full.height, view.zoom, view.x, view.y) };
}

export function TeamPhotoEditor({ cover, disabled, value, onChange }: {
  cover: boolean; disabled: boolean; value?: PhotoSelection; onChange: (photo?: PhotoSelection) => void;
}) {
  const { message } = App.useApp();
  const [file, setFile] = useState<File>();
  const [view, setView] = useState(() => centered(cover ? 3 : 0));
  const drag = useRef<{ id: number; left: number; top: number; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!file) return;
    const image = new window.Image();
    const url = URL.createObjectURL(file);
    image.onload = () => onChange(select(file, image, centered(cover ? 3 : 0)));
    image.onerror = () => {
      message.error("无法预览这张照片，请检查文件格式后重新选择");
      setFile(undefined);
    };
    image.src = url;
    return () => {
      image.onload = image.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [file, cover, message, onChange]);

  if (!value) {
    return (
      <Upload.Dragger accept={adminImages["team-photo"].accept.join(",")} maxCount={1}
        disabled={disabled || !!file} showUploadList={false} beforeUpload={(next, list) => {
          if (next !== list[0]) return Upload.LIST_IGNORE;
          const error = imageInputError("team-photo", next);
          if (error) message.error(error);
          else setFile(next);
          return Upload.LIST_IGNORE;
        }}>
        <div className="team-photo-upload-content">
          <span className="team-photo-upload-placeholder">{file ? <Spin /> : <ImagePlus size={30} />}</span>
          <div>
            <strong>{file ? "正在读取照片…" : "点击选择或拖入照片"}</strong>
            <span>{imageRequirements("team-photo")}，可在上传前裁剪</span>
          </div>
        </div>
      </Upload.Dragger>
    );
  }

  const { image, crop } = value;
  const full = fullPhoto(image);
  const ratio = crop.width / crop.height;
  const cropped = full.width !== crop.width || full.height !== crop.height;
  function update(next: View) {
    if (disabled || !value) return;
    setView(next);
    onChange(select(value.file, value.image, next));
  }

  return (
    <div className="photo-editor">
      <div className="photo-editor-tools">
        <div role="group" aria-label="裁剪比例">
          {ratios.map(([label, aspect]) => (
            <Button key={label} aria-pressed={view.ratio === aspect} disabled={disabled}
              type={view.ratio === aspect ? "primary" : "default"} onClick={() => update(centered(aspect))}>
              {label}
            </Button>
          ))}
        </div>
        <Button type="text" disabled={disabled} onClick={() => {
          setFile(undefined);
          setView(centered(cover ? 3 : 0));
          onChange(undefined);
        }}>重新选图</Button>
      </div>
      <div className="photo-workspace">
        <div className="photo-crop" role="group" aria-label="裁剪区域，可拖动或用方向键调整位置"
          tabIndex={disabled ? -1 : 0} data-movable={cropped && !disabled}
          style={{ aspectRatio: ratio, width: `min(100%, ${ratio * 280}px, ${ratio * 32}dvh)` }}
          onPointerDown={(event) => {
            if (disabled || !cropped || !event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id: event.pointerId, left: event.clientX, top: event.clientY, x: view.x, y: view.y };
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (!start || start.id !== event.pointerId) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            const dx = (event.clientX - start.left) * crop.width / bounds.width;
            const dy = (event.clientY - start.top) * crop.height / bounds.height;
            update({
              ...view,
              x: full.width === crop.width ? 0.5 : clamp(start.x - dx / (full.width - crop.width), 1),
              y: full.height === crop.height ? 0.5 : clamp(start.y - dy / (full.height - crop.height), 1)
            });
          }}
          onKeyDown={(event) => {
            const dx = event.key === "ArrowLeft" ? 1 : event.key === "ArrowRight" ? -1 : 0;
            const dy = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
            if (!cropped || !(dx || dy)) return;
            event.preventDefault();
            update({ ...view, x: clamp(view.x + dx * 0.05, 1), y: clamp(view.y + dy * 0.05, 1) });
          }}>
          <Image unoptimized src={image.src} width={full.width} height={full.height} draggable={false}
            alt="裁剪预览" style={photoPosition(full, crop)} />
        </div>
      </div>
      <div className="photo-zoom">
        <ZoomIn size={17} />
        <input type="range" min={1} max={4} step={0.05} value={view.zoom} disabled={disabled}
          aria-label="缩放照片" onChange={(event) => update({ ...view, zoom: event.target.valueAsNumber })} />
        <span>{Math.round(view.zoom * 100)}%</span>
        <Button disabled={disabled} icon={<RotateCcw size={15} />} onClick={() => update(centered(0))}>恢复原图</Button>
      </div>
      <div className="photo-crop-note">
        <span><Move size={14} />{cropped ? "拖动照片调整位置" : "调整比例或放大后可拖动"}</span>
        <span>{cropped ? "裁剪后" : "原图"} {crop.width} × {crop.height}</span>
      </div>
      {cropped && ["image/gif", "image/webp"].includes(value.file.type) &&
        <span className="warning-text">裁剪会保存为静态图片。如需保留动画，请恢复原图。</span>}
      {cover && <TeamCoverPreviews selection={value} />}
    </div>
  );
}
