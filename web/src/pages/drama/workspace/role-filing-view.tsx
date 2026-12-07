import type { Ref } from "react";
import { LayoutGrid, List } from "lucide-react";

import { Button } from "@/components/ui/button";

export const filingImageGrid = "grid grid-cols-2 gap-2 sm:grid-cols-3";

const viewOptions = [
  { value: "list", label: "列表", icon: List },
  { value: "grid", label: "平铺", icon: LayoutGrid },
] as const;

export type FilingView = (typeof viewOptions)[number]["value"];

export function FilingViewToggle({
  view,
  onChange,
  groupRef,
}: {
  view: FilingView;
  onChange: (view: FilingView) => void;
  groupRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={groupRef}
      aria-label="显示方式"
      role="group"
      className="bg-muted inline-flex gap-1 rounded-lg border p-0.5"
    >
      {viewOptions.map(({ value, label, icon: Icon }) => (
        <Button
          key={value}
          type="button"
          variant={view === value ? "outline" : "ghost"}
          size="sm"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
        >
          <Icon aria-hidden="true" />
          {label}
        </Button>
      ))}
    </div>
  );
}
