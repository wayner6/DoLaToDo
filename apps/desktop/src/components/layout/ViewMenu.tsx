import { useEffect, useRef, useState } from "react";
import {
  autoUpdate,
  flip,
  offset,
  safePolygon,
  shift,
  useClick,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
} from "@floating-ui/react";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../../adapter/api";
import {
  DEFAULT_LIST_ID,
  LIST_ACCENT_COLORS,
  THEME_COLORS,
  displayListName,
  getSortOptions,
  themeColorName,
  themePresetName,
  type ListTheme,
  type SortKey,
  type TaskList,
  type View,
} from "@dolatodo/core";
import {
  THEME_PRESETS,
  presetUrl,
  smartTheme,
  smartThemeKey,
  themeFallback,
} from "../../theme/themes";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import {
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  GripVerticalIcon,
  PlusIcon,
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
  bgUrl,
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
  bgUrl?: string;
  onSort: (sort: SortKey) => void;
  onRename: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const setListTheme = useStore((s) => s.setListTheme);
  const setShared = useStore((s) => s.setShared);
  const [sortOpen, setSortOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const {
    refs: submenuRefs,
    floatingStyles,
    context,
  } = useFloating({
    open: sortOpen,
    onOpenChange: setSortOpen,
    placement: "left-start",
    middleware: [
      offset(12),
      flip({ padding: 8, fallbackPlacements: ["right-start"] }),
      shift({ padding: 8 }),
    ],
    whileElementsMounted: autoUpdate,
  });
  const hover = useHover(context, { handleClose: safePolygon() });
  const click = useClick(context);
  const focus = useFocus(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([
    hover,
    click,
    focus,
  ]);

  const isList = view.type === "list";
  const showListActions = isList && !fixed;
  const fixedIcon =
    view.type === "smart" || (isList && list?.id === DEFAULT_LIST_ID);
  const theme = isList ? list?.theme : smartTheme(db, view.id);

  const applyTheme = (next: ListTheme | undefined) => {
    const normalized =
      next && fixedIcon ? { ...next, emoji: undefined } : next;
    const cleaned =
      normalized &&
      (normalized.preset ||
        normalized.image ||
        normalized.emoji ||
        normalized.color ||
        normalized.accent)
        ? normalized
        : undefined;
    if (isList && list) setListTheme(list.id, cleaned);
    else if (view.type === "smart") {
      setShared(smartThemeKey(view.id), cleaned ?? null);
    }
  };

  const pickImage = async () => {
    setUploadError(null);
    setUploading(true);
    try {
      const path = await open({
        multiple: false,
        directory: false,
        filters: [
          {
            name: t("theme.imageFilter"),
            extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"],
          },
        ],
      });
      if (typeof path !== "string") return;
      const info = await api.attachmentAdd(path);
      applyTheme({
        ...theme,
        preset: undefined,
        color: undefined,
        image: {
          relPath: info.relPath,
          mime: info.mime,
          name: info.name,
          size: info.size,
        },
      });
      if (info.size > 12 * 1024 * 1024) {
        setUploadError(t("theme.largeImageWarn"));
      }
    } catch (err) {
      setUploadError(String(err));
    } finally {
      setUploading(false);
    }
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
                  aria-checked={!theme?.accent}
                  title={t("theme.listAccentAutoTitle")}
                  className={`menu-accent-tile none ${
                    !theme?.accent ? "active" : ""
                  }`}
                  onClick={() => applyTheme({ ...theme, accent: undefined })}
                >
                  {t("theme.listAccentAuto")}
                </button>
                {LIST_ACCENT_COLORS.map((opt) => {
                  const active =
                    theme?.accent?.toLowerCase() === opt.hex.toLowerCase();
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
                      onClick={() =>
                        applyTheme({
                          ...theme,
                          accent: active ? undefined : opt.hex,
                        })
                      }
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
