import type { PlatformAdapter } from "@dolatodo/core";
import { api } from "./api";
import { playCompletionChime, playStepCompletionChime } from "../utils/sound";

export const tauriAdapter: PlatformAdapter = {
  loadDb: () => api.loadDb(),
  saveDb: (db) => api.saveDb(db),
  exportData: (path, content) => api.exportData(path, content),
  importData: (path) => api.importData(path),

  attachmentAdd: (srcPath) => api.attachmentAdd(srcPath),
  attachmentRead: (relPath) => api.attachmentRead(relPath),
  attachmentSave: (relPath, base64) => api.attachmentSave(relPath, base64),
  attachmentExists: (relPath) => api.attachmentExists(relPath),
  attachmentDelete: (relPath) => api.attachmentDelete(relPath),
  attachmentList: () => api.attachmentList(),
  attachmentReveal: (relPath) => api.attachmentReveal(relPath),

  secretSet: (key, value) => api.secretSet(key, value),
  secretGet: (key) => api.secretGet(key),
  secretDelete: (key) => api.secretDelete(key),

  cryptoEncrypt: (passphrase, plaintext) => api.cryptoEncrypt(passphrase, plaintext),
  cryptoDecrypt: (passphrase, payload) => api.cryptoDecrypt(passphrase, payload),

  webdavTest: (url, username, password) => api.webdavTest(url, username, password),
  webdavDownload: (url, username, password, ifNoneMatch) =>
    api.webdavDownload(url, username, password, ifNoneMatch),
  webdavUpload: (url, username, password, body, ifMatch, ifNoneMatch) =>
    api.webdavUpload(url, username, password, body, ifMatch, ifNoneMatch),
  webdavMkcol: (url, username, password) => api.webdavMkcol(url, username, password),
  webdavUploadBinary: (url, username, password, base64, passphrase) =>
    api.webdavUploadBinary(url, username, password, base64, passphrase),
  webdavDownloadBinary: (url, username, password, passphrases) =>
    api.webdavDownloadBinary(url, username, password, passphrases),
  webdavPropfind: (url, username, password) => api.webdavPropfind(url, username, password),
  webdavDelete: (url, username, password) => api.webdavDelete(url, username, password),

  kvGet: (key) =>
    typeof localStorage !== "undefined" ? localStorage.getItem(key) : null,
  kvSet: (key, value) => {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  },
  kvGetSync: (key) =>
    typeof localStorage !== "undefined" ? localStorage.getItem(key) : null,

  playCompletionSound: () => playCompletionChime(),
  playStepCompletionSound: () => playStepCompletionChime(),
};
