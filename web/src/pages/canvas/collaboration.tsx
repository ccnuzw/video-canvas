import type { CanvasVersion } from "@/utils/canvas/collaboration-version";

import { ReactFlowProvider } from "@xyflow/react";
import {
  ArrowLeft,
  CircleAlert,
  FileDown,
  History,
  MessageSquare,
  MousePointer2,
  Sparkles,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";

import { getCollaboration } from "@/api/canvas/collaboration";
import { ChromeButton, ChromePill, ChromeTooltip } from "@/components/canvas/chrome/chrome";
import { CanvasExport } from "@/components/canvas-workbench/canvas-export";
import { CanvasEditor } from "@/components/canvas-editor/canvas-editor";
import {
  CanvasGenerationProgressLayer,
  CanvasPresenceLayer,
  CanvasPresenceRoster,
} from "@/components/canvas-editor/collaboration-presence";
import { useCanvasEditor } from "@/components/canvas-editor/editor-api";
import { CanvasTitle } from "@/components/canvas-workbench/canvas-title";
import {
  CanvasWorkbench,
  CanvasWorkbenchToolbar,
} from "@/components/canvas-workbench/canvas-workbench";
import {
  collaborationCapabilities,
  type CanvasWorkbenchSession,
} from "@/components/canvas-workbench/canvas-session";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useCanvasCollaboration } from "@/hooks/use-canvas-collaboration";
import { usePageTitle } from "@/hooks/use-page-title";
import { cn } from "@/lib/utils";
import { canvasSharing } from "@/api/drama/share";
import { DramaShareDialog } from "@/pages/drama/share-dialog";
import { openDialog } from "@/store/dialog";
import { ApiError } from "@/utils/requests/request";
import { canvasPageTitle } from "@/utils/page-title";
import { CanvasGenerationContext, CanvasLibraryContext } from "@/utils/canvas/canvas-id";
import { pruneCanvasCollaborationDrafts } from "@/utils/canvas/collaboration-session";
import { getCurrentUserId } from "@/utils/storage/user-id";
import { CanvasRoomPresence } from "@/utils/ws/canvas-presence";

import { buildAddNodeItems } from "@/components/canvas-workbench/add-node-items";
import type { CanvasShortcutDialogState } from "@/components/canvas-workbench/canvas-dialog-host";
import { CreditsMenu } from "./chrome/top-right-bar";
import { CollaborationDialogs } from "./collaboration-dialogs";
import { CanvasMentionNotice } from "./collaboration-mentions";
import { AgentDock, AgentHostProvider, useAgentHost } from "./agent-host";
import { CollaborationTaskHistory } from "./task-history-adapters";

const sharedPath = "/canvases?scope=shared-canvas";
const personalPath = "/canvases?scope=mine";
const noLegacyConflict = () => undefined;
type Snapshot = Awaited<ReturnType<typeof getCollaboration>>;

export default function CollaborationPage() {
  const { id } = useParams();
  return id ? <OpenCollaboration key={id} id={id} /> : null;
}

function OpenCollaboration({ id }: { id: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<"access" | "network" | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void getCollaboration(id).then(
      (data) => {
        if (active) setSnapshot(data);
      },
      (failure: unknown) => {
        if (!active) return;
        const unavailable =
          failure instanceof ApiError && (failure.status === 404 || failure.code === 30018);
        if (unavailable) pruneCanvasCollaborationDrafts(getCurrentUserId(), id);
        setError(unavailable ? "access" : "network");
      },
    );
    return () => {
      active = false;
    };
  }, [id, retry]);
  if (snapshot) return <CollaborativeWorkspace key={snapshot.epoch} snapshot={snapshot} />;
  return (
    <main className="grid h-svh place-content-center justify-items-center gap-3 px-4 text-center">
      <p role="status">
        {error === "access"
          ? "协作画布不可访问或已关闭。"
          : error === "network"
            ? "暂时无法打开画布。"
            : "正在连接协作画布…"}
      </p>
      {error === "network" && (
        <Button
          onClick={() => {
            setError(null);
            setRetry((value) => value + 1);
          }}
        >
          重新连接
        </Button>
      )}
      {error && (
        <Link className="text-sm underline underline-offset-4" to={sharedPath}>
          返回画布列表
        </Link>
      )}
    </main>
  );
}

