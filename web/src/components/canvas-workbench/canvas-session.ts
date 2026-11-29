import type { CanvasVersion } from "@/utils/canvas/collaboration-version";
import type { SaveStatus } from "@/utils/canvas/save-status";
import type { CanvasTasksAdapter } from "./task-history";

export type CanvasSessionMode = "personal" | "collaboration-editor" | "shared-viewer";

export type CanvasCapability =
  | "edit-graph"
  | "rename"
  | "generate"
  | "copy-to-library"
  | "open-agent"
  | "export"
  | "share"
  | "manage-members"
  | "comment"
  | "history"
  | "undo"
  | "redo"
  | "task-history"
  | "presence"
  | "follow"
  | "live-watch"
  | "leave"
  | "retire-collaboration";

export type CanvasSessionState = {
  mode: CanvasSessionMode;
  title: string;
  saveStatus?: SaveStatus;
  revision?: CanvasVersion;
  epoch?: CanvasVersion;
  capabilities: ReadonlySet<CanvasCapability>;
  pendingCount?: number;
  conflictCount?: number;
  canUndo?: boolean;
  canRedo?: boolean;
  onlineCount?: number;
  ended?: boolean;
};

export type CanvasSessionCommands = {
  saveNow?: () => Promise<boolean>;
  rename?: (title: string) => void | Promise<void>;
  undo?: () => boolean;
  redo?: () => boolean;
  export?: () => void | Promise<void>;
  leave?: () => void | Promise<void>;
  retrySync?: () => Promise<boolean>;
};

export type CanvasWorkbenchSession = {
  state: CanvasSessionState;
  commands: CanvasSessionCommands;
  tasks?: CanvasTasksAdapter;
};

export function hasCanvasCapability(session: CanvasWorkbenchSession, capability: CanvasCapability) {
  return session.state.capabilities.has(capability);
}

export function createCanvasCapabilities(
  capabilities: Iterable<CanvasCapability>,
): ReadonlySet<CanvasCapability> {
  return new Set(capabilities);
}

/** 编辑成员的工作台权限由角色和独立授权共同决定。 */
export function collaborationCapabilities(
  role: "owner" | "editor",
  canGenerate: boolean,
  canCopyToLibrary: boolean,
): ReadonlySet<CanvasCapability> {
  const capabilities = new Set<CanvasCapability>([
    "edit-graph",
    "undo",
    "redo",
    "comment",
    "history",
    "presence",
    "follow",
    "task-history",
  ]);
  if (canGenerate) {
    capabilities.add("generate");
    capabilities.add("open-agent");
  }
  if (canCopyToLibrary) capabilities.add("copy-to-library");
  if (role === "owner") {
    for (const capability of [
      "rename",
      "export",
      "share",
      "manage-members",
      "retire-collaboration",
    ] as const) {
      capabilities.add(capability);
    }
  } else {
    capabilities.add("leave");
  }
  return capabilities;
}
