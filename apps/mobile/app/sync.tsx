import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react-native";
import {
  createLogger,
  formatFileSize,
  formatLogError,
  formatTimestamp,
  isInsecureWebdavUrl,
  resolveTestUrl,
  type MessageKey,
} from "@dolatodo/core";
import { mobileAdapter } from "../src/adapter/mobileAdapter";
import { GlassCanvas } from "../src/components/GlassCanvas";
import { useI18n } from "../src/hooks/useI18n";
import { useMobileStore } from "../src/store/useMobileStore";
import { usePalette } from "../src/theme/colors";

type ProviderId = "jianguoyun" | "nextcloud" | "custom";

const PROVIDERS: {
  id: ProviderId;
  labelKey: MessageKey;
  prefix: string;
  urlPlaceholderKey: MessageKey;
  userPlaceholderKey: MessageKey;
  passLabelKey: MessageKey;
  passPlaceholderKey: MessageKey;
}[] = [
  {
    id: "jianguoyun",
    labelKey: "sync.provider.jianguoyun",
    prefix: "https://dav.jianguoyun.com/dav/",
    urlPlaceholderKey: "sync.urlPlaceholder.jianguoyun",
    userPlaceholderKey: "sync.userPlaceholder.jianguoyun",
    passLabelKey: "sync.password.jianguoyun",
    passPlaceholderKey: "sync.passwordPlaceholder.jianguoyun",
  },
  {
    id: "nextcloud",
    labelKey: "sync.provider.nextcloud",
    prefix: "https://",
    urlPlaceholderKey: "sync.urlPlaceholder.nextcloud",
    userPlaceholderKey: "sync.userPlaceholder.default",
    passLabelKey: "sync.password.nextcloud",
    passPlaceholderKey: "sync.passwordPlaceholder.default",
  },
  {
    id: "custom",
    labelKey: "sync.provider.custom",
    prefix: "https://",
    urlPlaceholderKey: "sync.urlPlaceholder.custom",
    userPlaceholderKey: "sync.userPlaceholder.default",
    passLabelKey: "sync.password.custom",
    passPlaceholderKey: "sync.passwordPlaceholder.default",
  },
];

function detectProvider(rawUrl?: string): ProviderId {
  const lower = (rawUrl ?? "").toLowerCase();
  if (!lower || lower.includes("jianguoyun.com")) return "jianguoyun";
  if (lower.includes("remote.php/dav")) return "nextcloud";
  return "custom";
}