function CollaborativeWorkspace({ snapshot }: { snapshot: Snapshot }) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const {
    role,
    sessionEnded,
    canGenerate,
    canCopyToLibrary,
    rename,
    editor,
    conflicts,
    resolve,
    undoResult,
    historyAvailable,
    dismissUndo,
    discardAccess,
  } = useCanvasCollaboration(snapshot);
  const presence = useMemo(
    () => new CanvasRoomPresence(snapshot.canvas.id, snapshot.epoch),
    [snapshot.canvas.id, snapshot.epoch],
  );
  const { confirmGeneration, flush } = editor;
  const generation = useMemo(
    () => ({ canGenerate, epoch: snapshot.epoch, confirmGeneration }),
    [canGenerate, snapshot.epoch, confirmGeneration],
  );
  const library = useMemo(
    () =>
      role === "editor"
        ? { canvasId: snapshot.canvas.id, epoch: snapshot.epoch, allowed: canCopyToLibrary, flush }
        : null,
    [role, snapshot.canvas.id, snapshot.epoch, canCopyToLibrary, flush],
  );
  usePageTitle(canvasPageTitle(role ? editor.title : "画布不可访问"));
  if (role === "viewer") return <Navigate replace to={`/canvas/${snapshot.canvas.id}/reader`} />;
  if (!role) {
    const owner = snapshot.role === "owner";
    const canvasPath = `/canvas/${encodeURIComponent(snapshot.canvas.id)}`;
    return (
      <main className="grid h-svh place-content-center justify-items-center gap-3 px-4 text-center">
        <p role="status">
          {sessionEnded ? "当前协作会话已结束。" : "你已失去这张画布的协作权限。"}
        </p>
        {sessionEnded && (
          <Link
            className="text-sm underline underline-offset-4"
            to={owner ? canvasPath : `${canvasPath}/reader`}
          >
            {owner ? "重新打开画布" : "继续查看画布"}
          </Link>
        )}
        <Link
          className="text-sm underline underline-offset-4"
          to={owner ? personalPath : sharedPath}
        >
          返回画布列表
        </Link>
      </main>
    );
  }
  return (
    <ReactFlowProvider>
      <CanvasGenerationContext.Provider value={generation}>
        <CanvasLibraryContext.Provider value={library}>
          <AgentHostProvider
            canvasId={snapshot.canvas.id}
            collaboration={{ epoch: snapshot.epoch, flush: editor.flush }}
            enabled={canGenerate}
          >
            <CanvasEditor
              canvas={snapshot.canvas}
              collaboration={editor}
              collaborationPresence={presence}
              recovery={null}
              menuItems={buildAddNodeItems}
              aside={canGenerate ? <AgentDock /> : undefined}
              onConflict={noLegacyConflict}
              onOpenShortcuts={openShortcuts}
              overlay={
                <>
                  <CanvasGenerationProgressLayer
                    canvasId={snapshot.canvas.id}
                    epoch={snapshot.epoch}
                  />
                  <CollaborationChrome
                    canGenerate={canGenerate}
                    canCopyToLibrary={canCopyToLibrary}
                    role={role}
                    rename={rename}
                    conflicts={conflicts}
                    resolve={resolve}
                    undo={editor.undo}
                    redo={editor.redo}
                    undoResult={undoResult}
                    historyAvailable={historyAvailable}
                    dismissUndo={dismissUndo}
                    presence={presence}
                    epoch={snapshot.epoch}
                    discardAccess={discardAccess}
                    openShortcuts={openShortcuts}
                    shortcuts={{
                      open: shortcutsOpen,
                      onOpenChange: setShortcutsOpen,
                      scope: "editor",
                      canGenerate,
                    }}
                  />
                </>
              }
            />
          </AgentHostProvider>
        </CanvasLibraryContext.Provider>
      </CanvasGenerationContext.Provider>
    </ReactFlowProvider>
  );
}

