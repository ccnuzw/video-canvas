import type { ReactNode } from "react";

import { TransferProgressDialog } from "@/components/canvas/transfer-progress-dialog";
import { useCanvasExport } from "@/hooks/use-canvas-export";

/** Keeps the export controls and progress dialog bound to the same transfer. */
export function CanvasExport({
  children,
  ...options
}: Parameters<typeof useCanvasExport>[0] & {
  children: (action: { busy: boolean; run: () => void }) => ReactNode;
}) {
  const { exporting, cancelling, startExport, cancelExport } = useCanvasExport(options);
  return (
    <>
      {children({ busy: exporting, run: () => void startExport() })}
      <TransferProgressDialog
        open={exporting}
        kind="export"
        cancelling={cancelling}
        onCancel={cancelExport}
      />
    </>
  );
}
