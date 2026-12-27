"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Modal, Spin } from "antd";
import {
  ChevronLeft, ChevronRight, Download, ExternalLink, ImageOff, Images, RotateCw, ZoomIn, ZoomOut
} from "lucide-react";
import type { TeamPhoto } from "@/lib/client-types";
import { getDisplayImageUrl } from "@/lib/image-url";

const previewLimit = 7;

function Thumbnail({ photo }: { photo: TeamPhoto }) {
  const [failed, setFailed] = useState(false);
  const src = getDisplayImageUrl(photo.imageUrl, "gallery");
  if (!src || failed) return <span className="gallery-placeholder"><ImageOff size={22} />缩略图不可用</span>;
  return <Image unoptimized width={640} height={640} src={src} loading="lazy" alt="" onError={() => setFailed(true)} />;
}

function PhotoFrame({ photo, onStep }: { photo: TeamPhoto; onStep: (step: number) => void }) {
  const src = getDisplayImageUrl(photo.imageUrl);
  const [state, setState] = useState<"loading" | "ready" | "failed">(src ? "loading" : "failed");
  const [zoomed, setZoomed] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | undefined>(undefined);
  const extension = photo.imageUrl.match(/\.(jpe?g|png|webp|gif)(?:[?#]|$)/i)?.[1];

  useEffect(() => {
    const viewport = frame.current;
    const image = viewport?.querySelector("img");
    if (!viewport || !image || !zoomed) return;
    function zoom() {
      if (!viewport || !image) return;
      const { clientWidth, clientHeight } = viewport;
      const scale = 2.5 * Math.min(clientWidth / image.naturalWidth, clientHeight / image.naturalHeight);
      image.style.width = Math.max(clientWidth, image.naturalWidth * scale) + "px";
      image.style.height = Math.max(clientHeight, image.naturalHeight * scale) + "px";
      viewport.scrollLeft = (viewport.scrollWidth - clientWidth) / 2;
      viewport.scrollTop = (viewport.scrollHeight - clientHeight) / 2;
    }
    zoom();
    window.addEventListener("resize", zoom);
    return () => {
      window.removeEventListener("resize", zoom);
      image.style.width = "";
      image.style.height = "";
    };
  }, [zoomed]);

  return (
    <>
      <div ref={frame} className={"gallery-stage" + (zoomed ? " is-zoomed" : "")}
        onTouchStart={({ touches }) => {
          touch.current = !zoomed && touches.length === 1 && (window.visualViewport?.scale ?? 1) <= 1
            ? { x: touches[0].clientX, y: touches[0].clientY } : undefined;
        }}
        onTouchCancel={() => { touch.current = undefined; }}
        onTouchEnd={({ changedTouches }) => {
          const start = touch.current;
          touch.current = undefined;
          if (!start || !changedTouches.length || zoomed) return;
          const dx = changedTouches[0].clientX - start.x;
          const dy = changedTouches[0].clientY - start.y;
          if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.3) onStep(dx < 0 ? 1 : -1);
        }}>
        {state === "failed" ? (
          <div className="gallery-feedback" role="alert">
            <ImageOff size={32} />原图加载失败
            {src && <button type="button" onClick={() => setState("loading")}><RotateCw size={16} />重新加载</button>}
          </div>
        ) : (
          <>
            {state === "loading" && <div className="gallery-feedback" role="status"><Spin />正在加载原图…</div>}
            <Image unoptimized fill loading="eager" src={src} alt={photo.caption || "球队风采"} draggable={false}
              onLoad={() => setState("ready")} onError={() => setState("failed")} />
          </>
        )}
      </div>
      <div className="gallery-details">
        {photo.caption && <p>{photo.caption}</p>}
        {state === "ready" && (
          <>
            <div className="gallery-tools">
              <button type="button" onClick={() => setZoomed(!zoomed)}>
                {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}{zoomed ? "还原" : "放大"}
              </button>
              <a href={src} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} />打开原图</a>
              <a href={src} download={"灵眸GPU-" + photo.id + (extension ? "." + extension : "")}
                target="_blank" rel="noopener noreferrer" className="gallery-save">
                <Download size={18} />保存图片
              </a>
            </div>
            <small>如无法下载，可打开原图后长按保存。</small>
          </>
        )}
      </div>
    </>
  );
}

export function TeamGallery({ photos }: { photos: TeamPhoto[] }) {
  const [showAll, setShowAll] = useState(false);
  const [photoId, setPhotoId] = useState<string>();
  const albumGrid = useRef<HTMLDivElement>(null);
  const albumPosition = useRef<number | undefined>(undefined);
  const index = photos.findIndex((photo) => photo.id === photoId);
  const current = photos[index];
  const remaining = photos.length - previewLimit;

  function viewPhoto(id: string, preview: boolean) {
    albumPosition.current = preview ? undefined : albumGrid.current?.scrollTop;
    setPhotoId(id);
  }

  function restoreAlbumPosition() {
    // Restore the position after the viewer releases focus back to the original thumbnail.
    if (albumGrid.current && albumPosition.current !== undefined) {
      albumGrid.current.scrollTop = albumPosition.current;
    }
    albumPosition.current = undefined;
  }

  const step = useCallback((delta: number) => {
    setPhotoId((id) => {
      const from = photos.findIndex((photo) => photo.id === id);
      return photos[from + delta]?.id ?? id;
    });
  }, [photos]);

  useEffect(() => {
    if (!current && !showAll) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (current) setPhotoId(undefined);
        else setShowAll(false);
        return;
      }
      if (!current || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [current, showAll, step]);

  function tile(photo: TeamPhoto, i: number, preview: boolean) {
    return (
      <div key={photo.id} className={"public-gallery-item" + (preview && !i ? " public-gallery-featured" : "")}>
        <button type="button" className="gallery-thumbnail" onClick={() => viewPhoto(photo.id, preview)}
          aria-label={"查看第 " + (i + 1) + " 张" + (photo.caption ? "，" + photo.caption : "")}>
          <Thumbnail key={photo.imageUrl} photo={photo} />
          {photo.caption && <><span className="public-gallery-shade" /><strong>{photo.caption}</strong></>}
        </button>
        {preview && i === previewLimit - 1 && remaining > 0 && (
          <button type="button" className="public-gallery-more" onClick={() => setShowAll(true)}
            aria-label={"还有 " + remaining + " 张，查看全部照片"}>+{remaining}</button>
        )}
      </div>
    );
  }

  return (
    <section className="public-section" id="gallery">
      <div className="public-section-heading">
        <div><h2>球队风采</h2><p>比赛、训练和聚会中的精彩瞬间。</p></div>
        {photos.length > 0 && (
          <button className="gallery-open" type="button" onClick={() => setShowAll(true)}>
            查看全部 {photos.length} 张<ChevronRight size={17} />
          </button>
        )}
      </div>
      {photos.length ? (
        <div className="public-gallery-grid" data-count={Math.min(photos.length, previewLimit)}>
          {photos.slice(0, previewLimit).map((photo, i) => tile(photo, i, true))}
        </div>
      ) : (
        <div className="public-gallery-empty"><Images size={34} /><strong>球队精彩瞬间正在整理</strong><span>比赛、训练和聚会照片会展示在这里</span></div>
      )}
      <Modal title={"全部照片 · " + photos.length + " 张"} centered width={960} className="gallery-album"
        open={showAll} onCancel={() => setShowAll(false)} keyboard={false} footer={null} destroyOnClose>
        {showAll && <div ref={albumGrid} className="gallery-album-grid">{photos.map((photo, i) => tile(photo, i, false))}</div>}
      </Modal>
      <Modal rootClassName="gallery-viewer" width="100%" open={!!current} keyboard={false} footer={null} destroyOnClose
        onCancel={() => setPhotoId(undefined)} afterClose={restoreAlbumPosition}
        title={<span aria-live="polite">球队风采　{index + 1} / {photos.length}</span>}>
        {current && (
          <>
            <PhotoFrame key={current.id} photo={current} onStep={step} />
            {photos.length > 1 && (
              <div className="gallery-steps">
                <button type="button" aria-label="上一张" disabled={index === 0} onClick={() => step(-1)}><ChevronLeft /></button>
                <button type="button" aria-label="下一张" disabled={index === photos.length - 1} onClick={() => step(1)}><ChevronRight /></button>
              </div>
            )}
          </>
        )}
      </Modal>
    </section>
  );
}
