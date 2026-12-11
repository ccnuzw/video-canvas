import { useLayoutEffect, useRef } from "react";
import { useStore, useStoreApi } from "@xyflow/react";
import { Check, Circle, Clock3, HelpCircle, TriangleAlert } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { useLowDetail } from "@/components/canvas/hooks/use-low-detail";
import { DURATION, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  IMAGE_FILING_SUMMARY_LABELS,
  type ImageFilingSummary,
} from "@/utils/virtual-human/canvas-filing";

import { useCanvasFiling } from "./canvas-filing";

const BADGES = {
  active: { icon: Check, text: IMAGE_FILING_SUMMARY_LABELS.active, tone: "text-status-success" },
  attention: {
    icon: TriangleAlert,
    text: IMAGE_FILING_SUMMARY_LABELS.attention,
    tone: "text-destructive",
  },
  pending: { icon: Clock3, text: IMAGE_FILING_SUMMARY_LABELS.pending, tone: "text-status-warning" },
  missing: { icon: Circle, text: "未备案", tone: "text-muted-foreground" },
  unavailable: { icon: HelpCircle, text: "状态未知", tone: "text-muted-foreground" },
} as const;

export function ImageFilingBadge({ assetId, shortSide }: { assetId: string; shortSide: number }) {
  const summaries = useCanvasFiling()?.imageSummaries;
  if (!summaries) return null;
  const status = summaries === "unavailable" ? summaries : (summaries.get(assetId) ?? "missing");
  return <FilingBadge status={status} shortSide={shortSide} />;
}

function FilingBadge({
  status,
  shortSide,
}: {
  status: ImageFilingSummary | "missing" | "unavailable";
  shortSide: number;
}) {
  const compact = useLowDetail();
  const tooSmall = useStore((state) => state.transform[2] * shortSide < 24);
  const reduceMotion = useReducedMotion();
  const store = useStoreApi();
  const badge = useRef<HTMLSpanElement>(null);
  // 缩小后的图标保持约 16 屏幕像素：尺寸变量只写在徽标自己身上。
  // 别写到画布根节点：自定义属性会被继承，每个缩放帧都会让整张画布几千个元素重算样式
  useLayoutEffect(() => {
    const element = badge.current;
    if (!compact || !element) return;
    const sync = (zoom: number) =>
      element.style.setProperty("--filing-badge-compact-size", `${16 / zoom}px`);
    sync(store.getState().transform[2]);
    return store.subscribe((next, previous) => {
      if (next.transform[2] !== previous.transform[2]) sync(next.transform[2]);
    });
  }, [compact, store, tooSmall]);
  if (tooSmall) return null;
  const { icon: Icon, text, tone } = BADGES[status];
  return (
    <span
      ref={badge}
      role="status"
      className={cn(
        "bg-popover text-popover-foreground border-border pointer-events-none -ml-0.5 inline-flex flex-none items-center justify-center rounded-sm border text-[11px] leading-none",
        compact ? "size-[var(--filing-badge-compact-size,32px)]" : "h-[18px] px-1",
      )}
    >
      <motion.span
        key={status}
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: DURATION.fast, ease: EASE_OUT }}
        className={cn("inline-flex items-center gap-1", compact && "size-full justify-center")}
      >
        <Icon aria-hidden="true" className={cn(tone, compact ? "size-3/4" : "size-3")} />
        <span className={compact ? "sr-only" : undefined}>{text}</span>
      </motion.span>
    </span>
  );
}
