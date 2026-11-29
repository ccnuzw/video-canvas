import { useNavigate } from "react-router";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/admin-ui/dialog";
import { useCanvasEditor } from "@/components/canvas-editor/editor-api";
import { DialogSession } from "@/components/dialog-session";
import { Button } from "@/components/ui/button";
import type { useCanvasCollaboration } from "@/hooks/use-canvas-collaboration";
import type { CanvasVersion } from "@/utils/canvas/collaboration-version";

import { CanvasModeDialog } from "./chrome/canvas-mode-dialog";
import { CanvasCommentThread } from "./collaboration-comments";
import { CanvasVersionHistory } from "./collaboration-history";

/** 协作会话注册到工作台的弹窗内容。 */
export function CollaborationDialogs({
  role,
  epoch,
  discardAccess,
  modeOpen,
  setModeOpen,
  historyOpen,
  setHistoryOpen,
  commentNode,
  setCommentNode,
  undoResult,
  dismissUndo,
  conflictsOpen,
  setConflictsOpen,
  conflicts,
  resolve,
}: Pick<
  ReturnType<typeof useCanvasCollaboration>,
  "undoResult" | "dismissUndo" | "conflicts" | "resolve"
> & {
  /** 负责协作管理时需具备所有者角色。 */
  role: "owner" | "editor";
  /** 当前会话代数。 */
  epoch: CanvasVersion;
  /** 切换到个人画布后释放协作权限和本地草稿。 */
  discardAccess: () => void;
  /** 关闭协作弹窗。 */
  modeOpen: boolean;
  /** 更新关闭协作弹窗状态。 */
  setModeOpen: (open: boolean) => void;
  /** 版本活动弹窗。 */
  historyOpen: boolean;
  /** 更新版本活动弹窗状态。 */
  setHistoryOpen: (open: boolean) => void;
  /** 评论面板关联的节点。 */
  commentNode: string | null;
  /** 更新评论目标。 */
  setCommentNode: (nodeId: string | null) => void;
  /** 冲突处理面板。 */
  conflictsOpen: boolean;
  /** 更新冲突面板状态。 */
  setConflictsOpen: (open: boolean) => void;
}) {
  const editor = useCanvasEditor();
  const navigate = useNavigate();
  return (
    <>
      <CanvasModeDialog
        canvasId={editor.canvasId}
        active={false}
        open={role === "owner" && modeOpen}
        onOpenChange={setModeOpen}
        beforeConfirm={editor.saveNow}
        onChanged={() => {
          discardAccess();
          navigate(`/canvas/${editor.canvasId}`, { replace: true });
        }}
      />
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent
          surface="glass"
          className="flex max-h-[min(88svh,720px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        >
          <DialogHeader className="border-chrome-border shrink-0 border-b px-6 py-5 pr-14">
            <DialogTitle className="text-lg font-semibold tracking-tight">版本活动</DialogTitle>
          </DialogHeader>
          <DialogSession open={historyOpen}>
            <CanvasVersionHistory
              canvasId={editor.canvasId}
              epoch={epoch}
              openCopy={
                role === "owner" ? (id) => navigate(`/canvas/${encodeURIComponent(id)}`) : undefined
              }
              locate={(id) => {
                const located = editor.locateNode(id);
                if (located) setHistoryOpen(false);
                return located;
              }}
            />
          </DialogSession>
        </DialogContent>
      </Dialog>
      <Dialog
        open={commentNode !== null}
        onOpenChange={(open) => {
          if (!open) setCommentNode(null);
        }}
      >
        <DialogContent surface="glass">
          <DialogHeader>
            <DialogTitle>节点评论</DialogTitle>
            <DialogDescription>向协作成员交接这个节点。</DialogDescription>
          </DialogHeader>
          {commentNode && (
            <CanvasCommentThread
              key={commentNode}
              canvasId={editor.canvasId}
              nodeId={commentNode}
              epoch={epoch}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={undoResult !== null}
        onOpenChange={(open) => {
          if (!open) dismissUndo();
        }}
      >
        <DialogContent surface="glass">
          <DialogHeader>
            <DialogTitle>{undoResult?.redo ? "个人重做" : "个人撤销"}</DialogTitle>
            <DialogDescription>
              {undoResult?.redo
                ? undoResult.undoes
                  ? "已检查你最近撤销的编辑。"
                  : "当前没有可重做的编辑。"
                : undoResult?.undoes
                  ? "已检查你最近确认的一笔编辑。"
                  : "当前没有可撤销的编辑。"}
            </DialogDescription>
          </DialogHeader>
          {undoResult?.undoes && (
            <div className="max-h-52 space-y-2 overflow-auto text-sm">
              {undoResult.changes?.flatMap((change) =>
                (change.action
                  ? [change.action === "create" ? "恢复对象" : "删除对象"]
                  : Object.keys(change.fields ?? {})
                ).map((field) => (
                  <p key={`${change.kind}:${change.id}:${field}`}>
                    {undoResult.redo ? "已重做" : "已撤销"} · {field} · {change.id}
                  </p>
                )),
              )}
              {undoResult.skipped?.map((item) => (
                <p key={`${item.kind}:${item.id}:${item.field}`}>
                  已保留 · {item.field || "结构变更"} · {item.id}
                </p>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={conflictsOpen} onOpenChange={setConflictsOpen}>
        <DialogContent surface="glass">
          <DialogHeader>
            <DialogTitle>处理协作冲突</DialogTitle>
            <DialogDescription>
              比较编辑起点、最新内容和你的草稿，再选择如何处理。
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] space-y-3 overflow-auto">
            {conflicts
              .filter((edit) => edit.expired || edit.rejected || edit.conflict?.length)
              .map(({ batch, conflict, expired, rejected, origins }) => (
                <section
                  key={batch.opId}
                  className="border-border grid gap-2 rounded-xl border p-3 text-sm"
                >
                  {rejected && <p>服务端未接受这笔草稿，{batch.changes.length} 项改动均未保存。</p>}
                  {expired && !rejected && (
                    <p>
                      这笔草稿已超过 24 小时，涉及 {batch.changes.length}{" "}
                      项改动。应用前请确认当前画布内容。
                    </p>
                  )}
                  {conflict?.map((item) => {
                    const draft = batch.changes.find((change) => change.id === item.id)?.fields?.[
                      item.field
                    ];
                    return (
                      <div key={`${item.id}:${item.field}`} className="grid gap-1 break-all">
                        <strong>{item.field || "节点或连线"}</strong>
                        {item.kind !== "edge" &&
                          editor.nodes.some((node) => node.id === item.id) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="w-fit"
                              onClick={() => {
                                setConflictsOpen(false);
                                editor.locateNode(item.id);
                              }}
                            >
                              定位节点
                            </Button>
                          )}
                        {item.field && (
                          <span>共同起点　{formatDraft(origins?.[item.id]?.[item.field])}</span>
                        )}
                        <span>最新内容　{formatDraft(item.value)}</span>
                        <span>我的草稿　{formatDraft(draft)}</span>
                      </div>
                    );
                  })}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => resolve(batch.opId, false)}>
                      保留最新内容
                    </Button>
                    <Button onClick={() => resolve(batch.opId, true)}>应用我的草稿</Button>
                  </div>
                </section>
              ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function formatDraft(value: unknown) {
  return typeof value === "string" ? value : (JSON.stringify(value) ?? "无");
}
