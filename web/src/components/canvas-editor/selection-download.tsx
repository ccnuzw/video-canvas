import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Panel } from "@xyflow/react";
import { ArrowDownToLine, Download, FileArchive, Files } from "lucide-react";
import { toast } from "sonner";

import { ChromeButton, ChromePill, ChromeTooltip } from "@/components/canvas/chrome/chrome";
import { DialogSession } from "@/components/dialog-session";
import { cn } from "@/lib/utils";
import { useDownloadTaskTarget } from "@/components/canvas-workbench/download-task-slot";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/utils/requests/request";
import service from "@/utils/requests/service";
import type { SelectionMedia, selectionMediaManifest } from "@/utils/canvas/selection-media";

type Manifest = ReturnType<typeof selectionMediaManifest>;
type ArchiveItem = { asset_id: string; label: string };
type ArchiveStatus = {
  request_key: string;
  state: "queued" | "running" | "ready" | "failed" | "expired";
  total: number;
  processed: number;
  included: ArchiveItem[];
  failed: (ArchiveItem & { reason: string })[];
  message?: string;
};
type Submission = { request_key: string; items: ArchiveItem[] };

function archiveItems(files: readonly SelectionMedia[]): ArchiveItem[] {
  return files.map(({ assetId, label }) => ({
    asset_id: assetId,
    label: [...label].slice(0, 500).join(""),
  }));
}

function archivePending(state: ArchiveStatus["state"] | undefined) {
  return state === "queued" || state === "running";
}

function isArchiveStatus(status: ArchiveStatus | null): status is ArchiveStatus {
  return (
    typeof status?.request_key === "string" &&
    Array.isArray(status.included) &&
    Array.isArray(status.failed)
  );
}

