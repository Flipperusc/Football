"use client";

import { Suspense, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Form, Input, Select, Spin, Upload as AntUpload } from "antd";
import { Plus, Save, Upload, Wand2, UsersRound } from "lucide-react";
import type { MatchDay, TrialIdentityChoice, TrialResolutionResponse } from "@/lib/client-types";
import { ApiRequestError, getRequestErrorMessage, requestJson } from "@/lib/client-types";
import { localDate } from "@/lib/season-dates";
import { matchRosterError } from "@/lib/matchday-roster";
import { MatchEntryLoader, type EntryData } from "./MatchEntryLoader";
import { selectSeasonId } from "./useAdminQuery";
import { useElapsedSeconds } from "@/lib/use-elapsed-seconds";
import { TeamKit } from "@/components/ClubIdentity";
import { TrialPlayersPanel } from "@/components/TrialPlayersPanel";
import { applyRosterParticipantCorrections, mergePendingTrials, retainKnownPlayerCorrections, type TrialDraft } from "@/lib/trial-players";
import {
  getInternalTeams,
  internalTeamLabels,
  isInternalTeamColor,
  type InternalFormat,
  type InternalTeamColor
} from "@/lib/internal-match";

type TeamColor = InternalTeamColor | "EXTERNAL";

type Assignment = {
  teamColor: TeamColor;
  playerId: string;
  role: "PLAYER" | "GOALKEEPER";
  isCaptain: boolean;
  pointsEligible?: boolean;
};

type FormValues = {
  seasonId: string;
  date: string;
  rawText: string;
  externalPlayers?: string[];
};

type SubmitPhase = "idle" | "draft" | "saving" | "parsing";

type RosterParseResponse = {
  parsed: {
    assignments: {
      teamColor: TeamColor;
      role: "PLAYER" | "GOALKEEPER";
      rawName: string;
      playerId: string | null;
      matchedName?: string | null;
      confidence: number;
      needsReview: boolean;
    }[];
    uncertainItems: { rawText: string; reason: string }[];
  };
  modelName: string;
  usedFallback: boolean;
};

type RosterImageParseResponse = RosterParseResponse & {
  ocrText: string;
};

type RecognizeSource = "text" | "image";

const rosterImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const maxRosterImageBytes = 8 * 1024 * 1024;

function unique<T>(values: T[]) {
  return Array.from(new Set(values));
}

function initialRoster(match: MatchDay | null) {
  const teamPlayers: Record<InternalTeamColor, string[]> = { RED: [], GREEN: [], BLUE: [], WHITE: [] };
  const goalkeepers: Record<InternalTeamColor, string | undefined> = {
    RED: undefined, GREEN: undefined, BLUE: undefined, WHITE: undefined
  };
  for (const { teamColor, playerId, role } of match?.assignments ?? []) {
    if (!isInternalTeamColor(teamColor)) continue;
    if (role === "GOALKEEPER") goalkeepers[teamColor] = playerId;
    else teamPlayers[teamColor].push(playerId);
  }
  return { teamPlayers, goalkeepers };
}

type EntryProps = { type: MatchDay["type"]; internalFormat: InternalFormat };

export function MatchEntryForm({ type, internalFormat = "THREE_TEAM" }: {
  type: MatchDay["type"]; internalFormat?: InternalFormat;
}) {
  return (
    <Suspense fallback={<Spin className="detail-loading" />}>
      <MatchEntryLoader type={type} internalFormat={internalFormat}>
        {(data, onCreated) => (
          <EntryEditor type={type} internalFormat={internalFormat} data={data} onCreated={onCreated} />
        )}
      </MatchEntryLoader>
    </Suspense>
  );
}

