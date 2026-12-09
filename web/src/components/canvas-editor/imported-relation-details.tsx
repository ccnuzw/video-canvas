import { Link2 } from "lucide-react";
import { toast } from "sonner";

import { ChromeButton } from "@/components/canvas/chrome/chrome";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ImportedRelation, ImportedRelationEndpoint } from "@/types";

const reasonLabel = {
  outside_scope: "另一端未纳入导入范围",
  incompatible_or_cycle: "原连线与画布规则不兼容",
  prompt_outside_scope: "提示词引用的节点未导入",
  reference_outside_scope: "引用的节点未导入",
  legacy: "原关系记录",
};

function endpointLabel(endpoint?: ImportedRelationEndpoint) {
  const label = endpoint?.label || endpoint?.originalId || endpoint?.nodeId || "未知节点";
  return endpoint?.handle ? `${label}（${endpoint.handle}）` : label;
}

function relationLabel(relation: ImportedRelation | string) {
  if (typeof relation === "string") return relation;
  return relation.detail || `${endpointLabel(relation.source)} → ${endpointLabel(relation.target)}`;
}

export function ImportedRelationDetails({ relations }: { relations: readonly ImportedRelation[] }) {
  const copy = () =>
    void navigator.clipboard.writeText(JSON.stringify(relations, null, 2)).then(
      () => toast.success("已复制关系记录"),
      () => toast.error("复制失败"),
    );

  return (
    <Popover>
      <PopoverTrigger render={<ChromeButton aria-label="导入详情" title="导入详情" />}>
        <Link2 />
        <span className="hidden sm:inline">导入详情</span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        className="nodrag nowheel w-80 max-w-[calc(100vw-2rem)]"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">保留的原关系 · {relations.length}</p>
          <Button size="sm" variant="ghost" onClick={copy}>
            复制记录
          </Button>
        </div>
        <ul className="max-h-64 space-y-2 overflow-auto text-sm">
          {relations.map((relation, index) => (
            <li key={index} className="break-words">
              <p>{relationLabel(relation)}</p>
              <p className="text-muted-foreground text-xs">
                {reasonLabel[relation.reason] ?? reasonLabel.legacy}
                {relation.field && ` · ${relation.field}`}
              </p>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
