import { useMemo, type ReactNode } from "react";
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from "react-native";
import { Check } from "lucide-react-native";
import {
  parseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
} from "@dolatodo/core";
import { usePalette } from "../theme/colors";

type Palette = ReturnType<typeof usePalette>;

interface MarkdownViewProps {
  content: string;
  compact?: boolean;
  onToggleCheckbox?: (lineIndex: number) => void;
}

const MONO_FONT = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});

function renderInlineNodes(
  inlines: MarkdownInline[],
  palette: Palette,
  keyPrefix: string,
  allowLinks: boolean,
): ReactNode[] {
  return inlines.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return node.text;
      case "bold":
        return (
          <Text key={key} style={styles.bold}>
            {renderInlineNodes(node.children, palette, key, allowLinks)}
          </Text>
        );
      case "italic":
        return (
          <Text key={key} style={styles.italic}>
            {renderInlineNodes(node.children, palette, key, allowLinks)}
          </Text>
        );
      case "strike":
        return (
          <Text key={key} style={styles.strike}>
            {renderInlineNodes(node.children, palette, key, allowLinks)}
          </Text>
        );
      case "code":
        return (
          <Text
            key={key}
            style={[
              styles.inlineCode,
              {
                backgroundColor: palette.bgGrouped,
                color: palette.text,
              },
            ]}
          >
            {` ${node.text} `}
          </Text>
        );
      case "link":
        return (
          <Text
            key={key}
            style={[styles.link, { color: palette.accent }]}
            onPress={
              allowLinks
                ? () => {
                    void Linking.openURL(node.href).catch(() => {});
                  }
                : undefined
            }
          >
            {node.label}
          </Text>
        );
    }
  });
}

function renderBlockNode(
  block: MarkdownBlock,
  idx: number,
  palette: Palette,
  compact: boolean,
  onToggleCheckbox?: (lineIndex: number) => void,
) {
  const key = `mb-${idx}`;
  const baseText: TextStyle = {
    color: compact ? palette.textSecondary : palette.text,
    fontSize: compact ? 14 : 15.5,
    lineHeight: compact ? 20 : 23,
  };

  switch (block.type) {
    case "heading": {
      const headingSize = compact
        ? block.level === 1
          ? 16
          : 15
        : block.level === 1
          ? 20
          : block.level === 2
            ? 17.5
            : 16;
      return (
        <Text
          key={key}
          selectable={!compact}
          style={[
            styles.heading,
            {
              color: palette.text,
              fontSize: headingSize,
              lineHeight: headingSize + 7,
            },
          ]}
        >
          {renderInlineNodes(block.inlines, palette, key, !compact)}
        </Text>
      );
    }
    case "paragraph":
      return (
        <Text key={key} selectable={!compact} style={[styles.paragraph, baseText]}>
          {renderInlineNodes(block.inlines, palette, key, !compact)}
        </Text>
      );
    case "blockquote":
      return (
        <View
          key={key}
          style={[styles.quoteWrap, { borderLeftColor: palette.accent }]}
        >
          <Text
            selectable={!compact}
            style={[baseText, { color: palette.textSecondary }]}
          >
            {renderInlineNodes(block.inlines, palette, key, !compact)}
          </Text>
        </View>
      );
    case "code_block":
      return (
        <ScrollView
          key={key}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[
            styles.codeBlock,
            {
              backgroundColor: palette.bgGrouped,
              borderColor: palette.border,
            },
          ]}
        >
          <Text
            selectable={!compact}
            style={[
              styles.codeBlockText,
              {
                color: palette.text,
                fontSize: compact ? 12.5 : 13.5,
              },
            ]}
          >
            {block.code}
          </Text>
        </ScrollView>
      );
    case "hr":
      return (
        <View
          key={key}
          style={[styles.hr, { backgroundColor: palette.border }]}
        />
      );
    case "list":
      return (
        <View key={key} style={styles.list}>
          {block.items.map((item, itemIdx) => {
            const itemKey = `${key}-i-${itemIdx}`;
            if (item.checked !== undefined) {
              const checked = item.checked;
              return (
                <View key={itemKey} style={styles.listRow}>
                  <Pressable
                    disabled={!onToggleCheckbox || compact}
                    hitSlop={8}
                    onPress={() => onToggleCheckbox?.(item.lineIndex)}
                    style={[
                      styles.checkbox,
                      {
                        borderColor: checked ? palette.accent : palette.textMuted,
                        backgroundColor: checked ? palette.accent : "transparent",
                      },
                    ]}
                  >
                    {checked ? (
                      <Check size={12} color="#ffffff" strokeWidth={3} />
                    ) : null}
                  </Pressable>
                  <Text
                    selectable={!compact}
                    style={[
                      styles.listItemText,
                      baseText,
                      checked && {
                        textDecorationLine: "line-through",
                        color: palette.textMuted,
                      },
                    ]}
                  >
                    {renderInlineNodes(item.inlines, palette, itemKey, !compact)}
                  </Text>
                </View>
              );
            }
            return (
              <View key={itemKey} style={styles.listRow}>
                <Text style={[styles.bullet, { color: palette.textSecondary }]}>
                  {block.ordered ? `${itemIdx + 1}.` : "•"}
                </Text>
                <Text
                  selectable={!compact}
                  style={[styles.listItemText, baseText]}
                >
                  {renderInlineNodes(item.inlines, palette, itemKey, !compact)}
                </Text>
              </View>
            );
          })}
        </View>
      );
  }
}

export function MarkdownView({
  content,
  compact = false,
  onToggleCheckbox,
}: MarkdownViewProps) {
  const palette = usePalette();
  const blocks = useMemo(() => parseMarkdown(content), [content]);

  return (
    <View style={[styles.root, compact && styles.compactRoot]}>
      {blocks.map((block, idx) =>
        renderBlockNode(block, idx, palette, compact, onToggleCheckbox),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 8,
  },
  compactRoot: {
    gap: 4,
    maxHeight: 136,
    overflow: "hidden",
  },
  heading: {
    fontWeight: "700",
    marginTop: 2,
  },
  paragraph: {},
  bold: {
    fontWeight: "700",
  },
  italic: {
    fontStyle: "italic",
  },
  strike: {
    textDecorationLine: "line-through",
  },
  inlineCode: {
    fontFamily: MONO_FONT,
    fontSize: 13.5,
    borderRadius: 4,
  },
  link: {
    textDecorationLine: "underline",
  },
  quoteWrap: {
    borderLeftWidth: 3,
    paddingLeft: 10,
    paddingVertical: 2,
  },
  codeBlock: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  codeBlockText: {
    fontFamily: MONO_FONT,
    lineHeight: 19,
  },
  hr: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  list: {
    gap: 4,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  bullet: {
    fontSize: 15,
    lineHeight: 22,
    minWidth: 14,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.6,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 3,
  },
  listItemText: {
    flex: 1,
  },
});
