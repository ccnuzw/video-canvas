import { useEffect, useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";

import { listCanvasTaskSummaries } from "@/api/canvas/collaboration";
import { getGenerationTasksByIds } from "@/api/generation-task";
import type { TaskView } from "@/api/generation-task/type";
import {
  TaskHistoryList,
  type CanvasTaskRow,
  type TaskHistoryView,
} from "@/components/canvas-workbench/task-history";
import { useTasksStore } from "@/store/tasks";
import type { CanvasEdge, CanvasNode } from "@/types";
import type { CanvasVersion } from "@/utils/canvas/collaboration-version";
import { taskKey } from "@/utils/tasks/status";

function collectTaskIds(nodes: CanvasNode[]) {
  const ids = new Set<string>();
  for (const node of nodes) {
    if (node.data.taskId) ids.add(node.data.taskId);
    for (const id of node.data.pendingTaskIds ?? []) ids.add(id);
    for (const output of node.data.outputs ?? []) if (output.taskId) ids.add(output.taskId);
  }
  return [...ids];
}

export function PersonalTaskHistory({ onPicked }: TaskHistoryView) {
  const { getNodes } = useReactFlow<CanvasNode, CanvasEdge>();
  const [ids] = useState(() => collectTaskIds(getNodes()));
  const [loading, setLoading] = useState(ids.length > 0);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const tasks = useTasksStore((state) => state.tasks);

  useEffect(() => {
    if (ids.length === 0) return;
    let active = true;
    void getGenerationTasksByIds(ids)
      .then(
        (views) => {
          if (active) useTasksStore.getState().upsertMany(views);
        },
        () => {
          if (active) setFailed(true);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ids, attempt]);

  const rows = useMemo(
    () =>
      ids
        .map((id) => tasks[taskKey(id)])
        .filter((task): task is TaskView => !!task)
        .sort((left, right) => right.created_at.localeCompare(left.created_at))
        .map((task) => ({
          key: taskKey(task.id),
          nodeId: task.node_id,
          kind: task.kind,
          status: task.status,
          timestamp: task.created_at,
          detail: task.model_id,
          credits: task.charged_credits ?? task.credits,
        })),
    [ids, tasks],
  );

  return (
    <TaskHistoryList
      rows={rows}
      loading={loading}
      onPicked={onPicked}
      retry={
        failed && !rows.length
          ? () => {
              setFailed(false);
              setLoading(true);
              setAttempt(attempt + 1);
            }
          : undefined
      }
    />
  );
}

export function CollaborationTaskHistory({
  canvasId,
  epoch,
  open,
  onPicked,
}: TaskHistoryView & {
  canvasId: string;
  epoch: CanvasVersion;
}) {
  const [rows, setRows] = useState<CanvasTaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void listCanvasTaskSummaries(canvasId, epoch, controller.signal).then(
      (items) => {
        if (controller.signal.aborted) return;
        setRows(
          items.map((task) => ({
            key: `${task.kind}:${task.id}`,
            nodeId: task.nodeId,
            kind: task.kind,
            status: task.status,
            timestamp: task.updatedAt,
            detail: task.username,
          })),
        );
        setLoading(false);
      },
      () => {
        if (controller.signal.aborted) return;
        setFailed(true);
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [canvasId, epoch, open, attempt]);

  return (
    <TaskHistoryList
      rows={rows}
      loading={loading}
      onPicked={onPicked}
      retry={
        failed
          ? () => {
              setFailed(false);
              setLoading(true);
              setAttempt(attempt + 1);
            }
          : undefined
      }
    />
  );
}
