import { useCallback, useEffect, useRef, useState } from "react";
import { FileCheck2, RefreshCw } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { checkGenerationFiling } from "@/api/generation-task";
import type { FilingBatch } from "@/api/virtual-human/filing-batch";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TaskNodeModel } from "@/hooks/use-task-node";
import { DURATION, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  isCanvasFilingRequired,
  type CanvasFilingImage,
} from "@/utils/virtual-human/canvas-filing";
import { useCanvasFiling } from "./canvas-filing";

const labels: Record<string, string> = {
  checking: "检查中…",
  missing: "当前渠道未备案",
  pending: "备案中",
  processing: "备案中",
  failed: "备案失败",
  unavailable: "图片不可备案",
  target_changed: "备案目标已变更",
};

function isFilingPending(state?: string) {
  return state === "pending" || state === "processing";
}

function hasFilingRecord(state?: string) {
  return isFilingPending(state) || state === "failed" || state === "target_changed";
}

export function useVideoRefFiling(
  vm: TaskNodeModel,
  filing: ReturnType<typeof useVideoFiling>,
  requiredRefs: string[],
  enabled: boolean,
) {
  const canvasFiling = useCanvasFiling();
  if (!enabled) return undefined;
  return new Map(
    vm.filingImages.flatMap((image) => {
      const state = filing.check?.images.find((item) => item.asset_id === image.id)?.state;
      const required = isCanvasFilingRequired(image, requiredRefs);
      if (!filing.check?.supported && !required) return [];
      const status =
        state === "active"
          ? { label: "当前渠道已备案", tone: "ready" as const }
          : isFilingPending(state)
            ? { label: "备案中", tone: "pending" as const }
            : required || hasFilingRecord(state)
              ? {
                  label: filing.checkFailed
                    ? "无法检查备案状态"
                    : (labels[state ?? "checking"] ?? "当前渠道不支持备案"),
                  tone: "attention" as const,
                }
              : undefined;
      const action =
        state === "missing" && canvasFiling
          ? { label: "备案这张图", run: () => startVideoFiling(canvasFiling, vm, filing, [image]) }
          : hasFilingRecord(state) && canvasFiling
            ? { label: "查看备案记录", run: () => canvasFiling.show(image.id) }
            : undefined;
      const onRequire =
        required || filing.check?.supported
          ? (next: boolean) => vm.setFilingRequired([image], next)
          : undefined;
      return image.keys.map((key) => [key, { status, required, action, onRequire }] as const);
    }),
  );
}

export function getUnfiledVideoImages<T extends { id: string }>(
  images: T[],
  check?: { images: { asset_id: string; state: string }[] },
) {
  return images.filter((image) => {
    const state = check?.images.find((item) => item.asset_id === image.id)?.state;
    return state !== undefined && state in labels;
  });
}

export function startVideoFiling(
  canvasFiling: NonNullable<ReturnType<typeof useCanvasFiling>>,
  vm: TaskNodeModel,
  filing: ReturnType<typeof useVideoFiling>,
  images: CanvasFilingImage[],
) {
  if (!filing.check?.supported || images.length === 0) return;
  canvasFiling.start({
    ids: [...new Set(images.map((image) => image.id))],
    channel: filing.check.channel,
    modelKey: vm.modelKey,
    keepResultOpen: true,
    onAccepted: (batch: FilingBatch) => {
      const accepted = new Set(
        batch.items
          .filter((item) => item.image_id && item.state !== "skipped")
          .map((item) => item.asset_id),
      );
      vm.setFilingRequired(
        images.filter((image) => accepted.has(image.id)),
        true,
      );
      filing.reload();
    },
  });
}

export type VideoFilingState = ReturnType<typeof useVideoFiling>;

/** 没有开启备案检查时的占位状态（非视频节点、节点未选中）。 */
export const NO_VIDEO_FILING: VideoFilingState = {
  check: undefined,
  reason: undefined,
  reload: () => {},
  checkFailed: false,
};

