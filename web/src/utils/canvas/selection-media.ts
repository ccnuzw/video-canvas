import type { CanvasNodeData } from "@/types";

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
