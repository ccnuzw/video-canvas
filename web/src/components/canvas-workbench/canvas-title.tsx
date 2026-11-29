import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** 画布名最长多少字 */
const TITLE_MAX = 60;

/** 画布名：点一下原地变输入框，Enter / 失焦提交，Esc 放弃 */
export function CanvasTitle({
  title,
  onRename,
  readOnly,
}: {
  title: string;
  onRename?: (title: string) => void;
  /** 只读预览：名字能看不能改 */
  readOnly?: boolean;
}) {
  // 没在编辑时显示外面给的名字；一聚焦就拿当前名字起草
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = draft ?? title;

  const commit = () => {
    if (draft === null) return;
    const next = draft.trim().slice(0, TITLE_MAX);
    setDraft(null);
    if (next && next !== title) onRename?.(next);
  };

  return (
    <span className="relative grid min-w-0">
      {/* 隐形的同文本撑出宽度，输入框跟着字数变宽 */}
      <span className="invisible col-start-1 row-start-1 max-w-[28ch] truncate px-2 text-[13px] font-semibold whitespace-pre">
        {shown || " "}
      </span>
      <input
        ref={inputRef}
        value={shown}
        maxLength={TITLE_MAX}
        aria-label="画布名称"
        spellCheck={false}
        readOnly={readOnly}
        className={cn(
          "col-start-1 row-start-1 h-8 w-full min-w-[4ch] truncate rounded-lg bg-transparent px-2 text-[13px] font-semibold outline-none",
          "hover:bg-chrome-hover focus:bg-chrome-hover transition-colors",
          readOnly && "hover:bg-transparent focus:bg-transparent cursor-default",
        )}
        onFocus={(event) => {
          if (readOnly) {
            event.currentTarget.blur();
            return;
          }
          setDraft(title);
          event.currentTarget.select();
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") inputRef.current?.blur();
          if (event.key === "Escape") {
            setDraft(null);
            requestAnimationFrame(() => inputRef.current?.blur());
          }
        }}
      />
    </span>
  );
}
