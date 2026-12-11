import { startTransition, useEffect, useState } from "react";
import { useNodeId, useStore, useStoreApi } from "@xyflow/react";

import { nextLowDetail } from "@/utils/canvas/media-lod";

type FlowStore = ReturnType<typeof useStoreApi>;

/** 缩放停下多久后才切清晰度档 */
const SETTLE_MS = 200;

/** 同一张画布上所有节点共用的清晰度档：一个订阅、一个计时器。 */
type DetailBand = {
  read: () => boolean;
  subscribe: (listener: () => void) => () => void;
};

const bands = new WeakMap<FlowStore, DetailBand>();

function detailBand(store: FlowStore): DetailBand {
  const existing = bands.get(store);
  if (existing) return existing;
  let low = nextLowDetail(false, store.getState().transform[2]);
  const listeners = new Set<() => void>();
  let timer: number | undefined;
  let unsubscribe: (() => void) | undefined;
  const settle = () => {
    timer = undefined;
    const next = nextLowDetail(low, store.getState().transform[2]);
    if (next === low) return;
    low = next;
    for (const listener of listeners) listener();
  };
  const band: DetailBand = {
    read: () => low,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        // 没人订阅期间缩放过，先按当前倍率对齐
        low = nextLowDetail(low, store.getState().transform[2]);
        unsubscribe = store.subscribe((state, previous) => {
          if (state.transform[2] === previous.transform[2]) return;
          window.clearTimeout(timer);
          timer = window.setTimeout(settle, SETTLE_MS);
        });
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        unsubscribe?.();
        unsubscribe = undefined;
        window.clearTimeout(timer);
        timer = undefined;
      };
    },
  };
  bands.set(store, band);
  return band;
}

/**
 * 画布当前是否处于低清档（缩放低，该用缩略图）。
 * 带滞回，并且等缩放停下约 200ms 才翻转：跨阈值时画布上几十张图会同时换图层、重渲染，
 * 放在缩放途中会卡住那一帧；停下后用 transition 提交，用户接着缩放也不会被它挡住。
 * @returns true 表示该用缩略图
 */
export function useLowDetail(): boolean {
  const store = useStoreApi();
  const band = detailBand(store);
  const [low, setLow] = useState(band.read);

  useEffect(() => {
    const sync = () => startTransition(() => setLow(band.read()));
    const unsubscribe = band.subscribe(sync);
    sync();
    return unsubscribe;
  }, [band]);

  return low;
}

/**
 * 当前节点是否被选中；在节点之外使用时恒为 false。
 * @returns 选中状态
 */
export function useNodeSelected(): boolean {
  const id = useNodeId();
  return useStore((state) => (id ? (state.nodeLookup.get(id)?.selected ?? false) : false));
}