/** 标题行徽标的外观：和图片节点的备案标识同一套小标签。 */
const BADGE_CLASS =
  "bg-popover border-border pointer-events-auto inline-flex h-[18px] flex-none items-center gap-1 rounded-sm border px-1.5 text-[11px] leading-none font-medium transition-colors hover:bg-chrome-hover focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";

/** 核对当前引用和渠道，忽略上一组引用返回的备案状态。 */
export function useVideoFiling(
  modelKey: string | undefined,
  images: TaskNodeModel["filingImages"],
  required: string[],
) {
  const ids = [...new Set(images.map((image) => image.id))].join(",");
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    check?: Awaited<ReturnType<typeof checkGenerationFiling>>;
  }>();
  const key = JSON.stringify([modelKey, ids, version]);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    if (!modelKey) return;
    let active = true;
    let timer: number | undefined;
    const check = async () => {
      try {
        const data = await checkGenerationFiling(modelKey, ids ? ids.split(",") : []);
        if (!active) return;
        setResult({ key, check: data });
        if (data.images.some((image) => isFilingPending(image.state)))
          timer = window.setTimeout(() => void check(), 3000);
      } catch {
        if (active) setResult({ key });
      }
    };
    void check();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [ids, key, modelKey]);

  const loaded = result?.key === key;
  const check = loaded ? result.check : undefined;
  const blocking = images.find(
    (image) =>
      isCanvasFilingRequired(image, required) &&
      check?.images.find((item) => item.asset_id === image.id)?.state !== "active",
  );
  const reason =
    blocking &&
    (!loaded
      ? "正在检查参考图备案"
      : !check
        ? "无法检查备案状态"
        : !check.supported
          ? "当前模型渠道不支持备案引用"
          : `${blocking.label ?? "参考图"}尚未在当前渠道备案可用`);
  return { check, reason, reload, checkFailed: loaded && !check };
}

