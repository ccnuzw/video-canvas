import type { CanvasNodeData } from "@/types";
import type { ImageFilingSummary } from "@/utils/virtual-human/canvas-filing";

import { activeOutputIdOf, isGenerating, readOutputs } from "./outputs";

type MediaKind = "image" | "video";
type SkipReason = "duplicate" | "unsupported" | "unadopted" | "running" | "missing";

export type SelectionMedia = {
  assetId: string;
  kind: MediaKind;
  label: string;
  src: string;
};

function mediaKind(kind: CanvasNodeData["kind"]): MediaKind | undefined {
  if (kind === "character") return "image";
  if (kind === "image" || kind === "video") return kind;
}

export function activeSelectionMedia(data: CanvasNodeData): SelectionMedia | undefined {
  const kind = mediaKind(data.kind);
  if (!kind || data.outputSelection === "none") return undefined;
  const outputs = readOutputs(data);
  const output = outputs.find(({ id }) => id === activeOutputIdOf(data));
  if (!output?.assetId || !output.src || /^(blob:|data:)/i.test(output.src)) return undefined;
  const legacy = !data.outputs?.length && !data.importedOutputs?.length && !data.mediaType;
  if (!legacy && output.mediaType !== kind) return undefined;
  return { assetId: output.assetId, src: output.src, kind, label: data.label };
}

function unavailableReason(data: CanvasNodeData): SkipReason {
  if (!mediaKind(data.kind)) return "unsupported";
  if (data.outputSelection === "none") return "unadopted";
  return isGenerating(data) ? "running" : "missing";
}

export function selectionMediaManifest(nodes: readonly CanvasNodeData[]) {
  const files = new Map<string, SelectionMedia>();
  const skipped: { label: string; reason: SkipReason }[] = [];
  for (const data of nodes) {
    const file = activeSelectionMedia(data);
    if (!file) skipped.push({ label: data.label, reason: unavailableReason(data) });
    else if (files.has(file.assetId)) skipped.push({ label: data.label, reason: "duplicate" });
    else files.set(file.assetId, file);
  }
  return { files: [...files.values()], skipped };
}

export function selectionFilingSummary(
  nodes: readonly CanvasNodeData[],
  filingSummaries: ReadonlyMap<string, ImageFilingSummary> | "unavailable" | null,
) {
  const assets = new Map<string, ImageFilingSummary | "unfiled" | "unknown" | "checking">();
  let noResult = 0;
  let generating = 0;
  let duplicates = 0;

  for (const data of nodes) {
    if (mediaKind(data.kind) !== "image") continue;
    const media = activeSelectionMedia(data);
    if (!media) {
      if (isGenerating(data)) generating += 1;
      else noResult += 1;
      continue;
    }
    if (assets.has(media.assetId)) {
      duplicates += 1;
      continue;
    }
    const status =
      filingSummaries === "unavailable"
        ? "unknown"
        : filingSummaries === null
          ? "checking"
          : (filingSummaries.get(media.assetId) ?? "unfiled");
    assets.set(media.assetId, status);
  }

  let unfiled = 0;
  let active = 0;
  let inProgress = 0;
  let attention = 0;
  let unknown = 0;
  let checking = 0;
  for (const status of assets.values()) {
    if (status === "unfiled") unfiled += 1;
    else if (status === "active") active += 1;
    else if (status === "pending") inProgress += 1;
    else if (status === "attention") attention += 1;
    else if (status === "unknown") unknown += 1;
    else checking += 1;
  }

  return {
    assetIds: [...assets].filter(([, status]) => status === "unfiled").map(([assetId]) => assetId),
    unfiled,
    active,
    inProgress,
    attention,
    unknown,
    checking,
    noResult,
    generating,
    duplicates,
    total: assets.size,
  };
}