function CollaborationChrome({
  canGenerate,
  canCopyToLibrary,
  role,
  rename,
  conflicts,
  resolve,
  undo,
  redo,
  undoResult,
  historyAvailable,
  dismissUndo,
  presence,
  epoch,
  discardAccess,
  openShortcuts,
  shortcuts,
}: Pick<
  ReturnType<typeof useCanvasCollaboration>,
  "conflicts" | "resolve" | "undoResult" | "dismissUndo" | "rename" | "historyAvailable"
> & {
  canGenerate: boolean;
  canCopyToLibrary: boolean;
  role: "owner" | "editor";
  undo: () => boolean;
  redo: () => boolean;
  presence: CanvasRoomPresence;
  epoch: CanvasVersion;
  discardAccess: () => void;
  openShortcuts: () => void;
  shortcuts: CanvasShortcutDialogState;
}) {
  const { toggle } = useAgentHost();
  const editor = useCanvasEditor();
  const navigate = useNavigate();
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [showPresence, setShowPresence] = useState(true);
  const [commentNode, setCommentNode] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const selectedNode = editor.nodes.find((node) => node.selected && node.type !== "group");
  const status = {
    loading: "连接中",
    saved: "已同步",
    saving: "保存中",
    error: "连接中断",
    conflict: "有冲突待处理",
  }[editor.saveStatus];
  const back = role === "owner" ? personalPath : sharedPath;
  const session: CanvasWorkbenchSession = {
    tasks: (view) => (
      <CollaborationTaskHistory canvasId={editor.canvasId} epoch={epoch} {...view} />
    ),
    state: {
      mode: "collaboration-editor",
      title: editor.title,
      epoch,
      saveStatus: editor.saveStatus,
      canUndo: historyAvailable,
      canRedo: historyAvailable,
      capabilities: collaborationCapabilities(role, canGenerate, canCopyToLibrary),
    },
    commands: { rename, saveNow: editor.saveNow, undo, redo },
  };
  return (
    <>
      <CanvasPresenceLayer presence={presence} visible={showPresence} />
      <CanvasWorkbench
        session={session}
        shortcuts={shortcuts}
        toolbar={<CanvasWorkbenchToolbar session={session} editor={editor} />}
        minimap={editor.minimap}
        onMinimapChange={editor.setMinimap}
        onOpenShortcuts={openShortcuts}
        onLocalViewChange={presence.stopFollowing}
        topRight={
          canGenerate && (
            <ChromePill>
              <CreditsMenu personal />
            </ChromePill>
          )
        }
        topLeft={
          <ChromePill
            className={cn(
              "h-auto min-h-10 flex-wrap rounded-2xl py-1 sm:rounded-full",
              canGenerate
                ? "max-w-[calc(100dvw-8rem)] sm:max-w-[calc(100dvw-12rem)]"
                : "max-w-[calc(100dvw-1.5rem)]",
            )}
          >
            <Link
              to={back}
              aria-label="返回画布列表"
              className="hover:bg-chrome-hover grid size-8 shrink-0 place-items-center rounded-full"
            >
              <ArrowLeft className="size-4" />
            </Link>
            <CanvasTitle title={editor.title} readOnly={role !== "owner"} onRename={rename} />
            <span role="status" className="text-muted-foreground px-2 text-xs">
              {status}
            </span>
            <CanvasPresenceRoster presence={presence} />
            <CanvasMentionNotice
              canvasId={editor.canvasId}
              epoch={epoch}
              open={(id) => {
                if (editor.locateNode(id)) setCommentNode(id);
              }}
            />
            <ChromeButton
              aria-label="查看所选节点的评论"
              disabled={!selectedNode}
              onClick={() => setCommentNode(selectedNode?.id ?? null)}
            >
              <MessageSquare />
            </ChromeButton>
            <ChromeButton aria-label="查看版本活动" onClick={() => setHistoryOpen(true)}>
              <History />
            </ChromeButton>
            <ChromeButton
              aria-label="显示协作者光标和选区"
              aria-pressed={showPresence}
              onClick={() => setShowPresence((visible) => !visible)}
            >
              <MousePointer2 />
            </ChromeButton>
            {role === "owner" && (
              <ChromeButton
                aria-label="共享画布和管理成员"
                onClick={() => {
                  openDialog(DramaShareDialog, {
                    id: editor.canvasId,
                    title: editor.title,
                    collaborationRevision: async () => {
                      if (!(await editor.saveNow())) throw new Error("请先同步修改并处理冲突。");
                      return editor.getVersion();
                    },
                    transferred: () => {
                      discardAccess();
                      navigate(personalPath, { replace: true });
                    },
                  });
                }}
              >
                <Users />
              </ChromeButton>
            )}
            {role === "owner" && <CollaborationExport epoch={epoch} />}
            {canGenerate && (
              <ChromeTooltip label="小镜">
                <ChromeButton aria-label="小镜" onClick={toggle}>
                  <Sparkles />
                </ChromeButton>
              </ChromeTooltip>
            )}
            {conflicts.length > 0 && (
              <ChromeButton aria-label="处理协作冲突" onClick={() => setConflictsOpen(true)}>
                <CircleAlert />
              </ChromeButton>
            )}
            {role === "owner" ? (
              <ChromeButton
                className="bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive"
                onClick={() => setModeOpen(true)}
              >
                关闭协作
              </ChromeButton>
            ) : (
              <CollaborationExit
                onConfirm={async () => {
                  await canvasSharing.remove(editor.canvasId, "me");
                  discardAccess();
                  navigate(sharedPath, { replace: true });
                }}
              />
            )}
          </ChromePill>
        }
        dialogs={
          <CollaborationDialogs
            role={role}
            epoch={epoch}
            discardAccess={discardAccess}
            modeOpen={modeOpen}
            setModeOpen={setModeOpen}
            historyOpen={historyOpen}
            setHistoryOpen={setHistoryOpen}
            commentNode={commentNode}
            setCommentNode={setCommentNode}
            undoResult={undoResult}
            dismissUndo={dismissUndo}
            conflictsOpen={conflictsOpen}
            setConflictsOpen={setConflictsOpen}
            conflicts={conflicts}
            resolve={resolve}
          />
        }
      />
    </>
  );
}

function CollaborationExport({ epoch }: { epoch: CanvasVersion }) {
  const editor = useCanvasEditor();
  return (
    <CanvasExport
      canvasId={editor.canvasId}
      title={editor.title}
      saveNow={editor.saveNow}
      getVersion={() => ({ epoch, revision: editor.getVersion() })}
    >
      {({ busy, run }) => (
        <ChromeTooltip label="导出画布" side="bottom">
          <ChromeButton aria-label="导出画布" disabled={busy} onClick={run}>
            <FileDown />
          </ChromeButton>
        </ChromeTooltip>
      )}
    </CanvasExport>
  );
}

export function CollaborationExit({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作未完成");
    } finally {
      setBusy(false);
    }
  };
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setError(null);
          setOpen(next);
        }
      }}
    >
      <AlertDialogTrigger
        render={
          <ChromeButton className="bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive">
            退出协作
          </ChromeButton>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>退出这张画布的协作？</AlertDialogTitle>
          <AlertDialogDescription>
            退出后，你将失去编辑和查看权限，画布也会从「共享给我」移除。已同步的修改会保留，未同步的本地草稿会清除。需要再次加入时，请联系所有者重新邀请。
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void confirm()}>
            {busy ? "正在处理…" : "确认退出协作"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