export function VideoFiling({
  vm,
  filing,
  disabled,
}: {
  vm: TaskNodeModel;
  filing: ReturnType<typeof useVideoFiling>;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const trigger = useRef<HTMLButtonElement>(null);
  const fallbackFocus = useRef<HTMLElement | null>(null);
  const canvasFiling = useCanvasFiling();
  const reduceMotion = useReducedMotion();
  const check = filing.check;
  const unfiled = getUnfiledVideoImages(vm.filingImages, check);
  const stateOf = (id: string) => check?.images.find((item) => item.asset_id === id)?.state;
  const submittable = unfiled.filter((image) => stateOf(image.id) === "missing");
  const visibleImages = showAll ? vm.filingImages : unfiled;
  const selectedIds = selected.filter((id) => submittable.some((image) => image.id === id));

  return (
    <>
      {check?.supported && unfiled.length > 0 && canvasFiling && (
        <motion.button
          ref={trigger}
          type="button"
          aria-label={`查看待备案图片 ${unfiled.length} 张`}
          title="查看待备案图片"
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: DURATION.fast, ease: EASE_OUT }}
          onClick={(event) => {
            fallbackFocus.current = event.currentTarget.parentElement;
            setShowAll(false);
            setSelected(submittable.map((image) => image.id));
            setOpen(true);
          }}
          className={cn(BADGE_CLASS, "text-status-warning")}
        >
          <FileCheck2 className="size-3" aria-hidden="true" />
          <span className="tabular-nums">{unfiled.length} 张待备案</span>
        </motion.button>
      )}
      {filing.checkFailed && vm.filingImages.length > 0 && (
        <button
          type="button"
          aria-label="重新检查参考图备案"
          title="暂时无法检查参考图备案，点击重试"
          className={cn(BADGE_CLASS, "text-muted-foreground")}
          onClick={filing.reload}
        >
          <RefreshCw className="size-3" aria-hidden="true" />
          状态未知
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          variant="chrome"
          finalFocus={() => trigger.current ?? fallbackFocus.current}
          className="top-auto bottom-0 flex max-h-[88svh] max-w-full translate-y-0 flex-col rounded-b-none p-5 motion-reduce:animate-none sm:top-1/2 sm:bottom-auto sm:max-h-[min(88svh,34rem)] sm:max-w-[35rem] sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <DialogHeader>
            <DialogTitle>参考图备案</DialogTitle>
            <DialogDescription>
              {check?.site === "cn-beijing"
                ? "方舟 · 当前模型渠道"
                : check?.site === "ap-southeast-1"
                  ? "BytePlus · 当前模型渠道"
                  : "查看当前模型渠道的备案状态"}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={!showAll ? "secondary" : "ghost"}
              aria-pressed={!showAll}
              onClick={() => setShowAll(false)}
            >
              待备案 {unfiled.length}
            </Button>
            <Button
              size="sm"
              variant={showAll ? "secondary" : "ghost"}
              aria-pressed={showAll}
              onClick={() => setShowAll(true)}
            >
              全部 {vm.filingImages.length}
            </Button>
            {filing.checkFailed && (
              <Button size="sm" variant="ghost" onClick={filing.reload}>
                重新检查
              </Button>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto py-2">
            {visibleImages.map((image, index) => {
              const state = stateOf(image.id);
              const linked = vm.refItems.find((item) => image.key === `source:${item.id}`);
              const manual = vm.manualRefItems.find((item) => item.assetId === image.id);
              const src = linked?.src ?? manual?.asset?.url;
              const name = image.label ?? manual?.asset?.fileName ?? `参考图 ${index + 1}`;
              return (
                <div
                  key={`${image.key}:${image.id}`}
                  className="hover:bg-muted/50 flex min-h-14 items-center gap-2 rounded-lg px-2"
                >
                  <label className="flex min-w-0 flex-1 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(image.id)}
                      disabled={state !== "missing" || disabled}
                      onChange={(event) =>
                        setSelected((ids) =>
                          event.target.checked
                            ? [...new Set([...ids, image.id])]
                            : ids.filter((id) => id !== image.id),
                        )
                      }
                      aria-label={`选择${name}`}
                    />
                    <span className="bg-muted size-9 shrink-0 overflow-hidden rounded-md">
                      {src && <img src={src} alt="" className="size-full object-cover" />}
                    </span>
                    <span className="min-w-0 truncate text-sm" title={name}>
                      {name}
                    </span>
                  </label>
                  <span
                    role="status"
                    className={
                      state === "active"
                        ? "text-status-success text-xs"
                        : "text-muted-foreground text-xs"
                    }
                  >
                    {state === "active" ? "已备案" : (labels[state ?? "checking"] ?? "待确认")}
                  </span>
                  {hasFilingRecord(state) && canvasFiling && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setOpen(false);
                        canvasFiling.show(image.id);
                      }}
                    >
                      查看记录
                    </Button>
                  )}
                </div>
              );
            })}
            {visibleImages.length === 0 && (
              <p className="text-muted-foreground px-2 py-6 text-center text-sm">
                {filing.checkFailed
                  ? "暂时无法检查备案状态"
                  : !check
                    ? "正在检查备案状态…"
                    : !check.supported
                      ? "当前模型渠道不支持备案引用"
                      : "没有待处理的参考图"}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              disabled={disabled || selectedIds.length === 0 || !canvasFiling || !check?.supported}
              onClick={() => {
                if (!canvasFiling || !check?.supported) return;
                const submitted = vm.filingImages.filter((image) => selectedIds.includes(image.id));
                setOpen(false);
                startVideoFiling(canvasFiling, vm, filing, submitted);
              }}
            >
              去备案{selectedIds.length > 0 ? ` · ${selectedIds.length} 张` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
