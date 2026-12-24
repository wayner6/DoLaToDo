import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import { Modal } from "./Modal";

export function ConfirmDialog() {
  const { t } = useI18n();
  const confirm = useStore((s) => s.confirm);
  const closeConfirm = useStore((s) => s.closeConfirm);

  if (!confirm) return null;

  const run = (action: () => void) => {
    closeConfirm();
    action();
  };

  return (
    <Modal
      title={confirm.title}
      narrow
      onClose={closeConfirm}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn" onClick={closeConfirm}>
            {t("common.cancel")}
          </button>
          {confirm.secondary ? (
            <button
              type="button"
              className="btn"
              onClick={() => run(confirm.secondary!.onClick)}
            >
              {confirm.secondary.label}
            </button>
          ) : null}
          <button
            type="button"
            className={`btn ${confirm.danger ? "danger-solid" : "primary"}`}
            onClick={() => run(confirm.onConfirm)}
            autoFocus
          >
            {confirm.confirmLabel ?? t("common.delete")}
          </button>
        </>
      }
    >
      <p className="confirm-message">{confirm.message}</p>
    </Modal>
  );
}
