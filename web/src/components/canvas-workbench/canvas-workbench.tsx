import type { ReactNode } from "react";

import type { CanvasEditorApi } from "@/components/canvas-editor/editor-api";
import { BottomToolbar } from "@/components/canvas-workbench/bottom-toolbar";

import { hasCanvasCapability, type CanvasWorkbenchSession } from "./canvas-session";
import { WorkspaceChrome } from "@/components/canvas-workbench/workspace-chrome";
import { CanvasDialogHost, type CanvasShortcutDialogState } from "./canvas-dialog-host";

export type CanvasWorkbenchProps = {
  session: CanvasWorkbenchSession;
  minimap: boolean;
  onMinimapChange: (open: boolean) => void;
  topLeft: ReactNode;
  topRight?: ReactNode;
  toolbar?: ReactNode;
  viewToolControls?: ReactNode;
  assistant?: ReactNode;
  reserveForPet?: boolean;
  shared?: boolean;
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
  toolbar,
  viewToolControls,
  assistant,
  reserveForPet,
  shared,
  onOpenShortcuts,
  onLocalViewChange,
  shortcuts,
  dialogs,
  children,
}: CanvasWorkbenchProps) {
  return (
    <>
      <WorkspaceChrome
        shared={shared}
        viewPreferences={session.state.mode === "shared-viewer" ? "viewer" : "editor"}
        minimap={minimap}
        onMinimapChange={onMinimapChange}
        onOpenShortcuts={onOpenShortcuts}
        onLocalViewChange={onLocalViewChange}
        topLeft={topLeft}
        topRight={topRight}
        toolbar={toolbar}
        viewToolControls={viewToolControls}
        assistant={assistant}
        reserveForPet={reserveForPet}
      />
      {children}
      <CanvasDialogHost shortcuts={shortcuts}>{dialogs}</CanvasDialogHost>
    </>
  );
}

export function CanvasWorkbenchToolbar({
  session,
  editor,
}: {
  session: CanvasWorkbenchSession;
  editor: CanvasEditorApi;
}) {
  if (!hasCanvasCapability(session, "edit-graph")) return null;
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
      tasks={hasCanvasCapability(session, "task-history") ? session.tasks : undefined}
    />
  );
}
