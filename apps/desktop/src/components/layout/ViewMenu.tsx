import { useEffect, useRef } from "react";
import {
  LIST_ACCENT_COLORS,
  displayListName,
  getSortOptions,
  type SortKey,
  type TaskList,
  type View,
} from "@dolatodo/core";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import {
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  EditIcon,
  GripVerticalIcon,
  SortIcon,
  StarOutlineIcon,
  TrashIcon,
} from "../ui/icons";

const SORT_ICONS = {
  importance: StarOutlineIcon,
  due: CalendarIcon,
  added: CalendarPlusIcon,
  alpha: SortIcon,
  manual: GripVerticalIcon,
} as const;

export function ViewMenu({
  view,
  list,
  sort,
  canDelete,
  fixed = false,
  onSort,
  onRename,
  onDelete,
  onClose,
}: {
  view: View;
  list?: TaskList;
  sort: SortKey;
  canDelete: boolean;
  fixed?: boolean;
  onSort: (sort: SortKey) => void;
  onRename: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const setListTheme = useStore((s) => s.setListTheme);
  const ref = useRef<HTMLDivElement>(null);
  const isList = view.type === "list";
  const showListActions = isList && !fixed;
  const accent = list?.theme?.accent;
  const applyAccent = (next: string | undefined) => {
    if (list) setListTheme(list.id, next ? { accent: next } : undefined);
  };

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const sortOptions = getSortOptions(locale);

  return (
    <div
      className="main-menu"
      ref={ref}
      role="menu"
      aria-label={
        list
          ? t("list.menuAria", { name: displayListName(list, locale) })
          : t("desktop.viewMenuAria")
      }
    >
      <div className="menu main-menu-panel">
        <div className="menu-section-title" style={{ padding: "4px 10px 4px" }}>
          {t("sort.by")}
        </div>
        {sortOptions.map((option) => {
          const Icon = SORT_ICONS[option.key];
          const active = sort === option.key;
          return (
            <button
              key={option.key}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              className={active ? "active" : ""}
              onClick={() => onSort(option.key)}
            >
              <Icon />
              <span>{option.label}</span>
              {active ? <CheckIcon className="sort-check" /> : null}
            </button>
          );
        })}

        {isList ? (
          <>
            <div className="sep" />
            <div className="menu-accent-section">
              <div className="menu-section-title">{t("theme.listAccent")}</div>
              <div
                className="menu-accent-grid"
                role="radiogroup"
                aria-label={t("theme.listAccent")}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={!accent}
                  title={t("theme.listAccentAutoTitle")}
                  className={`menu-accent-tile none ${
                    !accent ? "active" : ""
                  }`}
                  onClick={() => applyAccent(undefined)}
                >
                  {t("theme.listAccentAuto")}
                </button>
                {LIST_ACCENT_COLORS.map((opt) => {
                  const active = accent?.toLowerCase() === opt.hex.toLowerCase();
                  const label = t(opt.labelKey);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={label}
                      title={label}
                      className={`menu-accent-tile ${active ? "active" : ""}`}
                      style={{ backgroundColor: opt.hex }}
                      onClick={() => applyAccent(active ? undefined : opt.hex)}
                    />
                  );
                })}
              </div>
            </div>
          </>
        ) : null}

        {showListActions ? (
          <>
            <div className="sep" />
            <button role="menuitem" onClick={onRename}>
              <EditIcon /> {t("common.rename")}
            </button>
            <button
              role="menuitem"
              className="danger"
              disabled={!canDelete}
              onClick={onDelete}
            >
              <TrashIcon /> {t("list.delete")}
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
