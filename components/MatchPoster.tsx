"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Alert, Button, Modal, Segmented, Spin } from "antd";
import { Download, Handshake, ImageDown, Shield, Shirt, Target, ZoomIn, ZoomOut } from "lucide-react";
import { getDisplayImageUrl } from "@/lib/image-url";
import { internalTeamLabels, type InternalTeamColor } from "@/lib/internal-match";
import type { MatchPosterSummary } from "@/lib/stats/match-poster";

type PosterData = MatchPosterSummary & { logoUrl?: string | null };
type Report = {
  date: string;
  season?: { name: string };
  internalGames: {
    sectionNo: number;
    teamA: InternalTeamColor;
    teamB: InternalTeamColor;
    scoreA: number;
    scoreB: number;
  }[];
  poster?: PosterData;
};

const highlightIcons = { 本场射手: Target, 本场助攻: Handshake, 最佳后卫: Shield };

function PosterArt({ report, poster, format }: { report: Report; poster: PosterData; format: string }) {
  const champion = poster.standings.find((row) => row.rank === 1);
  const logo = getDisplayImageUrl(poster.logoUrl, "logo");
  return (
    <>
      <div className="poster-hero">
        <div className="poster-heading">
          {logo && <Image unoptimized loading="eager" src={logo} width={34} height={34} alt="" />}
          <b>灵眸GPU</b><span>赛后战报</span>
          <time>{report.date.slice(0, 10).replace(/-/g, ".")}</time>
        </div>
        <div className="poster-competition">{[report.season?.name, format].filter(Boolean).join(" · ")}</div>
        <strong className="poster-winner">
          {champion ? <>{internalTeamLabels[champion.teamColor]}<em>夺冠</em></> : "名次待核对"}
        </strong>
        {champion && (
          <div className="poster-shirt" data-team={champion.teamColor}>
            <Shirt size={114} strokeWidth={0.7} />
            <b>GPU</b>
          </div>
        )}
      </div>
      <div className="poster-standings">
        {poster.standings.map((row) => (
          <div key={row.teamColor}>
            <span>{row.rank ? "第 " + row.rank + " 名" : "待核对"}</span>
            <b className="team-kit" data-team={row.teamColor}>
              <Shirt size={22} strokeWidth={1.5} />{internalTeamLabels[row.teamColor]}
            </b>
            <strong>{row.matchPoints ?? "—"}<small>分</small></strong>
          </div>
        ))}
      </div>
      <div className="poster-scores">
        <div className="poster-title">分节比分<span>共 {report.internalGames.length} 节</span></div>
        <div className="poster-score-grid">
          {report.internalGames.map((game) => (
            <div key={game.sectionNo}>
              <span>第{game.sectionNo}节</span>
              <b>{internalTeamLabels[game.teamA]}</b>
              <strong>{game.scoreA} ∶ {game.scoreB}</strong>
              <b>{internalTeamLabels[game.teamB]}</b>
            </div>
          ))}
        </div>
      </div>
      {poster.highlights.length > 0 && (
        <div className="poster-highlights">
          <div className="poster-title">本场亮点</div>
          {poster.highlights.map(({ label, names, score }) => {
            const Icon = highlightIcons[label];
            return (
              <div key={label} className="poster-highlight">
                <span><Icon size={21} />{label}</span>
                <strong>
                  {names.map((name, index) => (
                    <span key={index}>{name}{index < names.length - 1 ? "、" : ""}</span>
                  ))}
                </strong>
                {score && <b>{score}</b>}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

type RenderedImage = { url: string; width: number; height: number };
type ClassicReport = { render: () => Promise<RenderedImage>; filename: string };
type ImageVersion = "poster" | "classic";

function PosterPreview({ report, poster, classic }: { report: Report; poster: PosterData; classic: ClassicReport }) {
  const art = useRef<HTMLDivElement>(null);
  const [version, setVersion] = useState<ImageVersion>("poster");
  const [images, setImages] = useState<Partial<Record<ImageVersion, RenderedImage>>>({});
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const format = poster.standings.length === 4 ? "四队队内赛" : "三队队内赛";
  const isClassic = version === "classic";
  const label = isClassic ? "战报" : "海报";
  const preview = images[version];
  const filename = isClassic ? classic.filename : ["灵眸GPU", report.date.slice(0, 10), format, "海报.png"].join("-");
  const renderClassic = classic.render;

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    async function render() {
      if (version === "classic") return renderClassic();
      await document.fonts.ready;
      const card = art.current;
      if (!card || cancelled) return;
      const logo = card.querySelector("img");
      if (logo) {
        try {
          await logo.decode();
        } catch {
          logo.hidden = true;
        }
      }
      if (cancelled) return;
      const { toPng } = await import("html-to-image");
      const height = card.scrollHeight;
      const image = await toPng(card, {
        width: 540, height, pixelRatio: 2, skipFonts: true,
        backgroundColor: "#ffffff", filter: (node) => !node.hidden
      });
      if (!image.startsWith("data:image/png")) throw new Error("海报生成失败");
      return { url: image, width: 1080, height: height * 2 };
    }
    render().then((image) => {
      if (image && !cancelled) setImages((previous) => ({ ...previous, [version]: image }));
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [attempt, renderClassic, report, preview, version]);

  return (
    <>
      <Segmented<ImageVersion> block className="poster-version" value={version}
        options={[
          { label: "新版海报 · 竖版", value: "poster" },
          { label: "经典战报 · 横版", value: "classic" }
        ]}
        onChange={(next) => { setVersion(next); setZoomed(false); setFailed(false); }}
      />
      {!isClassic && (
        <div className="report-offscreen" aria-hidden="true">
          <div ref={art} className="match-poster">
            <PosterArt report={report} poster={poster} format={format} />
          </div>
        </div>
      )}
      {failed ? (
        <Alert type="error" message={label + "生成失败，请重试"} action={
          <Button onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>重新生成</Button>
        } />
      ) : !preview ? <div className="poster-loading" role="status"><Spin />正在生成{label}…</div> : (
        <>
          <div className={"poster-preview" + (zoomed ? " is-zoomed" : "")}>
            <Image unoptimized loading="eager" src={preview.url} width={preview.width} height={preview.height}
              alt={format + (isClassic ? "经典战报" : "赛后海报")} />
          </div>
          <div className="poster-buttons">
            <Button icon={zoomed ? <ZoomOut size={17} /> : <ZoomIn size={17} />}
              onClick={() => setZoomed(!zoomed)}>{zoomed ? "还原" : "放大"}</Button>
            <Button type="primary" href={preview.url} download={filename} icon={<Download size={17} />}>保存{label}</Button>
          </div>
          <p className="poster-tip">如无法下载，可长按上方图片保存。</p>
        </>
      )}
    </>
  );
}

export function MatchPoster({ report, disabled, classic }: { report?: Report; disabled: boolean; classic: ClassicReport }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="primary" icon={<ImageDown size={16} />} disabled={disabled || !report?.poster}
        onClick={() => setOpen(true)}>生成海报</Button>
      <Modal title="赛后海报" className="poster-dialog" width={580} footer={null} centered
        open={open} onCancel={() => setOpen(false)} destroyOnClose>
        {report?.poster && <PosterPreview report={report} poster={report.poster} classic={classic} />}
      </Modal>
    </>
  );
}
