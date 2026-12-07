import { useState } from "react";
import { ScanFace } from "lucide-react";

import type { AssetDto } from "@/api/asset/type";
import { FILING_BATCH_LIMIT } from "@/api/virtual-human/filing-batch";
import type { FilingChannelOption, VirtualHumanDto } from "@/api/virtual-human/type";
import { MediaPreview } from "@/components/canvas/media-preview";
import { DialogSession } from "@/components/dialog-session";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { filterAssets, type AssetItem, type EpisodeFilter } from "@/utils/drama/assets";
import { enrollTarget } from "@/utils/virtual-human/virtual-human";
import { roleFilingSummary } from "@/utils/drama/role-filing";
import { RoleFilingProgress } from "./role-filing-progress";
import { FilingViewToggle, filingImageGrid, type FilingView } from "./role-filing-view";

type RoleFilingEntryProps = {
  /** 短剧画布的资产。 */
  items: readonly AssetItem[];
  /** 当前分集范围。 */
  filter: EpisodeFilter;
  /** 列表上已选的节点。 */
  selectedIds: ReadonlySet<string>;
  /** 是否可发起备案。 */
  available: boolean;
  /** 是否正在加载备案配置与状态。 */
  loading?: boolean;
  /** 暂不可用时显示的原因。 */
  unavailableReason?: string;
  /** 重试读取备案配置。 */
  onRetryConfiguration?: () => void;
  /** 已入真人库的素材，用于选图状态提示。 */
  owners?: ReadonlyMap<string, VirtualHumanDto>;
  /** 可查询的备案渠道。 */
  channels?: readonly FilingChannelOption[];
  /** 打开指定图的所属真人及备案操作。 */
  onHuman?: (id: string, imageId?: string) => void;
  /** 进入渠道及归属表单。 */
  onContinue: (assets: AssetDto[]) => void;
  /** 查看已提交的备案记录。 */
  onRecords: () => void;
};

export function RoleFilingEntry(props: RoleFilingEntryProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <ScanFace aria-hidden="true" />
        批量备案
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
        <DialogSession open={open}>
          <RoleFilingPicker
            {...props}
            onContinue={(assets) => {
              setOpen(false);
              props.onContinue(assets);
            }}
            onRecords={() => {
              setOpen(false);
              props.onRecords();
            }}
            onHuman={
              props.onHuman &&
              ((id, imageId) => {
                setOpen(false);
                props.onHuman?.(id, imageId);
              })
            }
          />
        </DialogSession>
      </DialogContent>
    </Dialog>
  );
}

function roleFilingRows(items: readonly AssetItem[], filter: EpisodeFilter) {
  const seen = new Set<string>();
  return filterAssets(items, "character", filter).flatMap((item) => {
    const asset = enrollTarget(item);
    if (asset && seen.has(asset.id)) return [];
    if (asset) seen.add(asset.id);
    return [{ item, asset }];
  });
}

function statusOf(item: AssetItem, asset: AssetDto | null, owners: RoleFilingEntryProps["owners"]) {
  if (!asset) {
    if (item.status === "running" || item.status === "analyzing") return "形象生成中";
    if (item.status === "uploading") return "形象上传中";
    if (item.status === "error") return "形象生成失败";
    if (item.status === "done") return "当前形象没有可备案的图片素材";
    return "待生成形象";
  }
  return roleFilingSummary(owners?.get(asset.id), asset.id) ?? "可预检";
}

