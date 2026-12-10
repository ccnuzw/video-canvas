import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { RefreshCw, ScanFace } from "lucide-react";

import type { FilingBatch } from "@/api/virtual-human/filing-batch";
import { ChromeButton, ChromeTooltip } from "@/components/canvas/chrome/chrome";
import { AssetCover } from "@/components/assets/asset-card";
import { GLASS_POPUP } from "@/components/admin-ui/glass";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { filingChannelLabel } from "@/components/virtual-human/filing-channel-picker";
import { FilingRecordsBody } from "@/components/virtual-human/filing-records";
import { FilingStatus } from "@/components/virtual-human/filing-status";
import { HumanDetailDialog } from "@/components/virtual-human/human-detail-dialog";
import { useVirtualHumans } from "@/hooks/use-virtual-humans";
import { cn } from "@/lib/utils";
import type { FlowNode } from "@/types";
import { filingUnconfigured } from "@/utils/virtual-human/virtual-human";
import {
  canvasFilingRows,
  canvasImageFilingSummaries,
  type CanvasFilingRow,
  type ImageFilingSummary,
} from "@/utils/virtual-human/canvas-filing";

import { CanvasFilingDialog, type CanvasFilingRequest } from "./canvas-filing-dialog";

type FilingView = "images" | "batches";
type FilingFilter = "all" | "inProgress" | "attention" | "active";

type CanvasFilingActions = {
  start: (request: CanvasFilingRequest) => void;
  show: (assetId?: string, filter?: FilingFilter) => void;
  imageSummaries: ReadonlyMap<string, ImageFilingSummary> | "unavailable" | null;
};

const CanvasFilingContext = createContext<CanvasFilingActions | null>(null);

export function useCanvasFiling() {
  return useContext(CanvasFilingContext);
}

export function CanvasFilingEntry() {
  const filing = useCanvasFiling();
  if (!filing) return null;
  return (
    <ChromeTooltip label="人像备案" side="right">
      <ChromeButton
        size="lg"
        aria-label="人像备案"
        aria-haspopup="dialog"
        onClick={() => filing.show()}
      >
        <ScanFace />
      </ChromeButton>
    </ChromeTooltip>
  );
}

