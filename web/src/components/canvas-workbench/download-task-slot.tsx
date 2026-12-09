import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * 工作台右上角给「下载任务」入口留的位置。
 * 入口由画布里的选区工具条持有（它要读选中的节点），但长相和位置属于右上角那一组胶囊，
 * 所以工作台摆一个空槽，入口用 portal 挂进来。没有槽（嵌入式画布）时入口自己回退到画布右上角。
 */
const DownloadTaskSlotContext = createContext<{
  element: HTMLElement | null;
  register: (element: HTMLElement | null) => void;
} | null>(null);

export function DownloadTaskSlotProvider({ children }: { children: ReactNode }) {
  const [element, register] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ element, register }), [element]);
  return (
    <DownloadTaskSlotContext.Provider value={value}>{children}</DownloadTaskSlotContext.Provider>
  );
}

/** 摆在右上角那一组里：自己不占位（contents），挂进来的胶囊直接成为这一组的成员 */
export function DownloadTaskSlot() {
  const slot = useContext(DownloadTaskSlotContext);
  return <div data-slot="download-task-slot" className="contents" ref={slot?.register} />;
}

/**
 * 入口该挂到哪里：返回元素就是槽已就位；null 是有槽但还没挂好（先不渲染，免得闪一下）；
 * undefined 是根本没有槽，调用方回退到自己的位置。
 */
export function useDownloadTaskTarget() {
  const slot = useContext(DownloadTaskSlotContext);
  return slot ? slot.element : undefined;
}
