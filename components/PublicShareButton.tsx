"use client";

import { App, Input } from "antd";
import { Share2 } from "lucide-react";
import { publicSelection, sharePublicLink } from "@/lib/public-share";

export function PublicShareButton({ seasonId, ranking, description, playerId }: {
  seasonId?: string;
  ranking: string;
  description: string;
  playerId?: string;
}) {
  const { message, modal } = App.useApp();
  const subject = playerId ? "球员档案" : "榜单";

  async function share() {
    const link = new URL("/", window.location.origin);
    link.search = publicSelection(seasonId, ranking, playerId).toString();
    link.hash = "rankings";
    const action = await sharePublicLink({ title: "灵眸GPU · " + subject, text: description, url: link.href });
    if (action === "copied") message.success(subject + "链接已复制");
    if (action === "manual") {
      modal.info({
        title: "复制" + subject + "链接",
        content: (
          <label>
            浏览器无法自动复制，请选中链接后复制。
            <Input value={link.href} aria-label={subject + "链接"} readOnly onFocus={event => event.currentTarget.select()} />
          </label>
        ),
        okText: "完成",
        centered: true
      });
    }
  }

  return (
    <button type="button" className="public-share-button" aria-label={"分享" + subject} title={"分享" + subject} onClick={share}>
      <Share2 size={17} aria-hidden />{!playerId && <span>分享</span>}
    </button>
  );
}