export function CanvasFilingProvider({
  children,
  nodes,
  locate,
}: {
  children: ReactNode;
  nodes: FlowNode[];
  locate: (nodeId: string) => boolean;
}) {
  const [request, setRequest] = useState<CanvasFilingRequest | null>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<FilingView>("images");
  const [filter, setFilter] = useState<FilingFilter>("all");
  const [focus, setFocus] = useState<string>();
  const [recentBatch, setRecentBatch] = useState<FilingBatch>();
  const [batchSeed, setBatchSeed] = useState<FilingBatch>();
  const [batchAsset, setBatchAsset] = useState<string>();
  const [detail, setDetail] = useState<{ id: string; replaceImageId?: string } | null>(null);
  const humans = useVirtualHumans();
  const drawerNodes = open ? nodes : null;
  const rows = useMemo(
    () => canvasFilingRows(drawerNodes ?? [], humans.humans ?? []),
    [drawerNodes, humans.humans],
  );
  const imageSummaries = useMemo<CanvasFilingActions["imageSummaries"]>(() => {
    if (humans.humans) return canvasImageFilingSummaries(humans.humans);
    return humans.error ? "unavailable" : null;
  }, [humans.humans, humans.error]);
  const assetIds = useMemo(() => new Set(rows.map((row) => row.asset.id)), [rows]);
  const closeRequest = useCallback(() => setRequest(null), []);
  const { reload } = humans;
  const show = useCallback(
    (assetId?: string, nextFilter?: FilingFilter) => {
      setFocus(assetId);
      if (assetId || focus || batchAsset || nextFilter) {
        setView("images");
        setFilter(nextFilter ?? "all");
        setBatchAsset(undefined);
      }
      setOpen(true);
      reload();
    },
    [batchAsset, focus, reload],
  );
  /** 读到了真人库、但管理员还没配可用渠道：不出徽标、入口和按钮，免得点了只弹「没有可用渠道」 */
  const unconfigured = filingUnconfigured(humans);
  const context = useMemo<CanvasFilingActions | null>(
    () => (unconfigured ? null : { start: setRequest, show, imageSummaries }),
    [unconfigured, show, imageSummaries],
  );
  const showBatch = (batch?: FilingBatch, assetId?: string) => {
    setBatchSeed(batch);
    setBatchAsset(assetId);
    setView("batches");
    setOpen(true);
  };
  /** 关掉选图弹窗，转到抽屉里看这个批次 */
  const openProgress = (batch: FilingBatch) => {
    closeRequest();
    reload();
    setFocus(undefined);
    setRecentBatch(batch);
    showBatch(batch);
  };
  /** 有图片真正入队：通知发起方，再看进度 */
  const accept = (batch: FilingBatch) => {
    request?.onAccepted?.(batch);
    if (request?.keepResultOpen) {
      setRecentBatch(batch);
      reload();
    } else {
      openProgress(batch);
    }
  };
  const openHuman = (id: string, replaceImageId?: string) => setDetail({ id, replaceImageId });
  const historyAsset = batchAsset ?? focus;
  const scopedRows = focus ? rows.filter((row) => row.asset.id === focus) : rows;
  const visibleRows = filter === "all" ? scopedRows : scopedRows.filter(filingFilters[filter]);

  return (
    <CanvasFilingContext.Provider value={context}>
      {children}
      <Sheet
        open={open && !request}
        modal={false}
        disablePointerDismissal
        onOpenChange={(next) => !next && setOpen(false)}
      >
        <SheetContent
          side="left"
          showOverlay={false}
          className={cn(
            GLASS_POPUP,
            "border-chrome-border w-[min(26rem,calc(100vw-1rem))] gap-0 sm:max-w-[26rem]",
          )}
        >
          <SheetHeader>
            <SheetTitle>人像备案</SheetTitle>
            <SheetDescription>当前画布 · 当前账号 · 图片状态与处理记录</SheetDescription>
          </SheetHeader>
          <div className="grid grid-cols-3 gap-2 px-4 pb-3" aria-label="备案状态概览">
            {(
              [
                ["inProgress", "进行中"],
                ["attention", "需处理"],
                ["active", "已备案"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === "images" && filter === value}
                onClick={() => {
                  setView("images");
                  setFilter(view === "images" && filter === value ? "all" : value);
                }}
                className={cn(
                  "border-chrome-border bg-muted/40 hover:bg-muted/70 rounded-xl border px-2.5 py-2 text-left transition-colors",
                  view === "images" && filter === value && "border-primary/50 bg-primary/5",
                )}
              >
                <span className="text-foreground block text-lg leading-none font-semibold tabular-nums">
                  {filingCount(scopedRows, value)}
                </span>
                <span className="text-muted-foreground mt-1 block text-xs">{label}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 px-4 pb-2" aria-label="备案视图">
            <Button
              size="sm"
              variant={view === "images" && filter === "all" ? "secondary" : "ghost"}
              aria-pressed={view === "images" && filter === "all"}
              onClick={() => {
                setView("images");
                setFilter("all");
              }}
            >
              全部
            </Button>
            <Button
              size="sm"
              variant={view === "images" && filter === "active" ? "secondary" : "ghost"}
              aria-pressed={view === "images" && filter === "active"}
              onClick={() => {
                setView("images");
                setFilter("active");
              }}
            >
              已备案 {filingCount(scopedRows, "active")}
            </Button>
            <Button
              className="ml-auto"
              size="sm"
              variant={view === "batches" ? "secondary" : "ghost"}
              aria-pressed={view === "batches"}
              onClick={() => showBatch()}
            >
              批次记录
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="刷新备案状态"
              className="shrink-0"
              onClick={reload}
            >
              <RefreshCw />
            </Button>
          </div>
          {view === "batches" ? (
            <FilingRecordsBody
              key={batchSeed?.id ?? batchAsset ?? "history"}
              open={open}
              seed={batchSeed}
              onHuman={openHuman}
              assetIds={historyAsset ? new Set([historyAsset]) : assetIds}
              embedded
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
              {(focus || recentBatch) && (
                <div className="mb-2 flex flex-wrap justify-end gap-1">
                  {focus && (
                    <Button size="sm" variant="ghost" onClick={() => setFocus(undefined)}>
                      查看整个画布
                    </Button>
                  )}
                  {recentBatch && (
                    <Button size="sm" variant="ghost" onClick={() => showBatch(recentBatch)}>
                      查看本次提交
                    </Button>
                  )}
                </div>
              )}
              {humans.loading && (
                <p role="status" className="text-muted-foreground text-sm">
                  正在读取备案状态…
                </p>
              )}
              {humans.error && (
                <Button size="sm" variant="outline" onClick={reload}>
                  加载失败，重试
                </Button>
              )}
              {humans.humans && (
                <CanvasFilingList
                  rows={visibleRows}
                  filter={filter}
                  onHuman={openHuman}
                  onHandle={(assetId) =>
                    showBatch(
                      recentBatch?.items.some((item) => item.asset_id === assetId)
                        ? recentBatch
                        : undefined,
                      assetId,
                    )
                  }
                  onLocate={locate}
                />
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>
      <CanvasFilingDialog
        request={request}
        humans={humans}
        onClose={closeRequest}
        onAccepted={accept}
        onDone={openProgress}
      />
      <HumanDetailDialog
        human={humans.humans?.find((human) => human.id === detail?.id) ?? null}
        humans={humans.humans ?? []}
        filingReady={humans.filingReady}
        channels={humans.filingChannels}
        replaceImageId={detail?.replaceImageId}
        onClose={() => setDetail(null)}
        onChange={humans.upsert}
        onRemoved={(id) => {
          humans.drop(id);
          setDetail(null);
        }}
      />
    </CanvasFilingContext.Provider>
  );
}

function CanvasFilingList({
  rows,
  filter,
  onHuman,
  onHandle,
  onLocate,
}: {
  rows: CanvasFilingRow[];
  filter: FilingFilter;
  onHuman: (id: string) => void;
  onHandle: (assetId: string) => void;
  onLocate: (id: string) => void;
}) {
  const items = rows;
  if (!items.length)
    return (
      <p className="text-muted-foreground py-3 text-sm">
        {filter === "active"
          ? "当前没有已备案图片"
          : filter === "attention"
            ? "当前没有需要处理的图片"
            : filter === "inProgress"
              ? "当前没有进行中的备案"
              : "暂无备案记录"}
      </p>
    );
  return (
    <ul className="divide-y">
      {items.map(({ asset, nodeId, human, filings }) => (
        <li key={asset.id} className="flex items-start gap-3 py-3">
          <button
            type="button"
            aria-label={`定位 ${human.name} 的图片`}
            onClick={() => onLocate(nodeId)}
            className="bg-muted focus-visible:ring-ring relative size-14 shrink-0 overflow-hidden rounded-xl focus-visible:ring-2"
          >
            <AssetCover asset={asset} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" title={human.name}>
              {human.name}
            </p>
            {filter === "active" ? (
              <p className="text-muted-foreground truncate text-xs" title={activeChannels(filings)}>
                {activeChannels(filings)}
              </p>
            ) : (
              filings.map((filing) => (
                <div key={filing.channel} className="mt-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs">
                    <span className="text-muted-foreground break-all">
                      {filingChannelLabel(filing.site, filing.channel)}
                    </span>
                    <FilingStatus status={filing.status} phase={filing.phase} />
                  </div>
                  {filing.status === "failed" && (
                    <p className="text-muted-foreground line-clamp-2 text-xs break-words">
                      {filing.diagnostic?.message || filing.error || "打开详情查看可用操作"}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="flex shrink-0 gap-1">
            {filter !== "active" && filings.some(isFilingAttention) && (
              <Button size="xs" variant="secondary" onClick={() => onHandle(asset.id)}>
                处理
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={() => onHuman(human.id)}>
              详情
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function activeChannels(filings: CanvasFilingRow["filings"]) {
  return filings
    .filter(({ status }) => status === "active")
    .map(({ site, channel }) => filingChannelLabel(site, channel))
    .join(" · ");
}

function isFilingAttention(filing: CanvasFilingRow["filings"][number]) {
  return filing.status === "failed" || filing.phase === "paused" || filing.canRefresh;
}

const filingFilters = {
  active: ({ filings }: CanvasFilingRow) => filings.some(({ status }) => status === "active"),
  attention: ({ filings }: CanvasFilingRow) => filings.some(isFilingAttention),
  inProgress: ({ filings }: CanvasFilingRow) =>
    filings.some((filing) => filing.status !== "active" && !isFilingAttention(filing)),
};

function filingCount(rows: CanvasFilingRow[], filter: Exclude<FilingFilter, "all">) {
  return new Set(rows.filter(filingFilters[filter]).map(({ asset }) => asset.id)).size;
}
