import { useLayoutEffect } from "react";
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

export function ImageFilingBadgeViewport() {
  const store = useStoreApi();
  useLayoutEffect(() => {
    const sync = ({ domNode, transform }: ReturnType<typeof store.getState>) => {
      domNode?.style.setProperty("--filing-badge-compact-size", `${16 / transform[2]}px`);
    };
    sync(store.getState());
    return store.subscribe((next, previous) => {
      if (next.domNode !== previous.domNode || next.transform[2] !== previous.transform[2]) {
        sync(next);
      }
    });
  }, [store]);
  return null;
}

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
  if (tooSmall) return null;
  const { icon: Icon, text, tone } = BADGES[status];
  return (
    <span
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
