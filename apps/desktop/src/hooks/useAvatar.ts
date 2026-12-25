import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { resolveProfile, t } from "@dolatodo/core";
import { api } from "../adapter/api";
import { useStore } from "../store/useStore";

export function useAvatar() {
  const db = useStore((s) => s.db);
  const updateProfile = useStore((s) => s.updateProfile);
  const ensureAttachment = useStore((s) => s.ensureAttachment);
  const avatar = resolveProfile(db).avatar;
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>();

  useEffect(() => {
    let alive = true;
    setAvatarUrl(undefined);
    if (!avatar?.relPath) return;
    const relPath = avatar.relPath;
    const mime = avatar.mime || "image/png";
    void (async () => {
      try {
        const ok = await ensureAttachment(relPath);
        if (!ok || !alive) return;
        const base64 = await api.attachmentRead(relPath);
        if (alive) {
          setAvatarUrl(`data:${mime};base64,${base64}`);
        }
      } catch {
        /* 文件缺失时回退到应用图标 */
      }
    })();
    return () => {
      alive = false;
    };
  }, [avatar?.relPath, avatar?.mime, ensureAttachment]);

  const pickAvatar = async () => {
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
      updateProfile({
        avatar: {
          relPath: info.relPath,
          mime: info.mime,
          name: info.name,
          size: info.size,
        },
      });
    } catch {
      /* 取消或读取失败 */
    }
  };

  const clearAvatar = () => {
    updateProfile({ avatar: undefined });
  };

  return {
    avatarUrl,
    hasCustomAvatar: Boolean(avatar?.relPath),
    pickAvatar,
    clearAvatar,
  };
}