export function useSelectionDownload(canvasId: string | undefined, readManifest: () => Manifest) {
  const [open, setOpen] = useState(false);
  const [job, setJob] = useState<ArchiveStatus | null>(null);
  const [previous, setPrevious] = useState<ArchiveStatus | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const submission = useRef<Submission | null>(null);
  const [acceptedItems, setAcceptedItems] = useState<ArchiveItem[]>([]);
  const submitting = useRef(false);
  /** 刚提交、打好后要自动保存的任务；页面重载后恢复出来的旧任务不在此列 */
  const autoSave = useRef<string | null>(null);
  const endpoint = canvasId ? `/canvas/${encodeURIComponent(canvasId)}/media-archives` : null;
  const jobEndpoint = endpoint && job ? `${endpoint}/${job.request_key}` : null;

  useEffect(() => {
    if (!endpoint) return;
    const control = new AbortController();
    void service
      .get<ArchiveStatus | null>(endpoint, undefined, { signal: control.signal, silent: true })
      .then((status) => {
        if (isArchiveStatus(status) && !control.signal.aborted)
          setJob((current) => current ?? status);
      })
      .catch(() => undefined);
    return () => control.abort();
  }, [endpoint]);

  useEffect(() => {
    if (!jobEndpoint || !archivePending(job?.state)) return;
    const control = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await service.get<ArchiveStatus>(jobEndpoint, undefined, {
          signal: control.signal,
          silent: true,
          timeout: 10000,
        });
        if (control.signal.aborted) return;
        setStatusError(false);
        setJob(status);
        if (!archivePending(status.state)) return;
      } catch (error) {
        if (control.signal.aborted) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          setJob(
            (current) =>
              current && { ...current, state: "expired", message: "下载任务已不可访问。" },
          );
          return;
        }
        setStatusError(true);
      }
      timer = setTimeout(poll, 1250);
    };
    timer = setTimeout(poll, 500);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [jobEndpoint, job?.state]);

  const submit = async (items: ArchiveItem[], isRetry = false) => {
    if (!endpoint || submitting.current || items.length === 0 || items.length > 100) return null;
    const last = submission.current;
    const req =
      last && JSON.stringify(last.items) === JSON.stringify(items)
        ? last
        : { request_key: crypto.randomUUID(), items };
    submission.current = req;
    submitting.current = true;
    setBusy(true);
    try {
      const accepted = await service.post<ArchiveStatus>(endpoint, req);
      if (isRetry && job?.state === "ready") setPrevious(job);
      else if (!isRetry) setPrevious(null);
      setAcceptedItems(items);
      setJob(accepted);
      submission.current = null;
      setStatusError(false);
      autoSave.current = accepted.request_key;
      return accepted;
    } catch {
      return null;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  /** 一步下载：点一下就提交打包，打好后自动保存；没有可打包的内容或已有任务在跑时只给提示 */
  const begin = async () => {
    const { files, skipped } = readManifest();
    if (files.length === 0) {
      toast.info("选区没有可打包的图片或视频");
      return;
    }
    if (files.length > 100) {
      toast.error("单包最多 100 个文件，请缩小选区");
      return;
    }
    if (archivePending(job?.state)) {
      toast.info("已有打包任务进行中，完成后会自动下载");
      return;
    }
    const accepted = await submit(archiveItems(files));
    if (!accepted) return;
    toast.loading(`正在打包 ${files.length} 个文件，完成后自动下载`, {
      id: archiveToastId(accepted.request_key),
      description: skipped.length
        ? `另有 ${skipped.length} 个节点没有可下载的文件，已跳过`
        : undefined,
    });
  };

  const saveFile = useCallback(
    async (key: string) => {
      if (!endpoint || saving) return;
      setSaving(true);
      try {
        const data = await service.get<Blob>(`${endpoint}/${key}/file`, undefined, {
          responseType: "blob",
          timeout: 600000,
          silent: true,
        });
        if (data.type !== "application/zip") throw new Error("zip response required");
        const href = URL.createObjectURL(data);
        Object.assign(document.createElement("a"), { href, download: "画布素材.zip" }).click();
        window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      } catch (error) {
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          if (key === job?.request_key) setJob({ ...job, state: "expired" });
          if (key === previous?.request_key) setPrevious(null);
        }
        toast.error("下载包不可用，请检查任务状态后重试");
      } finally {
        setSaving(false);
      }
    },
    [endpoint, job, previous, saving],
  );

  const openJob = () => setOpen(true);

  useEffect(() => {
    const key = autoSave.current;
    if (!key || job?.request_key !== key || archivePending(job.state)) return;
    autoSave.current = null;
    const id = archiveToastId(key);
    if (job.state === "ready") {
      toast.success(`已开始下载 ${job.included.length} 个文件`, {
        id,
        description: job.failed.length
          ? `${job.failed.length} 个文件打包失败，可在右上角的下载任务里重试`
          : undefined,
      });
      void saveFile(key);
    } else {
      toast.error(job.message ?? "打包失败", {
        id,
        action: { label: "查看", onClick: () => setOpen(true) },
      });
    }
  }, [job, saveFile]);

  const retryItems =
    job?.state === "expired" || (job?.state === "failed" && !job.failed.length)
      ? acceptedItems
      : job?.failed.map(({ asset_id, label }) => ({ asset_id, label }));
  const canRetry =
    (job?.state === "ready" || job?.state === "failed" || job?.state === "expired") &&
    !!retryItems?.length;

  const description =
    job?.message ??
    (job?.state === "ready"
      ? `${job.included.length} 个可下载 · ${job.failed.length} 个失败`
      : undefined);

  return {
    begin,
    entry: endpoint && job && <DownloadTaskEntry job={job} onClick={openJob} />,
    dialog: (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-md">
          <DialogSession open={open}>
            {job && (
              <>
                <DialogHeader>
                  <DialogTitle>{archiveHeading(job.state)}</DialogTitle>
                  {description && <DialogDescription>{description}</DialogDescription>}
                </DialogHeader>
                {job.state === "running" && (
                  <div role="status" className="space-y-2">
                    <ArchiveProgress processed={job.processed} total={job.total} />
                    <p className="text-muted-foreground flex justify-between text-xs tabular-nums">
                      <span>{statusError ? "暂时无法刷新进度，正在重试。" : "已处理"}</span>
                      <span>
                        {job.processed} / {job.total}
                      </span>
                    </p>
                  </div>
                )}
                {!!job.failed.length && (
                  <ul className="text-muted-foreground min-h-0 space-y-1 overflow-auto">
                    {job.failed.map((item) => (
                      <li key={item.asset_id} className="break-words">
                        {item.label} · {item.reason}
                      </li>
                    ))}
                  </ul>
                )}
                {(canRetry || previous || job.state === "ready") && (
                  <DialogFooter>
                    {canRetry && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => void submit(retryItems ?? [], true)}
                      >
                        {job.failed.length ? "重试失败项" : "重新打包"}
                      </Button>
                    )}
                    {previous && (
                      <Button
                        variant="outline"
                        disabled={saving}
                        onClick={() => void saveFile(previous.request_key)}
                      >
                        下载上一次 ZIP
                      </Button>
                    )}
                    {job.state === "ready" && (
                      <Button disabled={saving} onClick={() => void saveFile(job.request_key)}>
                        {saving ? "正在下载…" : "下载 ZIP"}
                      </Button>
                    )}
                  </DialogFooter>
                )}
              </>
            )}
          </DialogSession>
        </DialogContent>
      </Dialog>
    ),
  };
}

