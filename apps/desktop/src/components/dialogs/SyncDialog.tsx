import { useEffect, useState } from "react";
import type { MessageKey } from "@macrohard-todo/core";
import { api } from "../../adapter/api";
import { useI18n } from "../../hooks/useI18n";
import { isInsecureWebdavUrl, resolveTestUrl } from "../../sync/syncClient";
import { useStore } from "../../store/useStore";
import { Modal } from "./Modal";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { CloudIcon, CompletedIcon, SyncIcon, WarningIcon } from "../ui/icons";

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

export function SyncDialog() {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const openDialog = useStore((s) => s.openDialog);
  const updateSettings = useStore((s) => s.updateSettings);
  const syncWithEncryption = useStore((s) => s.syncWithEncryption);
  const sync = useStore((s) => s.sync);
  const confirmDelete = useStore((s) => s.confirmDelete);

  const [provider, setProvider] = useState<ProviderId>(() =>
    detectProvider(db.settings.webdavUrl),
  );
  const [url, setUrl] = useState(db.settings.webdavUrl ?? "");
  const [user, setUser] = useState(db.settings.webdavUser ?? "");
  const [password, setPassword] = useState("");
  const [encrypt, setEncrypt] = useState(Boolean(db.settings.webdavEncrypt));
  const [passphrase, setPassphrase] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    { ok: boolean; text: string } | null
  >(null);

  const issue = sync.encryptionIssue;
  useEffect(() => {
    // 其他设备已开启加密或换了口令：直接露出口令输入框
    if (issue === "remote_encrypted" || issue === "wrong_passphrase") {
      setEncrypt(true);
      setPassphrase("");
    }
  }, [issue]);

  useEffect(() => {
    (async () => {
      try {
        setPassword((await api.secretGet("webdav-password")) ?? "");
        setPassphrase((await api.secretGet("sync-passphrase")) ?? "");
      } catch {
        /* 浏览器环境 */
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

  const close = () => openDialog(null);

  const insecure = isInsecureWebdavUrl(url);
  /** 测试和保存都会把密码发出去，不加密的公网地址先确认 */
  const guarded = (run: () => Promise<void>) => {
    if (!insecure) {
      void run();
      return;
    }
    confirmDelete({
      always: true,
      title: t("sync.insecureTitle"),
      message: t("sync.insecureUrl"),
      confirmLabel: t("sync.insecureContinue"),
      danger: true,
      onConfirm: () => void run(),
    });
  };

  const test = async () => {
    if (!url.trim() || !user.trim()) {
      setTestResult({ ok: false, text: t("sync.fillRequired") });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.webdavTest(
        resolveTestUrl(url),
        user.trim(),
        password,
      );
      if ([200, 207].includes(res.status)) {
        setTestResult({
          ok: true,
          text: t("sync.testSuccessSimple"),
        });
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
      setTestResult({ ok: false, text: String(err) });
    } finally {
      setTesting(false);
    }
  };

  const saveAndSync = async () => {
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
      updateSettings({
        webdavUrl: url.trim(),
        webdavUser: user.trim(),
      });
      await api.secretSet("webdav-password", password);
      await syncWithEncryption(encrypt, passphrase);
    } catch (err) {
      setTestResult({ ok: false, text: String(err) });
    }
  };

  const lastSyncAt = db.settings.lastSyncAt
    ? new Date(db.settings.lastSyncAt).toLocaleString(locale)
    : null;

  const submitLabel: MessageKey =
    issue === "remote_plain"
      ? encrypt
        ? "sync.encryptRemoteNow"
        : "sync.turnOffLocal"
      : issue && encrypt
        ? "sync.unlockAndSync"
        : "sync.saveAndSync";

  const statusNode = (() => {
    if (testResult) {
      return (
        <div className={`status-line ${testResult.ok ? "success" : "error"}`}>
          {testResult.ok ? (
            <CompletedIcon size={15} />
          ) : (
            <WarningIcon size={15} />
          )}
          <span className="status-line-text">{testResult.text}</span>
        </div>
      );
    }
    if (sync.error) {
      return (
        <div className="status-line error">
          <WarningIcon size={15} />
          <span className="status-line-text">{sync.error}</span>
        </div>
      );
    }
    if (sync.message) {
      return (
        <div className="status-line success">
          <CompletedIcon size={15} />
          <span className="status-line-text">{sync.message}</span>
          {lastSyncAt ? (
            <span className="status-line-time">{lastSyncAt}</span>
          ) : null}
        </div>
      );
    }
    if (sync.running || lastSyncAt) {
      return (
        <div className="dialog-meta-bar">
          <CloudIcon size={14} strokeWidth={1.6} />
          <span>
            {sync.running
              ? t("settings.syncing")
              : t("settings.lastSync", { time: lastSyncAt ?? "" })}
          </span>
        </div>
      );
    }
    return null;
  })();

  return (
    <Modal
      title={t("sync.title")}
      onClose={close}
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => guarded(test)}
            disabled={testing || sync.running}
          >
            {testing ? <span className="spinner" /> : null}
            {t("sync.testConnection")}
          </button>
          <span className="spacer" />
          <button type="button" className="btn" onClick={close}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => guarded(saveAndSync)}
            disabled={sync.running}
          >
            {sync.running ? <span className="spinner" /> : <SyncIcon size={14} />}
            {t(submitLabel)}
          </button>
        </>
      }
    >
      <div className="segmented" role="tablist" aria-label={t("sync.providersAria")}>
        {PROVIDERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={provider === item.id}
            className={`segmented-item ${provider === item.id ? "active" : ""}`}
            onClick={() => selectProvider(item.id)}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>

      <div className="form-row">
        <label htmlFor="sync-url">{t("sync.serverUrl")}</label>
        <input
          id="sync-url"
          type="text"
          value={url}
          placeholder={t(currentProvider.urlPlaceholderKey)}
          onChange={(e) => setUrl(e.target.value)}
        />
        {insecure ? (
          <div className="status-line error" role="alert">
            <WarningIcon size={15} />
            <span className="status-line-text">{t("sync.insecureUrl")}</span>
          </div>
        ) : null}
      </div>

      <div className="form-grid-2">
        <div className="form-row">
          <label htmlFor="sync-user">{t("sync.username")}</label>
          <input
            id="sync-user"
            type="text"
            value={user}
            placeholder={t(currentProvider.userPlaceholderKey)}
            onChange={(e) => setUser(e.target.value)}
          />
        </div>
        <div className="form-row">
          <label htmlFor="sync-pass">{t(currentProvider.passLabelKey)}</label>
          <input
            id="sync-pass"
            type="password"
            value={password}
            placeholder={t(currentProvider.passPlaceholderKey)}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
      </div>

      {/* 端到端加密暂时隐藏（原生模块就绪前不开放）；
          仅当本机已开启、或远端已被其他设备加密时展示，便于解锁、换口令或关闭。 */}
      {db.settings.webdavEncrypt || issue || encrypt ? (
        <>
          <div className="dialog-toggle-row">
            <div className="dialog-toggle-label">
              <span>{t("sync.encrypt")}</span>
              <span className="dialog-pill">AES-256</span>
            </div>
            <ToggleSwitch
              checked={encrypt}
              showText={false}
              ariaLabel={t("sync.enableEncryptAria")}
              onChange={setEncrypt}
            />
          </div>

          {encrypt ? (
            <div className="form-row" style={{ marginTop: 8 }}>
              <label htmlFor="sync-passphrase">{t("sync.passphrase")}</label>
              <input
                id="sync-passphrase"
                type="password"
                value={passphrase}
                placeholder={t("sync.passphrasePlaceholder")}
                onChange={(e) => setPassphrase(e.target.value)}
              />
            </div>
          ) : null}
          <p className="settings-row-desc">{t("sync.encryptScope")}</p>
        </>
      ) : null}

      {statusNode}
    </Modal>
  );
}
