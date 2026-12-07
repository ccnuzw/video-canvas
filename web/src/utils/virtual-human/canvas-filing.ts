import type { IncomingLink } from "@/utils/tasks/capabilities";
import type { VirtualHumanDto } from "@/api/virtual-human/type";
import type { FlowNode } from "@/types";

export type ImageFilingSummary = "pending" | "attention" | "active";

export const IMAGE_FILING_SUMMARY_LABELS = {
  active: "已备案",
  attention: "需处理",
  pending: "备案中",
} satisfies Record<ImageFilingSummary, string>;

const FILING_SUMMARY_PRIORITY = { pending: 0, attention: 1, active: 2 } as const;

export function canvasImageFilingSummaries(humans: VirtualHumanDto[]) {
  const summaries = new Map<string, ImageFilingSummary>();
  for (const human of humans) {
    for (const image of human.images) {
      if (!image.asset) continue;
      const assetId = image.asset.id;
      for (const filing of image.filings?.length ? image.filings : [image]) {
        const status =
          filing.status === "active"
            ? "active"
            : filing.status === "failed" || filing.phase === "paused" || filing.canRefresh
              ? "attention"
              : "pending";
        const previous = summaries.get(assetId);
        if (!previous || FILING_SUMMARY_PRIORITY[status] > FILING_SUMMARY_PRIORITY[previous]) {
          summaries.set(assetId, status);
        }
      }
    }
  }
  return summaries;
}

export function canvasFilingRows(nodes: FlowNode[], humans: VirtualHumanDto[]) {
  const locations = new Map<string, string>();
  for (const node of nodes) {
    if (node.type !== "canvas") continue;
    const { data } = node;
    const imageIds = [
      data.kind === "image" || data.kind === "character" ? data.assetId : undefined,
      ...(data.outputs ?? [])
        .filter((output) => output.mediaType === "image")
        .map((output) => output.assetId),
      ...(data.character?.extras ?? []).map((image) => image.assetId),
      ...(Array.isArray(data.params?.images) ? data.params.images.map(String) : []),
    ];
    for (const id of imageIds) if (id && !locations.has(id)) locations.set(id, node.id);
  }
  const rows = humans.flatMap((human) =>
    human.images.flatMap((image) => {
      const nodeId = image.asset && locations.get(image.asset.id);
      return nodeId && image.asset
        ? [{ asset: image.asset, nodeId, human, image, filings: image.filings ?? [] }]
        : [];
    }),
  );
  return rows;
}

export type CanvasFilingRow = ReturnType<typeof canvasFilingRows>[number];

/** 用稳定的上游节点标识跟随图片版本，直接引用按素材标识。 */
export function canvasFilingImages(input: Record<string, unknown>, bindings: IncomingLink[]) {
  if (!Array.isArray(input.images)) return [];
  return input.images.map((asset) => {
    const id = String(asset);
    const sources = bindings.filter((item) => item.assetId === id);
    const binding = sources[0];
    const extra = binding?.fromCharacter?.part === "extra";
    const assetKey = `asset:${id}`;
    return {
      id,
      key: !extra && binding ? `source:${binding.sourceId}` : assetKey,
      keys: [
        ...new Set(
          sources
            .filter((source) => source.fromCharacter?.part !== "extra")
            .map((source) => `source:${source.sourceId}`),
        ),
        assetKey,
      ],
      label: extra
        ? `${binding.sourceLabel} · 补充图 ${binding.fromCharacter!.index + 1}`
        : binding?.sourceLabel,
    };
  });
}

export type CanvasFilingImage = ReturnType<typeof canvasFilingImages>[number];

export function isCanvasFilingRequired(image: CanvasFilingImage, refs: readonly string[] = []) {
  return image.keys.some((key) => refs.includes(key));
}
