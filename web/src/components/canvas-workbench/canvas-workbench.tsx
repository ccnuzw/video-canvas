import { useState, type ComponentProps, type ReactNode } from "react";

import { ChromeZone } from "@/components/canvas/chrome/chrome";
import type { CanvasEditorApi } from "@/components/canvas-editor/editor-api";
import { useCanvasViewShortcuts } from "@/components/canvas-editor/use-canvas-view-shortcuts";
import { cn } from "@/lib/utils";

import { BottomToolbar } from "./bottom-toolbar";
import { hasCanvasCapability, type CanvasWorkbenchSession } from "./canvas-session";
import { CanvasDialogHost, type CanvasShortcutDialogState } from "./canvas-dialog-host";
import { StatsBar } from "./stats-bar";
import { ViewControls } from "./view-controls";

export type CanvasWorkbenchProps = {
  session: CanvasWorkbenchSession;
  minimap: boolean;
  onMinimapChange: (open: boolean) => void;
  topLeft: ReactNode;
  topRight?: ReactNode;
  editor?: CanvasEditorApi;
  assistant?: ReactNode;
  reserveForPet?: boolean;
  onOpenShortcuts?: () => void;
  onLocalViewChange?: () => void;
  shortcuts?: CanvasShortcutDialogState;
  dialogs?: ReactNode;
  children?: ReactNode;
};

export function CanvasWorkbench({
  session,
  minimap,
  onMinimapChange,
  topLeft,
  topRight,
  editor,
  assistant,
  reserveForPet,
  onOpenShortcuts,
  onLocalViewChange,
  shortcuts,
  dialogs,
  children,
}: CanvasWorkbenchProps) {
  const viewer = session.state.mode === "shared-viewer";
  const canEdit = hasCanvasCapability(session, "edit-graph");
  const [tasksOpen, setTasksOpen] = useState(false);
  const tasks = canEdit && hasCanvasCapability(session, "task-history") ? session.tasks : undefined;
  useCanvasViewShortcuts({ openShortcuts: onOpenShortcuts, enabled: viewer });
  return (
    <div className="contents" data-canvas-workbench={session.state.mode}>
      <ChromeZone position="top-left">{topLeft}</ChromeZone>
      {topRight && <ChromeZone position="top-right">{topRight}</ChromeZone>}
      {editor && canEdit && (
        <ChromeZone position="left-center">
          <CanvasWorkbenchToolbar
            session={session}
            editor={editor}
            taskHistory={tasks ? { open: tasksOpen, show: () => setTasksOpen(true) } : undefined}
          />
        </ChromeZone>
      )}
      <ChromeZone position="bottom-left">
        <ViewControls
          minimap={minimap}
          preferences={canEdit ? "editor" : "viewer"}
          showAlignment={session.state.mode === "collaboration-editor"}
          onMinimapChange={onMinimapChange}
          onOpenShortcuts={onOpenShortcuts}
          onLocalViewChange={onLocalViewChange}
        />
      </ChromeZone>
      <ChromeZone position="bottom-right">
        {assistant}
        <div className={cn("max-md:hidden", reserveForPet && "mr-24")}>
          <StatsBar />
        </div>
      </ChromeZone>
      {children}
      <CanvasDialogHost
        shortcuts={shortcuts}
        taskHistory={
          tasks ? { open: tasksOpen, onOpenChange: setTasksOpen, adapter: tasks } : undefined
        }
      >
        {dialogs}
      </CanvasDialogHost>
    </div>
  );
}

function CanvasWorkbenchToolbar({
  session,
  editor,
  taskHistory,
}: {
  session: CanvasWorkbenchSession;
  editor: CanvasEditorApi;
  taskHistory?: ComponentProps<typeof BottomToolbar>["taskHistory"];
}) {
  return (
    <BottomToolbar
      tool={editor.tool}
      onToolChange={editor.setTool}
      onAdd={editor.addAtCenter}
      onUpload={editor.uploadAtCenter}
      onOpenAssets={editor.openAssetPicker}
      canUndo={hasCanvasCapability(session, "undo") && session.state.canUndo !== false}
      canRedo={hasCanvasCapability(session, "redo") && session.state.canRedo !== false}
      onUndo={hasCanvasCapability(session, "undo") ? session.commands.undo : undefined}
      onRedo={hasCanvasCapability(session, "redo") ? session.commands.redo : undefined}
      taskHistory={taskHistory}
    />
  );
}
