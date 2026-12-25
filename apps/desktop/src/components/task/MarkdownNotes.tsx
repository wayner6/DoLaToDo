import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  parseMarkdown,
  toggleMarkdownCheckbox,
  type MarkdownBlock,
  type MarkdownInline,
} from "@dolatodo/core";
import { useI18n } from "../../hooks/useI18n";

interface MarkdownNotesProps {
  taskId: string;
  value: string;
  onChange: (next: string | undefined) => void;
}

function openExternalLink(href: string) {
  void openUrl(href).catch(() => {
    window.open(href, "_blank", "noopener,noreferrer");
  });
}

function renderInlines(inlines: MarkdownInline[], keyPrefix: string) {
  return inlines.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.text}</Fragment>;
      case "bold":
        return <strong key={key}>{renderInlines(node.children, key)}</strong>;
      case "italic":
        return <em key={key}>{renderInlines(node.children, key)}</em>;
      case "strike":
        return <del key={key}>{renderInlines(node.children, key)}</del>;
      case "code":
        return (
          <code key={key} className="md-inline-code">
            {node.text}
          </code>
        );
      case "link":
        return (
          <a
            key={key}
            className="md-link"
            href={node.href}
            title={node.href}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openExternalLink(node.href);
            }}
          >
            {node.label}
          </a>
        );
    }
  });
}

function renderBlock(
  block: MarkdownBlock,
  idx: number,
  onToggleCheckbox: (lineIndex: number) => void,
) {
  const key = `b-${idx}`;
  switch (block.type) {
    case "heading": {
      const Tag = block.level === 1 ? "h1" : block.level === 2 ? "h2" : "h3";
      return (
        <Tag key={key} className={`md-h md-h${block.level}`}>
          {renderInlines(block.inlines, key)}
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p key={key} className="md-p">
          {renderInlines(block.inlines, key)}
        </p>
      );
    case "blockquote":
      return (
        <blockquote key={key} className="md-quote">
          {renderInlines(block.inlines, key)}
        </blockquote>
      );
    case "code_block":
      return (
        <pre key={key} className="md-pre">
          <code>{block.code}</code>
        </pre>
      );
    case "hr":
      return <hr key={key} className="md-hr" />;
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag key={key} className={`md-list ${block.ordered ? "ordered" : ""}`}>
          {block.items.map((item, itemIdx) => {
            const itemKey = `${key}-i-${itemIdx}`;
            if (item.checked !== undefined) {
              return (
                <li key={itemKey} className="md-task-item">
                  <input
                    type="checkbox"
                    className="md-task-check"
                    checked={item.checked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      e.stopPropagation();
                      onToggleCheckbox(item.lineIndex);
                    }}
                  />
                  <span className={item.checked ? "md-task-done" : undefined}>
                    {renderInlines(item.inlines, itemKey)}
                  </span>
                </li>
              );
            }
            return (
              <li key={itemKey} className="md-list-item">
                {renderInlines(item.inlines, itemKey)}
              </li>
            );
          })}
        </ListTag>
      );
    }
  }
}

export function MarkdownReadonly({ value }: { value: string }) {
  const blocks = useMemo(() => (value.trim() ? parseMarkdown(value) : []), [value]);
  return (
    <div className="md-notes-preview md-readonly">
      {blocks.map((block, idx) => renderBlock(block, idx, () => {}))}
    </div>
  );
}

export function MarkdownNotes({ taskId, value, onChange }: MarkdownNotesProps) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const hasContent = value.trim().length > 0;

  useEffect(() => {
    setEditing(false);
  }, [taskId]);

  useEffect(() => {
    if (editing) {
      textareaRef.current?.focus();
    }
  }, [editing]);

  const blocks = useMemo(() => (hasContent ? parseMarkdown(value) : []), [hasContent, value]);

  const handleToggleCheckbox = (lineIndex: number) => {
    const next = toggleMarkdownCheckbox(value, lineIndex);
    if (next !== value) onChange(next || undefined);
  };

  if (editing || !hasContent) {
    return (
      <div className="md-notes-wrap">
        {hasContent ? (
          <div className="md-notes-bar">
            <span className="md-notes-label">{t("task.notes")}</span>
            <button
              type="button"
              className="md-notes-toggle"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setEditing(false)}
            >
              {t("task.notesPreview")}
            </button>
          </div>
        ) : null}
        <textarea
          ref={textareaRef}
          className="notes-area"
          placeholder={t("task.addNotes")}
          value={value}
          onFocus={() => setEditing(true)}
          onBlur={() => {
            if (value.trim().length > 0) setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setEditing(false);
              e.currentTarget.blur();
            }
          }}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      </div>
    );
  }

  return (
    <div className="md-notes-wrap">
      <div className="md-notes-bar">
        <span className="md-notes-label">{t("task.notes")}</span>
        <button
          type="button"
          className="md-notes-toggle"
          onClick={() => setEditing(true)}
        >
          {t("task.notesEdit")}
        </button>
      </div>
      <div
        className="md-notes-preview"
        role="button"
        tabIndex={0}
        aria-label={t("task.notesEdit")}
        onClick={() => setEditing(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setEditing(true);
          }
        }}
      >
        {blocks.map((block, idx) =>
          renderBlock(block, idx, handleToggleCheckbox),
        )}
      </div>
    </div>
  );
}