function RoleFilingPicker({
  items,
  filter,
  selectedIds,
  available,
  loading,
  unavailableReason,
  onRetryConfiguration,
  owners,
  channels,
  onHuman,
  onContinue,
  onRecords,
}: RoleFilingEntryProps) {
  const rows = roleFilingRows(items, filter);
  const [view, setView] = useState<FilingView>("list");
  const [selected, setSelected] = useState(() => {
    const assets = filterAssets(items, "character", filter).flatMap((item) => {
      const asset = selectedIds.has(item.id) ? enrollTarget(item) : null;
      return asset ? [asset.id] : [];
    });
    return new Set(assets);
  });
  const candidates = rows.flatMap(({ asset }) => (asset ? [asset] : []));
  const assets = candidates.filter(({ id }) => selected.has(id));
  const allSelected = candidates.length > 0 && assets.length === candidates.length;
  const tooMany = assets.length > FILING_BATCH_LIMIT;

  return (
    <>
      <DialogHeader>
        <DialogTitle>批量备案</DialogTitle>
        <DialogDescription className="sr-only">
          选择角色形象提交备案，或查看本剧备案进度。
        </DialogDescription>
      </DialogHeader>
      <Tabs defaultValue="picker" className="min-h-0 gap-3">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <TabsList aria-label="批量备案">
            <TabsTrigger value="picker">选图备案</TabsTrigger>
            <TabsTrigger value="progress">本剧备案进度</TabsTrigger>
          </TabsList>
          <Button variant="ghost" size="sm" onClick={onRecords}>
            账户备案记录
          </Button>
        </div>
        <TabsContent value="picker" className="flex min-h-0 flex-col gap-3">
          {!!unavailableReason && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="status" className="text-muted-foreground">
                {unavailableReason}
              </p>
              {onRetryConfiguration && (
                <Button size="sm" variant="outline" onClick={onRetryConfiguration}>
                  重新加载
                </Button>
              )}
            </div>
          )}
          {rows.length === 0 && <p className="text-muted-foreground">当前筛选下没有角色。</p>}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <FilingViewToggle view={view} onChange={setView} />
            <Button
              variant="outline"
              size="sm"
              disabled={!available || candidates.length === 0}
              onClick={() =>
                setSelected(new Set(allSelected ? [] : candidates.map(({ id }) => id)))
              }
            >
              {allSelected ? "取消全选" : "全选"}
            </Button>
          </div>
          <ul
            className={cn(
              "min-h-0 overflow-auto p-1",
              view === "grid" ? filingImageGrid : "divide-y",
            )}
          >
            {rows.map(({ item, asset }) => (
              <li key={item.id} className="min-w-0">
                <label
                  className={cn(
                    "relative flex h-full min-w-0 has-[:enabled]:cursor-pointer",
                    view === "grid"
                      ? "bg-card has-[:checked]:border-primary flex-col overflow-hidden rounded-lg border"
                      : "items-center gap-3 px-1 py-2",
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={`选择 ${item.name}`}
                    className={cn(
                      "accent-primary size-4 shrink-0",
                      view === "grid" &&
                        "bg-background box-content absolute top-2 left-2 z-10 rounded ring-2 ring-background",
                    )}
                    disabled={!available || !asset}
                    checked={!!asset && selected.has(asset.id)}
                    onChange={(event) => {
                      if (!asset) return;
                      const next = new Set(selected);
                      if (event.target.checked) next.add(asset.id);
                      else next.delete(asset.id);
                      setSelected(next);
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "bg-muted relative grid shrink-0 place-items-center overflow-hidden",
                      view === "grid" ? "aspect-[4/3] w-full" : "size-10 rounded",
                    )}
                  >
                    {asset ? (
                      <MediaPreview
                        src={asset.url}
                        mode="thumb"
                        fit={view === "grid" ? "contain" : "cover"}
                      />
                    ) : (
                      <ScanFace className="text-muted-foreground size-4" />
                    )}
                  </span>
                  <span className={cn("min-w-0 break-words", view === "grid" && "p-2")}>
                    <span className="block font-medium">{item.name}</span>
                    <span className="text-muted-foreground text-xs">
                      {statusOf(item, asset, owners)}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div role="status" className="space-y-0.5">
              <span
                className={cn(
                  "block text-sm tabular-nums",
                  tooMany ? "text-destructive" : "text-muted-foreground",
                )}
              >
                已选 {assets.length} / {FILING_BATCH_LIMIT} 张
              </span>
              {tooMany && (
                <p className="text-destructive text-xs">
                  单批最多 {FILING_BATCH_LIMIT} 张，请减少选择（至少{" "}
                  {assets.length - FILING_BATCH_LIMIT} 张）。
                </p>
              )}
            </div>
            <Button
              size="sm"
              className="tabular-nums"
              disabled={!available || tooMany || assets.length === 0}
              onClick={() => onContinue(assets)}
            >
              下一步（{assets.length}）
            </Button>
          </div>
        </TabsContent>
        <TabsContent value="progress" className="flex min-h-0 flex-col gap-3">
          <RoleFilingProgress
            items={items}
            owners={owners}
            channels={channels}
            loading={loading}
            unavailableReason={unavailableReason}
            onRetry={onRetryConfiguration}
            onRecords={onRecords}
            onHuman={onHuman}
          />
        </TabsContent>
      </Tabs>
    </>
  );
}
