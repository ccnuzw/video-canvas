import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CloudAlert, LoaderCircle, RefreshCw } from "lucide-react";

import { DURATION, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { SaveStatus } from "@/utils/canvas/save-status";

import { CanvasTitle } from "./canvas-title";

const SYNC_TEXT: Record<SaveStatus, string> = {
  loading: "连接中",
  saved: "已同步",
  saving: "同步中",
  error: "连接中断 · 重试",
  conflict: "有冲突待处理",
};

const SAVE_TEXT: Record<SaveStatus, string> = {
  loading: "加载中",
  saved: "已保存",
  saving: "正在保存",
  error: "保存失败 · 重试",
  conflict: "存在冲突",
};

/**
 * 保存状态：正在保存转圈（连续编辑期间一直保持，不来回闪），保存好的字 2 秒后收起只留勾，失败标红可点重试。
 * 调用方以 status 作 key，状态一变就重挂，收起的计时从头算。
 */
function SaveIndicator({
  status,
  onSave,
  syncing,
}: {
  status: SaveStatus;
  onSave?: () => void;
  syncing: boolean;
}) {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (status !== "saved" || syncing) return;
    const timer = window.setTimeout(() => setQuiet(true), 2000);
    return () => window.clearTimeout(timer);
  }, [status, syncing]);

  const Icon =
    status === "saving" || status === "loading"
      ? LoaderCircle
      : status === "error"
        ? CloudAlert
        : status === "conflict"
          ? RefreshCw
          : Check;
  const error = status === "error";
  const clickable = error && !!onSave;

  return (
    <button
      type="button"
      role="status"
      disabled={!clickable}
      onClick={onSave}
      className={cn(
        "text-muted-foreground flex h-8 items-center gap-1.5 rounded-full pr-2.5 pl-1.5 text-xs transition-colors",
        error && "text-destructive hover:bg-destructive/10 cursor-pointer",
      )}
    >
      <Icon className={cn("size-3.5 shrink-0", status === "saving" && "animate-spin")} />
      <AnimatePresence>
        {!quiet && (
          <motion.span
            key={status}
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: "auto" }}
            exit={{ opacity: 0, width: 0 }}
            transition={{ duration: DURATION.slow, ease: EASE_OUT }}
            className="overflow-hidden whitespace-nowrap"
          >
            {(syncing ? SYNC_TEXT : SAVE_TEXT)[status]}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}

/** 公共名称与保存状态，交互由当前会话提供。 */
export function CanvasIdentity({
  title,
  rename,
  status,
  save,
  syncing = false,
}: {
  title: string;
  rename?: (title: string) => void;
  status?: SaveStatus;
  save?: () => void;
  syncing?: boolean;
}) {
  return (
    <>
      <CanvasTitle title={title} onRename={rename} readOnly={!rename} />
      {status && <SaveIndicator key={status} status={status} onSave={save} syncing={syncing} />}
    </>
  );
}
