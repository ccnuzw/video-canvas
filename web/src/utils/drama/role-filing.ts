import type { ChannelFiling, VirtualHumanDto } from "@/api/virtual-human/type";
import type { AssetDto } from "@/api/asset/type";
import type { CanvasNodeData } from "@/types";
import { applyPickedAssets } from "@/utils/characters/node-character";
import { activeOutputIdOf, isGenerating, readOutputs } from "@/utils/canvas/outputs";
import { enrollTarget } from "@/utils/virtual-human/virtual-human";
import type { AssetItem } from "./assets";

export type RoleFilingState = "active" | "pending" | "attention" | "unfiled" | "missing";

export const ROLE_FILING_LABEL: Record<RoleFilingState, string> = {
  active: "已通过",
  pending: "处理中",
  attention: "需处理",
  unfiled: "未备案",
  missing: "暂无可备案形象",
};

export function currentRoleFilings(human: VirtualHumanDto | undefined, assetId: string) {
  return human?.images.find(({ asset }) => asset?.id === assetId)?.filings ?? [];
}

function filingState(filing?: ChannelFiling): RoleFilingState {
  if (!filing) return "unfiled";
  if (filing.status === "active") return "active";
  if (filing.status === "failed" || filing.canRefresh || filing.phase === "paused") {
    return "attention";
  }
  return "pending";
}

export function roleFilingSummary(human: VirtualHumanDto | undefined, assetId: string) {
  const states = currentRoleFilings(human, assetId).map(filingState);
  const passed = states.filter((state) => state === "active").length;
  if (passed) return `已通过 ${passed} 个渠道`;
  if (states.includes("attention")) return ROLE_FILING_LABEL.attention;
  if (states.includes("pending")) return ROLE_FILING_LABEL.pending;
  return undefined;
}

export function roleFilingReplacement(data: CanvasNodeData, previousId: string, asset: AssetDto) {
  if (data.kind !== "character" || previousId === asset.id) return null;
  if (asset.kind !== "image" || isGenerating(data) || data.uploadProgress !== undefined)
    return null;
  const current = readOutputs(data).find(({ id }) => id === activeOutputIdOf(data));
  if ((current ? current.assetId : data.assetId) !== previousId) return null;
  return applyPickedAssets(data, [asset], "main").patch;
}

type RoleFilingRow = {
  key: string;
  asset: AssetDto | null;
  items: AssetItem[];
  state: RoleFilingState;
  human?: VirtualHumanDto;
  imageId?: string;
  filing?: ChannelFiling;
};

export function roleFilingProgress(
  items: readonly AssetItem[],
  owners: ReadonlyMap<string, VirtualHumanDto>,
  channel: string,
) {
  const rows = new Map<string, RoleFilingRow>();
  for (const item of items) {
    if (item.type !== "character") continue;
    const asset = enrollTarget(item);
    const key = asset ? `asset:${asset.id}` : `role:${item.id}`;
    const existing = rows.get(key);
    if (existing) {
      existing.items.push(item);
      continue;
    }
    const human = asset ? owners.get(asset.id) : undefined;
    const image = human?.images.find((row) => row.asset?.id === asset?.id);
    const filing = image?.filings?.find((row) => row.channel === channel);
    rows.set(key, {
      key,
      asset,
      items: [item],
      state: asset ? filingState(filing) : "missing",
      human,
      imageId: image?.id,
      filing,
    });
  }
  return [...rows.values()];
}
