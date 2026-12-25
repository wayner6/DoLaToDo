import { argon2idAsync } from "@noble/hashes/argon2.js";
import { gcm } from "@noble/ciphers/aes.js";
import {
  MHT1_ARGON2_PARAMS,
  MHT1_NONCE_LEN,
  MHT1_SALT_LEN,
  packMht1Bytes,
  t,
  unpackMht1Bytes,
} from "@dolatodo/core";

export interface NativeMht1Engine {
  randomBytes(length: number): Promise<Uint8Array>;
  argon2id(
    passphrase: string,
    salt: Uint8Array,
    params: typeof MHT1_ARGON2_PARAMS,
  ): Promise<Uint8Array>;
  aes256GcmEncrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
  ): Promise<Uint8Array>;
  aes256GcmDecrypt(
    key: Uint8Array,
    nonce: Uint8Array,
    ciphertext: Uint8Array,
  ): Promise<Uint8Array>;
}

function secureRandomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(out);
    return out;
  }
  throw new Error("Secure random generator (crypto.getRandomValues) is unavailable.");
}

const DEFAULT_MHT1_ENGINE: NativeMht1Engine = {
  randomBytes: async (length) => secureRandomBytes(length),
  argon2id: async (passphrase, salt, params) =>
    argon2idAsync(utf8ToBytes(passphrase), salt, {
      m: params.memoryKiB,
      t: params.iterations,
      p: params.parallelism,
      dkLen: params.hashLen,
    }),
  aes256GcmEncrypt: async (key, nonce, plaintext) =>
    gcm(key, nonce).encrypt(plaintext),
  aes256GcmDecrypt: async (key, nonce, ciphertext) => {
    try {
      return gcm(key, nonce).decrypt(ciphertext);
    } catch {
      throw new Error(t("sync.errInvalidDecrypted"));
    }
  },
};

let registeredEngine: NativeMht1Engine = DEFAULT_MHT1_ENGINE;

/** 注册自定义/原生 Argon2id + AES-256-GCM 引擎（默认已内置与桌面端互通的纯 TS 引擎） */
export function registerNativeMht1Engine(engine: NativeMht1Engine): void {
  registeredEngine = engine;
}

const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    out += BASE64_CHARS[(triple >> 18) & 63];
    out += BASE64_CHARS[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triple >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? BASE64_CHARS[triple & 63] : "=";
  }
  return out;
}

export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const outLen = Math.floor((clean.length * 3) / 4) - padding;
  const out = new Uint8Array(outLen);
  let pos = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const v0 = BASE64_CHARS.indexOf(clean[i] ?? "A");
    const v1 = BASE64_CHARS.indexOf(clean[i + 1] ?? "A");
    const v2 = clean[i + 2] === "=" ? 0 : BASE64_CHARS.indexOf(clean[i + 2] ?? "A");
    const v3 = clean[i + 3] === "=" ? 0 : BASE64_CHARS.indexOf(clean[i + 3] ?? "A");
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (pos < outLen) out[pos++] = (triple >> 16) & 255;
    if (pos < outLen) out[pos++] = (triple >> 8) & 255;
    if (pos < outLen) out[pos++] = triple & 255;
  }
  return out;
}

export function utf8ToBytes(text: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text);
  }
  const encoded = unescape(encodeURIComponent(text));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i++) out[i] = encoded.charCodeAt(i);
  return out;
}

export function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder().decode(bytes);
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return decodeURIComponent(escape(bin));
}

export async function mobileCryptoEncrypt(
  passphrase: string,
  plaintext: string,
): Promise<string> {
  if (!registeredEngine) {
    throw new Error(t("sync.errMobileCryptoNotReady"));
  }
  const salt = await registeredEngine.randomBytes(MHT1_SALT_LEN);
  const nonce = await registeredEngine.randomBytes(MHT1_NONCE_LEN);
  const key = await registeredEngine.argon2id(passphrase, salt, MHT1_ARGON2_PARAMS);
  const ciphertext = await registeredEngine.aes256GcmEncrypt(
    key,
    nonce,
    utf8ToBytes(plaintext),
  );
  return bytesToBase64(packMht1Bytes({ salt, nonce, ciphertext }));
}

export async function mobileCryptoDecrypt(
  passphrase: string,
  payload: string,
): Promise<string> {
  if (!registeredEngine) {
    throw new Error(t("sync.errMobileCryptoNotReady"));
  }
  const { salt, nonce, ciphertext } = unpackMht1Bytes(base64ToBytes(payload.trim()));
  const key = await registeredEngine.argon2id(passphrase, salt, MHT1_ARGON2_PARAMS);
  const plaintext = await registeredEngine.aes256GcmDecrypt(key, nonce, ciphertext);
  return bytesToUtf8(plaintext);
}
