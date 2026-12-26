import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { assetUrl } from "../../theme/assetUrl";

const isTauriEnv = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriEnv()) return;
    const win = getCurrentWindow();
    let active = true;
    let unlisten: (() => void) | undefined;

    const syncMax = () => {
      void win
        .isMaximized()
        .then((val) => {
          if (active) setMaximized(val);
        })
        .catch(() => {});
    };

    syncMax();
    void win
      .onResized(() => syncMax())
      .then((fn) => {
        if (!active) {
          fn();
          return;
        }
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  if (!isTauriEnv()) return null;

  const win = getCurrentWindow();

  return (
    <div className="custom-titlebar" data-tauri-drag-region>
      <div className="custom-titlebar-brand" data-tauri-drag-region>
        <img
          src={assetUrl("logo.png")}
          alt=""
          className="custom-titlebar-logo"
          draggable={false}
        />
        <span className="custom-titlebar-title" data-tauri-drag-region>
          DoLaToDo
        </span>
      </div>

      <div className="custom-titlebar-spacer" data-tauri-drag-region />

      <div className="custom-titlebar-controls">
        <button
          type="button"
          className="titlebar-btn"
          aria-label="Minimize"
          onClick={() => void win.minimize()}
        >
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 6h8"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <button
          type="button"
          className="titlebar-btn"
          aria-label={maximized ? "Restore" : "Maximize"}
          onClick={() => void win.toggleMaximize()}
        >
          {maximized ? (
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <rect
                x="2"
                y="3.8"
                width="6.2"
                height="6.2"
                rx="1.4"
                stroke="currentColor"
                strokeWidth="1.3"
              />
              <path
                d="M4.2 3.8V3.2A1.2 1.2 0 0 1 5.4 2h3.4A1.2 1.2 0 0 1 10 3.2v3.4a1.2 1.2 0 0 1-1.2 1.2h-.6"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <rect
                x="2.2"
                y="2.2"
                width="7.6"
                height="7.6"
                rx="1.6"
                stroke="currentColor"
                strokeWidth="1.35"
              />
            </svg>
          )}
        </button>
        <button
          type="button"
          className="titlebar-btn close"
          aria-label="Close"
          onClick={() => void win.close()}
        >
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
            <path
              d="M2.6 2.6l6.8 6.8M9.4 2.6l-6.8 6.8"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
