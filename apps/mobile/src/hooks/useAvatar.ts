import { useCallback, useEffect, useState } from "react";
import { Alert } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { resolveProfile } from "@dolatodo/core";
import {
  mobileAdapter,
  resolveAttachmentUri,
} from "../adapter/mobileAdapter";
import { useMobileStore } from "../store/useMobileStore";
import { useI18n } from "./useI18n";

export function useAvatar() {
  const { t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const updateProfile = useMobileStore((s) => s.updateProfile);
  const ensureAttachment = useMobileStore((s) => s.ensureAttachment);
  const avatar = resolveProfile(db).avatar;
  const [avatarUri, setAvatarUri] = useState<string | undefined>();

  useEffect(() => {
    let alive = true;
    setAvatarUri(undefined);
    if (!avatar?.relPath) return;
    const relPath = avatar.relPath;
    void (async () => {
      try {
        const ok = await ensureAttachment(relPath);
        if (!ok || !alive) return;
        setAvatarUri(resolveAttachmentUri(relPath));
      } catch {
        /* 文件缺失时回退到默认应用图标 */
      }
    })();
    return () => {
      alive = false;
    };
  }, [avatar?.relPath, ensureAttachment]);

  const pickAvatar = useCallback(async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(t("avatar.permissionTitle"), t("avatar.permissionBody"));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const asset = result.assets[0];
      const info = await mobileAdapter.attachmentAdd(asset.uri);
      updateProfile({
        avatar: {
          relPath: info.relPath,
          mime: asset.mimeType || info.mime,
          name: asset.fileName || info.name,
          size: info.size,
        },
      });
    } catch {
      Alert.alert(t("avatar.failedTitle"), t("avatar.failedBody"));
    }
  }, [t, updateProfile]);

  const clearAvatar = useCallback(() => {
    updateProfile({ avatar: undefined });
  }, [updateProfile]);

  return {
    avatarUri,
    hasCustomAvatar: Boolean(avatar?.relPath),
    pickAvatar,
    clearAvatar,
  };
}
