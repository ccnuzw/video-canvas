import { useEffect } from "react";

import type { CanvasCollaborationEditor } from "@/hooks/use-canvas-collaboration";
import { useCanvasPersistence } from "@/hooks/use-canvas-persistence";

/** The editor supplies graph I/O while each session owns persistence and versioning. */
export function useCanvasGraphAdapter(
  personalOptions: Parameters<typeof useCanvasPersistence>[0],
  collaboration: CanvasCollaborationEditor | undefined,
  { read, render, takeFinishedGestures }: Parameters<CanvasCollaborationEditor["connect"]>[0],
) {
  const connect = collaboration?.connect;
  useEffect(
    () => connect?.({ read, render, takeFinishedGestures }),
    [connect, read, render, takeFinishedGestures],
  );

  const personal = useCanvasPersistence({
    ...personalOptions,
    readOnly: personalOptions.readOnly || Boolean(collaboration),
  });
  const persistence = collaboration ?? personal;
  return {
    ...personal,
    status: persistence.status,
    changed: persistence.changed,
    flush: persistence.flush,
    getVersion: persistence.getVersion,
    supportsLocalWrites: !collaboration && !personalOptions.readOnly,
    supportsLocalHistory: !collaboration,
    trackTaskUpdates: !collaboration,
    gestureVersion: collaboration?.getVersion,
    usesCollaborativeAlignment: Boolean(collaboration),
    virtualizeLargeGraph: Boolean(collaboration),
    historyCommands: collaboration,
    title: collaboration?.title,
    beginTextEdit: collaboration?.beginTextEdit,
    beginSceneEdit: collaboration?.beginSceneEdit,
  };
}
