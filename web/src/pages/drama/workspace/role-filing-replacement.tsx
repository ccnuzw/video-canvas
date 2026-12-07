import { useState } from "react";
import type { AssetDto } from "@/api/asset/type";
import { AssetCover } from "@/components/assets/asset-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AssetItem } from "@/utils/drama/assets";

export function RoleFilingReplacement({
  previous,
  next,
  roles,
  onClose,
  onApply,
}: {
  previous: AssetDto;
  next: AssetDto;
  roles: readonly AssetItem[];
  onClose: () => void;
  onApply: (id: string) => boolean;
}) {
  const [roleId, setRoleId] = useState(roles.length === 1 ? roles[0].id : "");
  const [conflict, setConflict] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>设为角色当前形象</DialogTitle>
          <DialogDescription>
            新图已提交备案。确认后会更新所选角色的当前形象，并保留旧图版本。
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ["原图", previous],
              ["新图", next],
            ] as const
          ).map(([label, asset]) => (
            <figure key={label} className="grid gap-1 text-sm">
              <div className="bg-muted relative aspect-square overflow-hidden rounded-md">
                <AssetCover asset={asset} />
              </div>
              <figcaption>{label}</figcaption>
            </figure>
          ))}
        </div>
        <label className="grid gap-1 text-sm">
          角色
          <select
            className="bg-background min-h-9 rounded-md border px-2"
            value={roleId}
            onChange={(event) => {
              setRoleId(event.target.value);
              setConflict(false);
            }}
          >
            <option value="" disabled>
              选择角色及造型
            </option>
            {roles.map(({ id, name, look }) => (
              <option key={id} value={id}>
                {look ? `${name} · ${look}` : name}
              </option>
            ))}
          </select>
        </label>
        {conflict && (
          <p role="alert" className="text-destructive text-sm">
            角色当前形象已变化或正在更新，请回到角色卡核对。
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            暂不更换
          </Button>
          <Button
            disabled={!roleId || conflict}
            onClick={() => {
              if (onApply(roleId)) onClose();
              else setConflict(true);
            }}
          >
            设为当前形象
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
