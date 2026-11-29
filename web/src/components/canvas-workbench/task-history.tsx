import type { ReactNode } from "react";
import { useReactFlow } from "@xyflow/react";
import { History, LoaderCircle } from "lucide-react";

import { useFocusNode } from "@/components/canvas-editor/use-focus-node";
import { DialogSession } from "@/components/dialog-session";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { CanvasEdge, CanvasNode } from "@/types";

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "等待中", tone: "text-muted-foreground" },
  queued: { label: "排队中", tone: "text-muted-foreground" },
  running: { label: "生成中", tone: "text-status-running" },
  finalizing: { label: "即将完成", tone: "text-status-running" },
  succeeded: { label: "已完成", tone: "text-status-success" },
  failed: { label: "失败", tone: "text-destructive" },
  canceled: { label: "已取消", tone: "text-muted-foreground" },
  expired: { label: "已超时", tone: "text-destructive" },
};

const KIND: Record<string, string> = {
  video: "视频",
  image: "图片",
  audio: "音频",
  text: "文本",
  "storyboard-split": "拆分镜",
  "character-voice": "角色音色",
};

const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** 任务抽屉仅消费会话允许展示的字段。 */
export type CanvasTaskRow = {
  /** 列表键，跨任务类型唯一。 */
  key: string;
  /** 可定位的画布节点 ID。 */
  nodeId: string;
  /** 任务种类。 */
  kind: string;
  /** 服务端任务状态。 */
  status: string;
  /** ISO 时间。 */
  timestamp: string;
  /** 会话授权展示的补充文本。 */
  detail?: string;
  /** 只在账户授权范围内提供的积分。 */
  credits?: number;
};

/** 工作台交给数据适配器的抽屉会话。 */
export type TaskHistoryView = {
  /** 抽屉当前是否打开。 */
  open: boolean;
  /** 成功定位后关闭抽屉。 */
  onPicked: () => void;
};

/** 保持工作台与任务请求和私有任务库解耦。 */
export type CanvasTasksAdapter = (view: TaskHistoryView) => ReactNode;

export function TaskHistoryList({
  rows,
  loading,
  retry,
  onPicked,
}: {
  rows: CanvasTaskRow[];
  loading: boolean;
  retry?: () => void;
  onPicked: () => void;
}) {
  const { getNode } = useReactFlow<CanvasNode, CanvasEdge>();
  const focusNode = useFocusNode();

  if (rows.length === 0 || retry) {
    return (
      <div
        role="status"
        className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm"
      >
        {retry ? (
          <>
            <span>任务历史加载失败</span>
            <Button variant="outline" onClick={retry}>
              重试
            </Button>
          </>
        ) : loading ? (
          <>
            <LoaderCircle className="size-4 animate-spin" />
            正在加载任务
          </>
        ) : (
          <>
            <History className="size-8 opacity-40" />
            这张画布还没有生成过内容。
          </>
        )}
      </div>
    );
  }

  return (
    <ul className="flex min-h-0 flex-col gap-1 overflow-y-auto px-2 pb-4">
      {rows.map((row) => {
        const node = getNode(row.nodeId);
        const status = Object.hasOwn(STATUS, row.status) ? STATUS[row.status] : undefined;
        const time = new Date(row.timestamp);
        return (
          <li key={row.key}>
            <button
              type="button"
              disabled={!node}
              className="hover:bg-accent focus-visible:bg-accent flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm outline-none disabled:opacity-60"
              onClick={() => {
                if (focusNode(row.nodeId)) onPicked();
              }}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium">
                  {node?.data.label ?? "已删除的节点"}
                  <span className="text-muted-foreground ml-1.5 text-xs font-normal">
                    {Object.hasOwn(KIND, row.kind) ? KIND[row.kind] : row.kind}
                  </span>
                </span>
                <span className="text-muted-foreground truncate text-xs">
                  {[
                    Number.isFinite(time.getTime()) ? timeFormat.format(time) : undefined,
                    row.detail,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                <span className={cn("font-medium", status?.tone)}>
                  {status?.label ?? "未知状态"}
                </span>
                {row.credits !== undefined && (
                  <span className="text-muted-foreground font-mono tabular-nums">
                    {row.credits} 积分
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function CanvasTaskHistory({
  open,
  onOpenChange,
  adapter,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  adapter: CanvasTasksAdapter;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-96 gap-0 sm:max-w-96">
        <SheetHeader>
          <SheetTitle>任务历史</SheetTitle>
          <SheetDescription className="sr-only">这张画布上的生成记录</SheetDescription>
        </SheetHeader>
        <DialogSession open={open}>
          {adapter({ open, onPicked: () => onOpenChange(false) })}
        </DialogSession>
      </SheetContent>
    </Sheet>
  );
}
