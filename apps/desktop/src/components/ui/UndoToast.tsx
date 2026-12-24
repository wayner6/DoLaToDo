import { useEffect, useState } from "react";
import { UNDO_NOTICE_MS } from "@macrohard-todo/core";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import { CloseSmallIcon } from "./icons";

export function UndoToast() {
  const { t } = useI18n();
  const notice = useStore((s) => s.undoNotice);
  const undoLast = useStore((s) => s.undoLast);
  const dismiss = useStore((s) => s.dismissUndoNotice);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!notice || hovered) return;
    const timer = setTimeout(dismiss, notice.undone ? 2500 : UNDO_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, hovered, dismiss]);

  if (!notice) return null;
  const text = t(notice.label, { count: notice.count });
  return (
    <div
      className="undo-toast"
      role="status"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <span>{notice.undone ? t("undo.undone", { action: text }) : text}</span>
      {notice.undone ? null : (
        <button
          type="button"
          className="undo-toast-action"
          title="Ctrl+Z"
          onClick={() => undoLast()}
        >
          {t("undo.action")}
        </button>
      )}
      <button
        type="button"
        className="icon-btn"
        style={{ width: 22, height: 22 }}
        aria-label={t("settings.closeNotice")}
        onClick={dismiss}
      >
        <CloseSmallIcon size={12} />
      </button>
    </div>
  );
}