export default function SyncScreen() {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { t } = useI18n();
  const settings = useMobileStore((s) => s.db.settings);
  const sync = useMobileStore((s) => s.sync);
  const updateSettings = useMobileStore((s) => s.updateSettings);
  const syncWithEncryption = useMobileStore((s) => s.syncWithEncryption);
  const scanRemoteAttachments = useMobileStore((s) => s.scanRemoteAttachments);
  const deleteRemoteAttachments = useMobileStore((s) => s.deleteRemoteAttachments);

  const [provider, setProvider] = useState<ProviderId>(() =>
    detectProvider(settings.webdavUrl),
  );
  const [url, setUrl] = useState(
    settings.webdavUrl ?? "https://dav.jianguoyun.com/dav/",
  );
  const [user, setUser] = useState(settings.webdavUser ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [encrypt, setEncrypt] = useState(Boolean(settings.webdavEncrypt));
  const [passphrase, setPassphrase] = useState("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [testing, setTesting] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const issue = sync.encryptionIssue;
  useEffect(() => {
    // 其他设备已开启加密或换了口令：直接露出口令输入框
    if (issue === "remote_encrypted" || issue === "wrong_passphrase") {
      setEncrypt(true);
      setPassphrase("");
    }
  }, [issue]);
  const submitLabel: MessageKey =
    issue === "remote_plain"
      ? encrypt
        ? "sync.encryptRemoteNow"
        : "sync.turnOffLocal"
      : issue && encrypt
        ? "sync.unlockAndSync"
        : "sync.saveAndSync";

  useEffect(() => {
    void (async () => {
      try {
        const pw = await mobileAdapter.secretGet("webdav-password");
        const pp = await mobileAdapter.secretGet("sync-passphrase");
        if (pw) setPassword(pw);
        if (pp) setPassphrase(pp);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  const currentProvider =
    PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const selectProvider = (nextId: ProviderId) => {
    const next = PROVIDERS.find((p) => p.id === nextId);
    if (!next) return;
    const trimmed = url.trim();
    const isTemplate =
      !trimmed || PROVIDERS.some((p) => p.prefix === trimmed);
    if (isTemplate) {
      setUrl(nextId === "jianguoyun" ? next.prefix : "");
    }
    setProvider(nextId);
    setTestResult(null);
  };

  const insecure = isInsecureWebdavUrl(url);
  /** 测试和保存都会把密码发出去，不加密的公网地址先确认 */
  const guarded = (run: () => Promise<void>) => {
    if (!insecure) {
      void run();
      return;
    }
    Alert.alert(t("sync.insecureTitle"), t("sync.insecureUrl"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("sync.insecureContinue"),
        style: "destructive",
        onPress: () => void run(),
      },
    ]);
  };

  const handleTest = async () => {
    if (!url.trim() || !user.trim()) {
      setTestResult({ ok: false, text: t("sync.fillRequired") });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await mobileAdapter.webdavTest(
        resolveTestUrl(url),
        user.trim(),
        password,
      );
      if (res.status === 200 || res.status === 207) {
        setTestResult({ ok: true, text: t("sync.testSuccessSimple") });
      } else if (res.status === 401) {
        setTestResult({
          ok: false,
          text: t("sync.testAuthFail"),
        });
      } else if (res.status === 403) {
        setTestResult({
          ok: false,
          text: t("sync.testForbidden"),
        });
      } else if (res.status === 404 || res.status === 409) {
        setTestResult({
          ok: false,
          text: t("sync.testNotFoundHint"),
        });
      } else {
        setTestResult({
          ok: false,
          text: t("sync.testServerStatus", { status: res.status }),
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveAndSync = async () => {
    if (!url.trim() || !user.trim()) {
      setTestResult({ ok: false, text: t("sync.fillRequired") });
      return;
    }
    if (encrypt && !passphrase) {
      setTestResult({ ok: false, text: t("sync.fillPassphrase") });
      return;
    }
    setTestResult(null);
    try {
      await mobileAdapter.secretSet("webdav-password", password);
      updateSettings({
        webdavUrl: url.trim(),
        webdavUser: user.trim(),
      });
      await syncWithEncryption(encrypt, passphrase);
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const cleanRemote = async (run: () => Promise<string | null>) => {
    setTestResult(null);
    setCleaning(true);
    try {
      const text = await run();
      if (text) setTestResult({ ok: true, text });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResult({ ok: false, text: t("sync.cleanFailed", { msg }) });
    } finally {
      setCleaning(false);
    }
  };

  const handleCheckUnused = () =>
    cleanRemote(async () => {
      const files = await scanRemoteAttachments();
      if (!files.length) return t("sync.cleanNone");
      const size = formatFileSize(files.reduce((sum, f) => sum + f.size, 0));
      Alert.alert(
        t("sync.cleanConfirmTitle"),
        t("sync.cleanConfirm", { n: files.length, size }),
        [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("common.delete"),
            style: "destructive",
            onPress: () =>
              void cleanRemote(async () => {
                const n = await deleteRemoteAttachments(files.map((f) => f.relPath));
                const failed = files.length - n;
                return failed > 0
                  ? t("sync.cleanPartial", { n, failed })
                  : t("sync.cleanDone", { n });
              }),
          },
        ],
      );
      return null;
    });

  const handleClearConfig = () => {
    Alert.alert(t("sync.disconnectTitle"), t("sync.disconnectConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("sync.disconnectShort"),
        style: "destructive",
        onPress: () => {
          void (async () => {
            updateSettings({
              webdavUrl: undefined,
              webdavUser: undefined,
              webdavEncrypt: false,
              lastSyncAt: undefined,
            });
            const syncLog = createLogger("mobile.sync");
            await mobileAdapter.secretDelete("webdav-password").catch((err) => {
              syncLog.warn("Failed to delete webdav-password secret", {
                error: formatLogError(err),
              });
            });
            await mobileAdapter.secretDelete("sync-passphrase").catch((err) => {
              syncLog.warn("Failed to delete sync-passphrase secret", {
                error: formatLogError(err),
              });
            });
            setUrl("https://dav.jianguoyun.com/dav/");
            setUser("");
            setPassword("");
            setPassphrase("");
            setEncrypt(false);
            setTestResult(null);
          })();
        },
      },
    ]);
  };

  const lastSyncText = settings.lastSyncAt
    ? formatTimestamp(settings.lastSyncAt)
    : null;

  return (
    <GlassCanvas style={styles.container}>
      <KeyboardAvoidingView style={styles.container} behavior="padding">
      <View
        style={[
          styles.header,
          {
            backgroundColor: palette.card,
            borderBottomColor: palette.border,
            paddingTop: Platform.OS === "ios" ? 16 : insets.top + 12,
          },
        ]}
      >
        <View style={styles.headerSpacer} />
        <Text style={[styles.headerTitle, { color: palette.text }]}>
          {t("sync.title")}
        </Text>
        <Pressable
          style={styles.doneWrap}
          onPress={() => router.back()}
          hitSlop={10}
        >
          <Text style={[styles.doneBtn, { color: palette.accent }]}>
            {t("common.done")}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 24) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* 服务商分段选择 */}
        <View
          style={[
            styles.segmented,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          {PROVIDERS.map((item) => {
            const active = provider === item.id;
            return (
              <Pressable
                key={item.id}
                style={[
                  styles.segmentedItem,
                  active && { backgroundColor: palette.accent },
                ]}
                onPress={() => selectProvider(item.id)}
              >
                <Text
                  style={[
                    styles.segmentedLabel,
                    { color: active ? "#ffffff" : palette.textSecondary },
                  ]}
                >
                  {t(item.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* 连接参数卡片 */}
        <View style={[styles.card, { backgroundColor: palette.card }]}>
          <Text style={[styles.label, { color: palette.textSecondary }]}>
            {t("sync.serverUrl")}
          </Text>
          <TextInput
            value={url}
            onChangeText={(v) => {
              setUrl(v);
              setTestResult(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder={t(currentProvider.urlPlaceholderKey)}
            placeholderTextColor={palette.textMuted}
            style={[
              styles.input,
              { color: palette.text, borderColor: palette.border },
            ]}
          />
          {insecure ? (
            <Text style={{ color: palette.danger, fontSize: 13, marginTop: 6 }}>
              {t("sync.insecureUrl")}
            </Text>
          ) : null}

          <Text style={[styles.label, { color: palette.textSecondary }]}>
            {t("sync.username")}
          </Text>
          <TextInput
            value={user}
            onChangeText={(v) => {
              setUser(v);
              setTestResult(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={t(currentProvider.userPlaceholderKey)}
            placeholderTextColor={palette.textMuted}
            style={[
              styles.input,
              { color: palette.text, borderColor: palette.border },
            ]}
          />

          <Text style={[styles.label, { color: palette.textSecondary }]}>
            {t(currentProvider.passLabelKey)}
          </Text>
          <View
            style={[
              styles.passwordWrap,
              { borderColor: palette.border },
            ]}
          >
            <TextInput
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setTestResult(null);
              }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={t(currentProvider.passPlaceholderKey)}
              placeholderTextColor={palette.textMuted}
              style={[styles.passwordInput, { color: palette.text }]}
            />
            <Pressable
              onPress={() => setShowPassword((v) => !v)}
              hitSlop={10}
              accessibilityLabel={
                showPassword ? t("sync.hidePassword") : t("sync.showPassword")
              }
            >
              {showPassword ? (
                <EyeOff size={18} color={palette.textMuted} />
              ) : (
                <Eye size={18} color={palette.textMuted} />
              )}
            </Pressable>
          </View>

          {/* 端到端加密（MHT1: Argon2id + AES-256-GCM，与桌面端互通） */}
          <>
              <View
                style={[styles.divider, { backgroundColor: palette.border }]}
              />

              <View style={styles.switchRow}>
                <View style={styles.encryptTitleRow}>
                  <Text style={{ color: palette.text, fontSize: 15 }}>
                    {t("sync.encrypt")}
                  </Text>
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: palette.bgGrouped },
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeText,
                        { color: palette.textSecondary },
                      ]}
                    >
                      AES-256
                    </Text>
                  </View>
                </View>
                <Switch
                  value={encrypt}
                  onValueChange={setEncrypt}
                  trackColor={{ true: palette.accent }}
                />
              </View>

              {encrypt ? (
                <View
                  style={[
                    styles.passwordWrap,
                    { borderColor: palette.border },
                  ]}
                >
                  <TextInput
                    value={passphrase}
                    onChangeText={setPassphrase}
                    secureTextEntry={!showPassphrase}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder={t("sync.passphrasePlaceholder")}
                    placeholderTextColor={palette.textMuted}
                    style={[styles.passwordInput, { color: palette.text }]}
                  />
                  <Pressable
                    onPress={() => setShowPassphrase((v) => !v)}
                    hitSlop={10}
                  >
                    {showPassphrase ? (
                      <EyeOff size={18} color={palette.textMuted} />
                    ) : (
                      <Eye size={18} color={palette.textMuted} />
                    )}
                  </Pressable>
                </View>
              ) : null}
              <Text style={{ color: palette.textMuted, fontSize: 12.5, marginTop: 8 }}>
                {t("sync.encryptScope")}
              </Text>
          </>
        </View>

        {/* 统一状态栏 */}
        {testResult ? (
          <View
            style={[
              styles.statusCard,
              {
                backgroundColor: testResult.ok
                  ? palette.dark
                    ? "#153224"
                    : "#e8f7ee"
                  : palette.dark
                    ? "#3a1b1d"
                    : "#fdecee",
              },
            ]}
          >
            {testResult.ok ? (
              <CheckCircle2 size={17} color="#16a34a" />
            ) : (
              <AlertTriangle size={17} color={palette.danger} />
            )}
            <Text
              style={[
                styles.statusCardText,
                { color: testResult.ok ? "#15803d" : palette.danger },
              ]}
            >
              {testResult.text}
            </Text>
          </View>
        ) : sync.error ? (
          <View
            style={[
              styles.statusCard,
              { backgroundColor: palette.dark ? "#3a1b1d" : "#fdecee" },
            ]}
          >
            <AlertTriangle size={17} color={palette.danger} />
            <Text style={[styles.statusCardText, { color: palette.danger }]}>
              {sync.error}
            </Text>
          </View>
        ) : sync.message ? (
          <View
            style={[
              styles.statusCard,
              { backgroundColor: palette.dark ? "#153224" : "#e8f7ee" },
            ]}
          >
            <CheckCircle2 size={17} color="#16a34a" />
            <Text style={[styles.statusCardText, { color: "#15803d" }]}>
              {sync.message}
              {lastSyncText ? ` · ${lastSyncText}` : ""}
            </Text>
          </View>
        ) : lastSyncText ? (
          <View style={styles.metaRow}>
            <Cloud size={15} color={palette.textSecondary} />
            <Text style={{ color: palette.textSecondary, fontSize: 13 }}>
              {t("settings.lastSync", { time: lastSyncText })}
            </Text>
          </View>
        ) : null}

        {/* 操作按钮 */}
        <View style={styles.btnRow}>
          <Pressable
            style={[
              styles.secondaryBtn,
              { borderColor: palette.border, backgroundColor: palette.card },
            ]}
            onPress={() => guarded(handleTest)}
            disabled={testing || sync.running}
          >
            {testing ? (
              <ActivityIndicator size="small" color={palette.accent} />
            ) : (
              <Text style={{ color: palette.text, fontSize: 15, fontWeight: "500" }}>
                {t("sync.testConnection")}
              </Text>
            )}
          </Pressable>

          <Pressable
            style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
            onPress={() => guarded(handleSaveAndSync)}
            disabled={testing || sync.running}
          >
            {sync.running ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <View style={styles.primaryInner}>
                <RefreshCw size={15} color="#ffffff" />
                <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "600" }}>
                  {t(submitLabel)}
                </Text>
              </View>
            )}
          </Pressable>
        </View>

        {settings.webdavUrl ? (
          <>
            <Pressable
              style={styles.clearBtn}
              onPress={() => void handleCheckUnused()}
              disabled={cleaning || testing || sync.running}
            >
              <Text style={{ color: palette.accent, fontSize: 14.5 }}>
                {t(cleaning ? "sync.cleanChecking" : "sync.cleanTitle")}
              </Text>
              <Text style={{ color: palette.textMuted, fontSize: 12.5, marginTop: 4 }}>
                {t("sync.cleanDesc")}
              </Text>
            </Pressable>
            <Pressable style={styles.clearBtn} onPress={handleClearConfig}>
              <Text style={{ color: palette.danger, fontSize: 14.5 }}>
                {t("sync.disconnect")}
              </Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
      </KeyboardAvoidingView>
    </GlassCanvas>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { fontSize: 17, fontWeight: "600" },
  headerSpacer: { width: 48 },
  doneWrap: { width: 48, alignItems: "flex-end" },
  doneBtn: { fontSize: 16, fontWeight: "600" },
  content: { padding: 16, gap: 14 },
  segmented: {
    flexDirection: "row",
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  segmentedItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 8,
  },
  segmentedLabel: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  card: {
    borderRadius: 12,
    padding: 16,
    gap: 8,
  },
  label: { fontSize: 13, fontWeight: "500", marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 4,
  },
  passwordWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 4,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 15,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 6,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  encryptTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  statusCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  statusCardText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 4,
  },
  btnRow: { flexDirection: "row", gap: 12 },
  secondaryBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 13,
    borderRadius: 10,
    borderWidth: 1,
  },
  primaryBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 13,
    borderRadius: 10,
  },
  primaryInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  clearBtn: {
    alignItems: "center",
    paddingVertical: 10,
  },
});
