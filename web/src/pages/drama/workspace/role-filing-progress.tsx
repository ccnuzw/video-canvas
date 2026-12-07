import { useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

import type { FilingChannelOption, VirtualHumanDto } from "@/api/virtual-human/type";
import { MediaPreview } from "@/components/canvas/media-preview";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { filingChannelLabel } from "@/components/virtual-human/filing-channel-picker";
import { DURATION, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { AssetItem } from "@/utils/drama/assets";
import { roleFilingProgress, ROLE_FILING_LABEL } from "@/utils/drama/role-filing";
import { FilingViewToggle, filingImageGrid, type FilingView } from "./role-filing-view";

const filters = ["all", "pending", "attention", "active"] as const;
const emptyOwners = new Map<string, VirtualHumanDto>();
type FilingFilter = (typeof filters)[number];
type FilingRow = ReturnType<typeof roleFilingProgress>[number];
type FilingImage = FilingRow & { asset: NonNullable<FilingRow["asset"]> };

type RoleFilingProgressProps = {
  items: readonly AssetItem[];
  owners?: ReadonlyMap<string, VirtualHumanDto>;
  channels?: readonly FilingChannelOption[];
  loading?: boolean;
  unavailableReason?: string;
  onRetry?: () => void;
  onRecords: () => void;
  onHuman?: (id: string, imageId?: string) => void;
};

function roleName({ name, look }: AssetItem) {
  return look ? `${name} · ${look}` : name;
}

function FilingStatus({ state }: { state: FilingRow["state"] }) {
  return (
    <span
      className={cn(
        "text-xs",
        state === "active" && "text-status-success",
        state === "attention" && "text-destructive",
        state !== "active" && state !== "attention" && "text-muted-foreground",
      )}
    >
      {ROLE_FILING_LABEL[state]}
    </span>
  );
}

function FilingResult({
  row,
  view,
  onOpen,
}: {
  row: FilingImage;
  view: FilingView;
  onOpen: (key: string) => void;
}) {
  const names = row.items.map(roleName);
  const action = {
    "aria-label": `查看 ${names[0]} 的形象详情`,
    "data-filing-detail": row.key,
    onClick: () => onOpen(row.key),
  };

  if (view === "grid") {
    return (
      <li className="border-border bg-card hover:bg-muted relative min-w-0 overflow-hidden rounded-lg border">
        <div className="bg-muted relative aspect-[4/3]" aria-hidden="true">
          <MediaPreview src={row.asset.url} mode="thumb" />
        </div>
        <div className="min-w-0 space-y-0.5 p-2">
          <p className="truncate text-sm font-medium" title={names[0]}>
            {names[0]}
          </p>
          <p className="flex flex-wrap items-baseline gap-x-1">
            <FilingStatus state={row.state} />
            {names.length > 1 && (
              <span className="text-muted-foreground text-xs">· {names.length} 个角色</span>
            )}
          </p>
        </div>
        <button
          type="button"
          {...action}
          className="focus-visible:ring-ring absolute inset-0 cursor-pointer rounded-lg focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
        />
      </li>
    );
  }

  return (
    <li className="flex min-w-0 items-center gap-3 py-2">
      <div
        className="bg-muted relative size-10 shrink-0 overflow-hidden rounded"
        aria-hidden="true"
      >
        <MediaPreview src={row.asset.url} mode="thumb" fit="cover" />
      </div>
      <div className="min-w-0 flex-1 text-sm break-words">
        <p className="font-medium">{names.join("、")}</p>
        <FilingStatus state={row.state} />
      </div>
      <Button variant="ghost" size="sm" {...action}>
        查看详情
      </Button>
    </li>
  );
}

function FilingImageDetail({
  row,
  channelLabel,
  onHuman,
  onRecords,
}: {
  row?: FilingImage;
  channelLabel?: string;
  onHuman?: RoleFilingProgressProps["onHuman"];
  onRecords: () => void;
}) {
  if (!row || !channelLabel) {
    return <p role="status">当前形象暂不可查看，请返回本剧备案进度。</p>;
  }
  const reason = row.filing?.diagnostic?.message || row.filing?.error;
  const humanId = row.human?.id;

  return (
    <div className="min-h-0 space-y-3 overflow-auto">
      <div className="bg-muted relative h-[min(36dvh,280px)] overflow-hidden rounded-lg">
        <MediaPreview src={row.asset.url} alt={roleName(row.items[0])} mode="full" />
      </div>
      <p className="flex flex-wrap items-baseline gap-2 text-sm">
        {channelLabel}
        <FilingStatus state={row.state} />
      </p>
      <ul className="space-y-1 text-sm break-words">
        {row.items.map((item) => (
          <li key={item.id}>{roleName(item)}</li>
        ))}
      </ul>
      {row.state === "attention" && reason && (
        <p className="text-destructive text-sm break-all">{reason}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {humanId && row.state !== "unfiled" && onHuman && (
          <Button variant="outline" size="sm" onClick={() => onHuman(humanId, row.imageId)}>
            查看备案操作
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onRecords}>
          账户备案记录
        </Button>
      </div>
    </div>
  );
}

export function RoleFilingProgress({
  items,
  owners = emptyOwners,
  channels = [],
  loading,
  unavailableReason,
  onRetry,
  onRecords,
  onHuman,
}: RoleFilingProgressProps) {
  const [selectedChannel, setSelectedChannel] = useState("");
  const [filter, setFilter] = useState<FilingFilter>("all");
  const [view, setView] = useState<FilingView>("list");
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const introRef = useRef<HTMLParagraphElement>(null);
  const returnTarget = useRef<{ key: string; scrollTop: number } | null>(null);
  const reduceMotion = useReducedMotion();
  const channel = channels.find(({ key }) => key === selectedChannel) ?? channels[0];
  const rows = channel && !unavailableReason ? roleFilingProgress(items, owners, channel.key) : [];
  const images = rows.filter((row): row is FilingImage => row.asset !== null);
  const missing = rows.filter(({ state }) => state === "missing").flatMap(({ items }) => items);
  const shown = images.filter(({ state }) => filter === "all" || state === filter);
  const hasDetail = detailKey !== null;

  useLayoutEffect(() => {
    if (hasDetail) {
      backRef.current?.focus();
      return;
    }
    const previous = returnTarget.current;
    if (!previous) return;
    returnTarget.current = null;
    const results = resultsRef.current;
    if (results) results.scrollTop = previous.scrollTop;
    const buttons = results?.querySelectorAll<HTMLButtonElement>("[data-filing-detail]");
    const opener = Array.from(buttons ?? []).find(
      (button) => button.dataset.filingDetail === previous.key,
    );
    const fallback = toolbarRef.current?.querySelector<HTMLButtonElement>(
      'button[aria-pressed="true"]',
    );
    (opener ?? fallback ?? introRef.current)?.focus({ preventScroll: true });
  }, [hasDetail]);

  const openDetail = (key: string) => {
    returnTarget.current = { key, scrollTop: resultsRef.current?.scrollTop ?? 0 };
    setDetailKey(key);
  };

  if (detailKey !== null) {
    return (
      <>
        <h3 className="text-base font-medium">当前形象详情</h3>
        <FilingImageDetail
          row={images.find(({ key }) => key === detailKey)}
          channelLabel={channel && filingChannelLabel(channel.site, channel.key)}
          onHuman={onHuman}
          onRecords={onRecords}
        />
        <div className="border-t pt-3">
          <Button ref={backRef} variant="outline" size="sm" onClick={() => setDetailKey(null)}>
            返回本剧备案进度
          </Button>
        </div>
      </>
    );
  }

  const showControls = loading || (channel && !unavailableReason);

  return (
    <>
      <p ref={introRef} tabIndex={-1} className="text-muted-foreground text-sm">
        查看全剧角色的当前形象，同一张图片只计一次。
      </p>
      {showControls ? (
        <>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            备案渠道
            <select
              className="bg-background min-h-8 max-w-full rounded-md border px-2"
              value={channel?.key ?? ""}
              disabled={loading}
              onChange={(event) => setSelectedChannel(event.target.value)}
            >
              {loading && <option value="">正在加载…</option>}
              {channels.map(({ key, site }) => (
                <option key={key} value={key}>
                  {filingChannelLabel(site, key)}
                </option>
              ))}
            </select>
          </label>
          <div aria-label="按备案状态筛选" role="group" className="flex flex-wrap gap-1">
            {filters.map((state) => (
              <Button
                key={state}
                variant={state === filter ? "secondary" : "ghost"}
                size="sm"
                disabled={loading}
                aria-pressed={state === filter}
                onClick={() => setFilter(state)}
              >
                {state === "all" ? "全部" : ROLE_FILING_LABEL[state]}
                {!loading &&
                  ` · ${state === "all" ? images.length : images.filter((row) => row.state === state).length} 张`}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            <span className="text-sm font-medium">显示方式</span>
            <FilingViewToggle view={view} onChange={setView} groupRef={toolbarRef} />
          </div>
          <div ref={resultsRef} className="min-h-0 space-y-3 overflow-auto p-1" aria-busy={loading}>
            {loading ? (
              <div
                aria-label="正在加载备案状态"
                role="status"
                className={view === "grid" ? filingImageGrid : "space-y-2"}
              >
                {Array.from({ length: 3 }, (_, index) => (
                  <Skeleton key={index} className={view === "grid" ? "aspect-square" : "h-12"} />
                ))}
              </div>
            ) : shown.length > 0 ? (
              <motion.ul
                key={view}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: DURATION.fast, ease: EASE_OUT }}
                className={view === "grid" ? filingImageGrid : "divide-y"}
              >
                {shown.map((row) => (
                  <FilingResult key={row.key} row={row} view={view} onOpen={openDetail} />
                ))}
              </motion.ul>
            ) : (
              <p className="text-muted-foreground text-sm">
                {rows.length ? "没有符合此状态的形象。" : "本剧暂无角色。"}
              </p>
            )}
            {!loading && filter === "all" && missing.length > 0 && (
              <details className="border-t pt-2 text-sm">
                <summary className="cursor-pointer">{missing.length} 个角色暂无形象</summary>
                <p className="text-muted-foreground mt-1 break-words">
                  {missing.map(roleName).join("、")}
                </p>
              </details>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-muted-foreground text-sm">
            {unavailableReason ?? "暂无可用的备案渠道。"}
          </p>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              重新加载
            </Button>
          )}
        </div>
      )}
    </>
  );
}