/**
 * 右上角的「下载任务」入口：只有图标；打包中图标外绕一圈主题色进度环，失败时右上角挂红点，
 * 具体进度放在提示和无障碍名称里。
 * 有工作台槽位就挂进右上角那一组；嵌入式画布没有槽位，回退到画布自己的右上角。
 */
function DownloadTaskEntry({ job, onClick }: { job: ArchiveStatus; onClick: () => void }) {
  const target = useDownloadTaskTarget();
  if (target === null) return null;
  const label = `下载任务${job.state === "queued" ? " · 排队中" : ""}${
    job.state === "running" ? ` · ${job.processed}/${job.total}` : ""
  }`;
  const pill = (
    <ChromePill>
      <ChromeTooltip label={label} side="bottom">
        <ChromeButton
          aria-label={label}
          aria-haspopup="dialog"
          data-state={job.state}
          onClick={onClick}
        >
          <ArrowDownToLine />
          {archivePending(job.state) && <DownloadRing job={job} />}
          {job.state === "failed" && (
            <span
              aria-hidden
              className="bg-destructive absolute top-1 right-1 size-2 rounded-full"
            />
          )}
        </ChromeButton>
      </ChromeTooltip>
    </ChromePill>
  );
  if (target) return createPortal(pill, target);
  return (
    <Panel position="top-right" className="nodrag nopan" data-overview-control>
      {pill}
    </Panel>
  );
}

/** 进度环：排队时是一段匀速转动的弧，运行中按已处理占比画满；只改 stroke 和旋转，不碰布局 */
function DownloadRing({ job }: { job: ArchiveStatus }) {
  const queued = job.state === "queued";
  const ratio = queued ? 0.25 : Math.max(0.04, Math.min(1, job.processed / (job.total || 1)));
  return (
    <span
      data-slot="download-ring"
      aria-hidden
      className={cn("pointer-events-none absolute inset-0", queued && "motion-safe:animate-spin")}
    >
      <svg viewBox="0 0 32 32" className="size-full! -rotate-90 fill-none" strokeWidth={2}>
        <circle cx={16} cy={16} r={14.5} className="stroke-foreground/10" />
        <circle
          cx={16}
          cy={16}
          r={14.5}
          pathLength={1}
          strokeDasharray={`${ratio} 1`}
          strokeLinecap="round"
          className="stroke-primary transition-[stroke-dasharray] duration-200 ease-out motion-reduce:transition-none"
        />
      </svg>
    </span>
  );
}

/** 打包进度条：自绘，填充色用主题色；只对 transform 做过渡，不动布局属性 */
function ArchiveProgress({ processed, total }: { processed: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, processed / total)) : 0;
  return (
    <div
      role="progressbar"
      aria-label="打包进度"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={processed}
      className="bg-muted h-2 w-full overflow-hidden rounded-full"
    >
      <div
        className="bg-primary h-full w-full origin-left transition-transform duration-200 ease-out motion-reduce:transition-none"
        style={{ transform: `scaleX(${ratio})` }}
      />
    </div>
  );
}

function archiveToastId(key: string) {
  return `archive-${key}`;
}

function archiveHeading(state: ArchiveStatus["state"]) {
  return {
    queued: "等待打包",
    running: "正在打包",
    ready: "打包完成",
    failed: "打包失败",
    expired: "下载包已过期",
  }[state];
}

/**
 * 选区工具条上唯一的下载入口：只放图标，点开后在「打包为 ZIP」和「逐个下载」里选一种，
 * 每项右侧标出这种方式会下载几个文件。没有打包能力（拿不到画布 id）时不显示打包。
 */
export function SelectionDownloadMenu({
  zipCount,
  eachCount,
  onZip,
  onEach,
}: {
  zipCount: number;
  eachCount: number;
  onZip?: () => void;
  onEach: () => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={<ChromeButton size="lg" aria-label="下载" aria-haspopup="menu" />}
      >
        <Download />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="end" sideOffset={10} className="w-52">
        {onZip && (
          <DropdownMenuItem disabled={zipCount === 0} onClick={onZip}>
            <FileArchive />
            打包为 ZIP
            <DropdownMenuShortcut className="tabular-nums">{zipCount} 个文件</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={eachCount === 0} onClick={onEach}>
          <Files />
          逐个下载
          <DropdownMenuShortcut className="tabular-nums">{eachCount} 个文件</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