function EntryEditor({ type, internalFormat, data, onCreated }: EntryProps & {
  data: EntryData; onCreated: (id: string) => void;
}) {
  const { message } = App.useApp();
  const router = useRouter();
  const [form] = Form.useForm<FormValues>();
  const { seasons, match } = data;
  const [players, setPlayers] = useState(data.players);
  const [submitPhase, setSubmitPhase] = useState<SubmitPhase>("idle");
  const [openingConfirmation, openConfirmation] = useTransition();
  const sending = useRef(false);
  const [recognizing, setRecognizing] = useState(false);
  const [recognizeSource, setRecognizeSource] = useState<RecognizeSource>("text");
  const [editingMatchDayId, setEditingMatchDayId] = useState(match?.id);
  const [matchDayVersion, setMatchDayVersion] = useState(match?.updatedAt);
  const [resolvingTrial, setResolvingTrial] = useState(false);
  const editingConfirmedMatch = match?.parseStatus === "CONFIRMED";
  const [parseFailed, setParseFailed] = useState(match?.parseStatus === "FAILED");
  const [pending, setPending] = useState(match?.parseStatus === "PENDING");
  const [parseError, setParseError] = useState<string>();
  const [conflict, setConflict] = useState<string>();
  const [aliasPlayerId, setAliasPlayerId] = useState<string>();
  const [aliasText, setAliasText] = useState("");
  const [aliasSaving, setAliasSaving] = useState(false);
  const [recognizeWarning, setRecognizeWarning] = useState<string>();
  const [recognizeError, setRecognizeError] = useState<string>();
  const [rosterText, setRosterText] = useState("");
  const [trialPlayers, setTrialPlayers] = useState<TrialDraft[]>(match?.trialPlayers ?? []);
  const [participantCorrections, setParticipantCorrections] = useState(match?.participantCorrections ?? []);
  const [externalRosterText, setExternalRosterText] = useState("");
  const [roster] = useState(() => initialRoster(match));
  const [teamPlayers, setTeamPlayers] = useState(roster.teamPlayers);
  const [goalkeepers, setGoalkeepers] = useState(roster.goalkeepers);
  const submitting = submitPhase !== "idle" || resolvingTrial || openingConfirmation;
  const parseElapsedSeconds = useElapsedSeconds(submitPhase === "parsing");
  const recognizeElapsedSeconds = useElapsedSeconds(recognizing);
  const [initialValues] = useState(() => ({
    seasonId: match?.seasonId ?? selectSeasonId(seasons),
    date: match?.date.slice(0, 10) ?? localDate(new Date()),
    rawText: match?.rawText ?? "",
    externalPlayers: match?.assignments?.map((assignment) => assignment.playerId) ?? []
  }));
  const [captains] = useState(() => new Set(match?.assignments?.filter((row) => row.isCaptain).map((row) => row.playerId)));
  const playerOptions = useMemo(
    () => players.map((player) => ({ label: player.name, value: player.id })),
    [players]
  );

  function internalAssignments() {
    return getInternalTeams(internalFormat).flatMap((teamColor) => {
      const keeper = goalkeepers[teamColor];
      const rows: Assignment[] = teamPlayers[teamColor]
        .filter((playerId) => playerId !== keeper)
        .map((playerId) => ({
          teamColor,
          playerId,
          role: "PLAYER",
          isCaptain: captains.has(playerId),
          pointsEligible: true
        }));
      if (keeper) {
        rows.push({
          teamColor,
          playerId: keeper,
          role: "GOALKEEPER",
          isCaptain: captains.has(keeper),
          pointsEligible: true
        });
      }
      return rows;
    });
  }

  function externalAssignments(values: FormValues) {
    return (values.externalPlayers ?? []).map((playerId) => ({
      teamColor: "EXTERNAL" as const,
      playerId,
      role: "PLAYER" as const,
      isCaptain: captains.has(playerId)
    }));
  }

  async function parseRoster(rawText: string, matchType: "INTERNAL" | "EXTERNAL") {
    return requestJson<RosterParseResponse>("/api/roster/parse", {
      method: "POST",
      body: JSON.stringify({ rawText, matchType, internalFormat })
    });
  }

  async function parseRosterImage(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("internalFormat", internalFormat);
    return requestJson<RosterImageParseResponse>("/api/roster/parse-image", {
      method: "POST",
      body: formData
    });
  }

  async function addAlias() {
    const alias = aliasText.trim();
    if (!aliasPlayerId || !alias) {
      message.warning("请选择球员并填写别名");
      return;
    }

    setAliasSaving(true);
    try {
      const savedAlias = await requestJson<{ id: string; alias: string; aliasType: string }>(
        `/api/players/${aliasPlayerId}/aliases`,
        {
          method: "POST",
          body: JSON.stringify({ alias, aliasType: "MANUAL" })
        }
      );
      setPlayers((current) =>
        current.map((player) =>
          player.id === aliasPlayerId
            ? { ...player, aliases: [...(player.aliases ?? []), savedAlias] }
            : player
        )
      );
      setAliasText("");
      message.success("别名已保存，可立即重新识别球队名单");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存别名失败");
    } finally {
      setAliasSaving(false);
    }
  }

  function applyInternalRosterResult(
    result: RosterParseResponse,
    sourceLabel: string,
    options: { replaceGoalkeepers?: boolean } = {}
  ) {
    const nextTeamPlayers: Record<InternalTeamColor, string[]> = {
      RED: [],
      GREEN: [],
      BLUE: [],
      WHITE: []
    };
    const nextGoalkeepers: Record<InternalTeamColor, string | undefined> = {
      RED: undefined,
      GREEN: undefined,
      BLUE: undefined,
      WHITE: undefined
    };
    const recognizedPlayerIds = new Set<string>();
    const rows = applyRosterParticipantCorrections(result.parsed.assignments, participantCorrections, players);
    setTrialPlayers((current) => mergePendingTrials(current, rows.filter((row) => isInternalTeamColor(row.teamColor)), () => crypto.randomUUID()));

    for (const row of rows) {
      if (
        !row.playerId || row.needsReview ||
        !isInternalTeamColor(row.teamColor) ||
        recognizedPlayerIds.has(row.playerId)
      ) {
        continue;
      }
      recognizedPlayerIds.add(row.playerId);
      if (row.role === "GOALKEEPER") {
        nextGoalkeepers[row.teamColor] = row.playerId;
      } else {
        nextTeamPlayers[row.teamColor].push(row.playerId);
      }
    }

    setTeamPlayers((current) => {
      const next = { ...current };
      for (const teamColor of getInternalTeams(internalFormat)) {
        next[teamColor] = unique([
          ...current[teamColor].filter((id) => !recognizedPlayerIds.has(id)),
          ...nextTeamPlayers[teamColor]
        ]);
      }
      return next;
    });
    setGoalkeepers((current) => {
      const next = { ...current };
      for (const teamColor of getInternalTeams(internalFormat)) {
        const currentGoalkeeper = current[teamColor];
        next[teamColor] = options.replaceGoalkeepers
          ? nextGoalkeepers[teamColor]
          : nextGoalkeepers[teamColor] ??
            (currentGoalkeeper && !recognizedPlayerIds.has(currentGoalkeeper)
              ? currentGoalkeeper
              : undefined);
      }
      return next;
    });

    const uncertainCount = result.parsed.uncertainItems.length;
    if (uncertainCount > 0) {
      setRecognizeWarning(`有 ${uncertainCount} 项需要核对。未匹配或模糊匹配的名字已列入试训待确认，请确认身份或匹配正式球员。`);
    }
    message.success(`${sourceLabel} 已识别 ${recognizedPlayerIds.size} 名球员`);
  }

  async function recognizeInternalRoster() {
    if (!rosterText.trim()) {
      message.warning("请先粘贴分队名单");
      return;
    }

    setRecognizing(true);
    setRecognizeSource("text");
    setRecognizeWarning(undefined);
    setRecognizeError(undefined);
    try {
      const result = await parseRoster(rosterText, "INTERNAL");
      applyInternalRosterResult(result, result.usedFallback ? "本地规则" : "DeepSeek");
    } catch (error) {
      const errorMessage = getRequestErrorMessage(error, "识别阵容失败");
      setRecognizeError(errorMessage);
      message.error(errorMessage);
    } finally {
      setRecognizing(false);
    }
  }

  async function recognizeInternalRosterImage(file: File) {
    if (file.type && !rosterImageTypes.has(file.type)) {
      message.warning("仅支持 JPG、PNG、WEBP、GIF 分队图片");
      return;
    }
    if (file.size > maxRosterImageBytes) {
      message.warning("分队图片不能超过 8MB");
      return;
    }

    setRecognizing(true);
    setRecognizeSource("image");
    setRecognizeWarning(undefined);
    setRecognizeError(undefined);
    try {
      const result = await parseRosterImage(file);
      setRosterText(result.ocrText);
      applyInternalRosterResult(result, "DeepSeek Flash OCR", {
        replaceGoalkeepers: true
      });
    } catch (error) {
      const errorMessage = getRequestErrorMessage(error, "识别分队图片失败");
      setRecognizeError(errorMessage);
      message.error(errorMessage);
    } finally {
      setRecognizing(false);
    }
  }

  async function recognizeExternalRoster() {
    if (!externalRosterText.trim()) {
      message.warning("请先粘贴出勤名单");
      return;
    }

    setRecognizing(true);
    setRecognizeSource("text");
    setRecognizeWarning(undefined);
    setRecognizeError(undefined);
    try {
      const result = await parseRoster(externalRosterText, "EXTERNAL");
      const ids = result.parsed.assignments
        .filter((row) => row.playerId)
        .map((row) => row.playerId!);
      form.setFieldValue("externalPlayers", unique([...(form.getFieldValue("externalPlayers") ?? []), ...ids]));

      const uncertainCount = result.parsed.uncertainItems.length;
      if (uncertainCount > 0) {
        setRecognizeWarning(`有 ${uncertainCount} 项没有高置信度匹配，请检查球员名单和别名。`);
      }
      message.success(`${result.usedFallback ? "本地规则" : "DeepSeek"} 已识别 ${ids.length} 名出勤球员`);
    } catch (error) {
      const errorMessage = getRequestErrorMessage(error, "识别出勤名单失败");
      setRecognizeError(errorMessage);
      message.error(errorMessage);
    } finally {
      setRecognizing(false);
    }
  }

  async function resolveTrial(trialId: string, choice: TrialIdentityChoice) {
    if (submitting) return;
    setResolvingTrial(true);
    try {
      const result = await requestJson<TrialResolutionResponse>("/api/players/resolve-trial", {
        method: "POST", body: JSON.stringify({ trialId, ...choice, trialPlayers, participantCorrections,
          ...(editingMatchDayId ? { matchDayId: editingMatchDayId, matchDayVersion } : {}) })
      });
      setPlayers((current) => [...current.filter((player) => player.id !== result.player.id), result.player]);
      setTrialPlayers(result.trialPlayers);
      setParticipantCorrections(result.participantCorrections);
      if (result.matchDayVersion) setMatchDayVersion(result.matchDayVersion);
    } finally { setResolvingTrial(false); }
  }

  async function saveDraft() {
    const fields: (keyof FormValues)[] = ["seasonId", "date"];
    if (type === "EXTERNAL") fields.push("externalPlayers");
    try {
      await form.validateFields(fields);
    } catch {
      const firstError = form.getFieldsError(fields).find((field) => field.errors.length);
      if (firstError) {
        form.scrollToField(firstError.name, { block: "center" });
        form.getFieldInstance(firstError.name)?.focus?.();
      }
      return;
    }
    form.setFields([{ name: "rawText", errors: [] }]);
    await submit(form.getFieldsValue(), "draft");
  }

  async function submit(values: FormValues, mode: "draft" | "parse" = "parse") {
    if (sending.current || submitting || recognizing || aliasSaving || conflict) return;
    if (editingConfirmedMatch && mode === "draft") return;
    const assignments = type === "INTERNAL" ? internalAssignments() : externalAssignments(values);
    const issue = matchRosterError({ type, internalFormat, assignments, trialPlayers });
    if (issue) {
      message.error(issue);
      return;
    }
    const retainedCorrections = retainKnownPlayerCorrections(participantCorrections, players);
    const rawText = values.rawText ?? "";
    const url = editingMatchDayId ? `/api/matchdays/${editingMatchDayId}` : "/api/matchdays";
    let parseStarted = false;
    sending.current = true;
    setSubmitPhase(mode === "draft" ? "draft" : "saving");
    setParseError(undefined);
    try {
      const receipt = await requestJson<{ id: string; updatedAt: string }>(url + "?view=entry", {
        method: editingMatchDayId ? "PATCH" : "POST",
        body: JSON.stringify({
          seasonId: values.seasonId, date: values.date, rawText, assignments,
          ...(editingMatchDayId ? { matchDayVersion, parseStatus: "PENDING" } : { type, internalFormat }),
          ...(type === "INTERNAL" ? { trialPlayers, participantCorrections: retainedCorrections } : {})
        })
      });
      setParticipantCorrections(retainedCorrections);
      setEditingMatchDayId(receipt.id);
      setMatchDayVersion(receipt.updatedAt);
      setParseFailed(false);
      if (!editingMatchDayId) onCreated(receipt.id);
      if (mode === "draft") {
        setPending(true);
        message.success("已保存草稿，可从控制台的待解析列表继续录入");
        return;
      }

      parseStarted = true;
      setSubmitPhase("parsing");
      const parsed = await requestJson<{ updatedAt?: string }>(`/api/matchdays/${receipt.id}/parse?view=entry`, {
        method: "POST",
        body: JSON.stringify({ rawText, matchType: type, internalFormat, matchDayVersion: receipt.updatedAt })
      });
      if (parsed.updatedAt) setMatchDayVersion(parsed.updatedAt);
      setPending(false);
      message.success(editingMatchDayId && !pending ? "重新解析完成，请确认结果" : "解析完成，请确认结果");
      openConfirmation(() => router.push(`/matchdays/${receipt.id}/confirm`));
    } catch (error) {
      const explanation = getRequestErrorMessage(error, parseStarted ? "解析比赛失败" : "保存比赛失败");
      if (error instanceof ApiRequestError && [404, 409].includes(error.status) && (editingMatchDayId || parseStarted)) {
        setConflict(explanation);
      } else if (parseStarted) {
        if (error instanceof ApiRequestError && error.matchDayVersion) setMatchDayVersion(error.matchDayVersion);
        setParseFailed(true);
        setPending(false);
        setParseError(explanation);
      } else {
        message.error(explanation);
      }
    } finally {
      sending.current = false;
      setSubmitPhase("idle");
    }
  }

  function submitLabel() {
    if (openingConfirmation) return "正在打开确认页";
    if (submitPhase === "saving") return "正在保存比赛信息";
    if (submitPhase === "parsing") return `DeepSeek 解析中（${parseElapsedSeconds} 秒）`;
    if (parseFailed) return "重新解析";
    return editingMatchDayId && !pending ? "保存修改并重新解析" : "保存并解析";
  }

  const quickAliasPanel = (
    <div className="quick-alias">
      <strong>快速新增球员别名</strong>
      <div className="alias-fields">
        <Select
          showSearch
          optionFilterProp="label"
          aria-label="别名对应球员"
          placeholder="选择球员"
          value={aliasPlayerId}
          options={playerOptions}
          onChange={setAliasPlayerId}
        />
        <Input
          aria-label="新增别名"
          placeholder="输入昵称、简称或常见错别字"
          value={aliasText}
          onChange={(event) => setAliasText(event.target.value)}
          onPressEnter={(event) => { event.preventDefault(); void addAlias(); }}
        />
        <Button icon={<Plus size={16} />} onClick={addAlias} loading={aliasSaving}>
          保存别名
        </Button>
      </div>
    </div>
  );

  return (
    <Form className="entry-form" form={form} layout="vertical" initialValues={initialValues}
      disabled={submitting || recognizing} onFinish={(values) => submit(values)} scrollToFirstError>
      {editingMatchDayId ? (
        <Alert
          type={editingConfirmedMatch ? "warning" : "info"}
          showIcon
          message={editingConfirmedMatch ? "正在修改已入库的比赛"
            : pending ? "正在编辑待解析的比赛" : parseFailed ? "上次解析未完成" : "正在修改已解析的比赛日"}
          description={
            editingConfirmedMatch
              ? "保存后会重新解析。确认入库时将覆盖这场比赛原有的比分、进球、助攻、积分和奖项，不会重复累计。"
              : pending
                ? <>可先保存名单，赛后再补充文本。<a className="row-link" href="/admin?status=PENDING">查看待解析比赛</a></>
                : "保存后更新当前比赛，不会创建重复记录。保存草稿后需重新解析才能确认入库。"
          }
          style={{ marginBottom: 12 }}
        />
      ) : null}

      <section className="section-panel entry-info">
        <h2>比赛信息</h2>
        <Form.Item name="seasonId" label="赛季" rules={[{ required: true }]}>
          <Select
            placeholder="选择赛季"
            options={seasons.map((season) => ({ label: season.name, value: season.id }))}
          />
        </Form.Item>
        <Form.Item name="date" label="日期" rules={[{ required: true }]}>
          <Input type="date" />
        </Form.Item>
      </section>

      <section className="section-panel">
        <div className="panel-heading">
          <h2>名单识别</h2>
          <span className="muted">也可跳过识别，直接在下方选择球员</span>
        </div>
        {recognizing ? (
          <Alert
            type="info"
            showIcon
            message={`${
              recognizeSource === "image" ? "DeepSeek Flash 正在 OCR 分队照片" : "DeepSeek 正在识别名单"
            }，已等待 ${recognizeElapsedSeconds} 秒，最长约 90 秒，请勿重复点击`}
            description={
              recognizeElapsedSeconds >= 45
                ? "首次尝试时间较长，系统可能正在重试。请继续等待当前请求返回。"
                : recognizeSource === "image"
                  ? `OCR 完成后会回填可编辑文本，并自动填入${getInternalTeams(internalFormat).map((team) => internalTeamLabels[team]).join("、")}阵容。`
                  : "识别完成后会自动填入名单。"
            }
            style={{ marginBottom: 12 }}
          />
        ) : null}

        {recognizeError ? (
          <Alert
            type="error"
            showIcon
            closable
            onClose={() => setRecognizeError(undefined)}
            message="名单识别未完成"
            description={recognizeError}
            style={{ marginBottom: 12 }}
          />
        ) : null}

        {recognizeWarning ? (
          <Alert type="warning" showIcon message={recognizeWarning} style={{ marginBottom: 12 }} />
        ) : null}
        {type === "INTERNAL" ? (
          <div className="roster-sources">
            <div>
              <Form.Item label="粘贴分队名单">
                <Input.TextArea
                  aria-label="粘贴分队名单"
                  rows={5}
                  value={rosterText}
                  onChange={(event) => setRosterText(event.target.value)}
                  placeholder={internalFormat === "FOUR_TEAM"
                    ? "红\n果之林\n欧巴\n...\n绿\n小王\n...\n蓝\n肖老师\n...\n白\n游老师\n..."
                    : "红\n果之林\n欧巴\n十三\n...\n10\n小王\n蓝\n肖老师\n...\n白\n游老师\n..."}
                />
              </Form.Item>
              <Button
                icon={<UsersRound size={16} />}
                onClick={recognizeInternalRoster}
                loading={recognizing && recognizeSource === "text"}
                disabled={submitting || recognizing}
              >
                DeepSeek 识别文本并填入阵容
              </Button>
            </div>
            <div className="roster-upload">
              <AntUpload.Dragger
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple={false}
                maxCount={1}
                showUploadList={false}
                disabled={submitting || recognizing}
                beforeUpload={(file) => {
                  void recognizeInternalRosterImage(file);
                  return false;
                }}
              >
                <p className="ant-upload-drag-icon">
                  <Upload size={30} />
                </p>
                <p className="ant-upload-text">
                  {recognizing && recognizeSource === "image"
                    ? "DeepSeek Flash 正在识别分队照片"
                    : "点击或将分队照片拖到此处"}
                </p>
                <p className="ant-upload-hint">
                  JPG、PNG、WEBP、GIF，最大 8 MB<br />仅用于本次识别，图片不会保存。
                </p>
              </AntUpload.Dragger>
            </div>
          </div>
        ) : (
          <div>
            <Form.Item label="粘贴出勤名单">
              <Input.TextArea
                rows={4} aria-label="粘贴出勤名单"
                value={externalRosterText}
                onChange={(event) => setExternalRosterText(event.target.value)}
                placeholder="粘贴队外赛出勤球员姓名、昵称或别名"
              />
            </Form.Item>
            <Button
              icon={<UsersRound size={16} />}
              onClick={recognizeExternalRoster}
              loading={recognizing}
              disabled={submitting || recognizing}
            >
              DeepSeek 识别出勤名单
            </Button>
          </div>
        )}
        {quickAliasPanel}
      </section>

      {type === "INTERNAL" ? (
        <>
          <section className="section-panel">
            <div className="panel-heading">
              <h2>分队核对</h2>
              <span className="muted">{internalFormat === "FOUR_TEAM" ? "四队单循环" : "三队双循环"} · 6 节</span>
            </div>
            <div className={internalFormat === "FOUR_TEAM" ? "squads four-squads" : "squads"}>
              {getInternalTeams(internalFormat).map((teamColor) => (
                <div className="squad" key={teamColor} data-team={teamColor}>
                  <div className="squad-heading">
                    <TeamKit team={teamColor} />
                    <span>{teamPlayers[teamColor].length + (goalkeepers[teamColor] ? 1 : 0)} 人</span>
                  </div>
                  <div>
                    <label htmlFor={teamColor + "-players"}>普通球员</label>
                    <Select
                      id={teamColor + "-players"}
                      aria-label={internalTeamLabels[teamColor] + "普通球员"}
                      mode="multiple"
                      showSearch
                      optionFilterProp="label"
                      style={{ width: "100%", marginTop: 6 }}
                      options={playerOptions}
                      value={teamPlayers[teamColor]}
                      onChange={(value) =>
                        setTeamPlayers((current) => ({ ...current, [teamColor]: value }))
                      }
                      placeholder="选择球员"
                    />
                  </div>
                  <div>
                    <label htmlFor={teamColor + "-keeper"}>门将</label>
                    <Select
                      id={teamColor + "-keeper"}
                      aria-label={internalTeamLabels[teamColor] + "门将"}
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      style={{ width: "100%", marginTop: 6 }}
                      options={playerOptions}
                      value={goalkeepers[teamColor]}
                      onChange={(value) =>
                        setGoalkeepers((current) => ({ ...current, [teamColor]: value }))
                      }
                      placeholder="选择门将"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
          <TrialPlayersPanel trials={trialPlayers} players={players} disabled={submitting || recognizing}
            onChange={setTrialPlayers} onRemove={(id) => setTrialPlayers((current) => current.filter((trial) => trial.id !== id))}
            onResolve={resolveTrial} />
        </>
      ) : (
        <section className="section-panel">
          <Form.Item name="externalPlayers" label="出勤名单" rules={[{ required: true, message: "请至少选择一名出勤球员" }]}>
            <Select
              mode="multiple"
              showSearch
              optionFilterProp="label"
              options={playerOptions}
              placeholder="选择队外赛出勤球员"
            />
          </Form.Item>
        </section>
      )}

      <section className="section-panel entry-text">
        <Form.Item name="rawText" label="赛后文本"
          extra={editingConfirmedMatch ? undefined : "保存草稿时可以留空，解析前请补充赛后文本。"}
          rules={[{ required: true, whitespace: true, message: "请填写赛后文本后再解析" }]}>
          <Input.TextArea rows={7} placeholder="粘贴赛后文本" />
        </Form.Item>

        {submitPhase === "saving" ? (
          <Alert
            type="info"
            showIcon
            message="正在保存比赛信息"
            description="保存完成后会自动开始 DeepSeek 解析。"
            style={{ marginBottom: 12 }}
          />
        ) : null}

        {submitPhase === "parsing" ? (
          <Alert
            type="info"
            showIcon
            message={`比赛已保存，DeepSeek 正在解析，已等待 ${parseElapsedSeconds} 秒，最长约 90 秒，请勿重复提交`}
            description={
              parseElapsedSeconds >= 45
                ? "首次尝试时间较长，系统可能正在重试。请继续等待当前请求返回。"
                : "解析完成后会自动进入确认页面。"
            }
            style={{ marginBottom: 12 }}
          />
        ) : null}

        {parseError ? (
          <Alert
            type="error"
            showIcon
            closable
            onClose={() => setParseError(undefined)}
            message="解析未完成，比赛信息已保存"
            description={`${parseError} 当前页面已经绑定到同一场比赛，再次点击“重新解析”不会创建重复比赛。`}
            style={{ marginBottom: 12 }}
          />
        ) : null}

        {conflict && (
          <Alert type="warning" showIcon message="未能保存，输入已保留"
            description={<>{conflict.replace(/。$/, "")}。<br /><a className="row-link" href={`?edit=${editingMatchDayId}`}
              target="_blank" rel="noopener noreferrer">在新标签页核对比赛</a></>}
            style={{ marginBottom: 12 }} />
        )}
        <div className="toolbar">
          <Button
            type="primary"
            htmlType="submit"
            icon={<Wand2 size={16} />}
            loading={openingConfirmation || submitPhase === "saving" || submitPhase === "parsing"}
            disabled={submitting || recognizing || aliasSaving || !!conflict}
          >
            {submitLabel()}
          </Button>
          {!editingConfirmedMatch && (
            <Button icon={<Save size={16} />} onClick={saveDraft} loading={submitPhase === "draft"}
              disabled={submitting || recognizing || aliasSaving || !!conflict}>保存草稿</Button>
          )}
        </div>
      </section>
    </Form>
  );
}
