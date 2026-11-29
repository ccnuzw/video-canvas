import type { ReactNode } from "react";

import { ShortcutsDialog } from "./shortcuts-dialog";
import { CanvasTaskHistory } from "./task-history";
import type { ComponentProps } from "react";

/** 工作台快捷键面板的受控状态。 */
export type CanvasShortcutDialogState = {
  /** 快捷键面板当前是否打开。 */
  open: boolean;
  /** 更新打开状态。 */
  onOpenChange: (open: boolean) => void;
  /** 快捷键列表按当前访问权限裁剪。 */
  scope?: "personal" | "editor" | "viewer";
  /** 是否允许提交生成任务。 */
  canGenerate?: boolean;
};

export function CanvasDialogHost({
  shortcuts,
  taskHistory,
  children,
}: {
  shortcuts?: CanvasShortcutDialogState;
  taskHistory?: ComponentProps<typeof CanvasTaskHistory>;
  children?: ReactNode;
}) {
  return (
    <>
      {shortcuts && <ShortcutsDialog {...shortcuts} />}
      {taskHistory && <CanvasTaskHistory {...taskHistory} />}
      {children}
    </>
  );
}
