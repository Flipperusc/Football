"use client";

import { useMemo, useRef, useState } from "react";
import { Alert, App, Button, Input, Modal, Pagination, Tag } from "antd";
import { FileSearch, Trash2 } from "lucide-react";
import { getRequestErrorMessage, requestJson, type Player } from "@/lib/client-types";
import { useElapsedSeconds } from "@/lib/use-elapsed-seconds";
import {
  occupiedPlayerNames, previewImport, type EditableCandidate, type ImportCandidate, type ImportReceipt
} from "@/lib/player-import-preview";

type ParseResponse = { parsed: { players: ImportCandidate[] }; usedFallback: boolean };
const pageSize = 8;

export function PlayerBulkImport({ open, players, onClose, onImported }: {
  open: boolean;
  players?: Player[];
  onClose: () => void;
  onImported: (result: ImportReceipt) => void;
}) {
  const { message } = App.useApp();
  const [rawText, setRawText] = useState("");
  const [source, setSource] = useState<string>();
  const [rows, setRows] = useState<EditableCandidate[]>([]);
  const [recognizing, setRecognizing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(1);
  const summary = useRef<HTMLDivElement>(null);
  const elapsed = useElapsedSeconds(recognizing);
  const busy = recognizing || importing;
  const stale = source !== undefined && rawText !== source;
  const owners = useMemo(() => occupiedPlayerNames(open ? players ?? [] : []), [players, open]);
  const { preview, names } = useMemo(() => previewImport(rows, owners), [rows, owners]);
  const current = Math.min(page, Math.ceil(rows.length / pageSize) || 1);
  const offset = (current - 1) * pageSize;

  async function recognizePlayers() {
    if (busy || !rawText.trim()) return;
    setRecognizing(true);
    setError(undefined);
    try {
      const result = await requestJson<ParseResponse>("/api/players/parse", {
        method: "POST", body: JSON.stringify({ rawText })
      });
      setRows(result.parsed.players.map((player, key) => ({ ...player, key, recognizedName: player.name })));
      setSource(rawText);
      setPage(1);
      message.success(`${result.usedFallback ? "本地规则" : "DeepSeek"} 已识别 ${result.parsed.players.length} 名球员`);
    } catch (cause) {
      setError(getRequestErrorMessage(cause, "识别球员名单失败"));
    } finally {
      setRecognizing(false);
    }
  }

  async function importPlayers() {
    if (busy || stale || !names.length) return;
    setImporting(true);
    setError(undefined);
    try {
      const receipt = await requestJson<ImportReceipt>("/api/players/bulk?view=summary", {
        method: "POST", body: JSON.stringify({ players: names.map((name) => ({ name })) })
      });
      if (!receipt.skipped.length) message.success(`已导入 ${receipt.createdCount} 名球员`);
      setRows([]);
      setRawText("");
      setSource(undefined);
      onImported(receipt);
    } catch (cause) {
      setError(getRequestErrorMessage(cause, "导入失败，请先核对球员名单"));
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal title="批量录入球员" open={open} width={640} onCancel={() => { if (!importing) onClose(); }}
      closable={!importing} maskClosable={!importing} cancelText="关闭" okText="导入新球员"
      okButtonProps={{ disabled: busy || stale || !names.length }} cancelButtonProps={{ disabled: importing }}
      confirmLoading={importing} onOk={() => void importPlayers()}>
      <div className="player-import">
        <label htmlFor="import-list">球员名单<span className="muted">每行一人，识别后可修改姓名</span></label>
        <Input.TextArea id="import-list" aria-label="球员名单" rows={4} disabled={busy} value={rawText}
          onChange={(event) => { setRawText(event.target.value); setError(undefined); }}
          placeholder={"宇哥\n小林\nAD钙\nBOBO"} />
        <div className="toolbar">
          <Button icon={<FileSearch size={16} />} loading={recognizing}
            disabled={busy || !rawText.trim()} onClick={recognizePlayers}>一键识别球员名单</Button>
          {stale && <Button disabled={busy} onClick={() => { setRawText(source); setError(undefined); }}>
            恢复原名单
          </Button>}
        </div>
        {recognizing && <Alert type="info" showIcon
          message={`正在识别球员名单，已等待 ${elapsed} 秒`}
          description={elapsed >= 45 ? "首次请求时间较长，系统可能正在重试。" : "最长约 90 秒，请勿重复提交。"} />}
        {error && <Alert type="error" showIcon message={error} />}
        {stale && !recognizing && <Alert type="warning" showIcon message="名单已修改，请重新识别或恢复原名单" />}
        {source !== undefined && !stale && !rows.length && !recognizing &&
          <Alert type="info" showIcon message="当前没有可核对的球员，请检查原文后重新识别" />}
        {rows.length > 0 && <>
          <div className="import-summary" role="status" ref={summary}>
            <strong>{stale ? "原核对结果" : `${names.length} 名待导入`}</strong>
            <span>{stale ? "暂不可导入" : `共 ${rows.length} 行，跳过 ${rows.length - names.length} 行`}</span>
          </div>
          <ol className="import-preview" aria-label="核对名单" start={offset + 1}>
            {preview.slice(offset, offset + pageSize).map((row, index) => {
              const label = `第 ${offset + index + 1} 行`;
              return <li key={row.key}>
                <span className="muted" aria-hidden>{offset + index + 1}</span>
                <Input aria-label={label + "球员姓名"} value={row.name} disabled={busy || stale}
                  onChange={(event) => {
                    const name = event.target.value;
                    setRows((all) => all.map((item) => item.key === row.key ? { ...item, name } : item));
                  }} />
                <Tag color={row.skip ? "default" : "green"}>{row.skip ?? "待导入"}</Tag>
                <Button type="text" danger disabled={busy || stale} icon={<Trash2 size={16} />}
                  aria-label={"移除" + label} onClick={() => setRows((all) => all.filter((item) => item.key !== row.key))} />
              </li>;
            })}
          </ol>
          <Pagination size="small" current={current} pageSize={pageSize} total={rows.length}
            hideOnSinglePage showSizeChanger={false}
            onChange={(next) => { setPage(next); summary.current?.scrollIntoView({ block: "nearest" }); }} />
        </>}
      </div>
    </Modal>
  );
}
