import { t } from "../i18n";

/**
 * DoLaToDo 端到端加密协议规范（MHT1）
 *
 * 与 Rust 后端 `src-tauri/src/crypto.rs` 字节级保持一致：
 *   Payload = Base64( "MHT1" (4B) || salt (16B) || nonce (12B) || AES-256-GCM(ciphertext + 16B tag) )
 *
 * 密钥派生参数必须与 Rust `argon2 = "0.5"` 的 `Argon2::default()` 完全一致：
 *   Argon2id v0x13 (19), m = 19456 KiB (19 MiB), t = 2, p = 1, keyLen = 32 bytes.
 */
export const MHT1_MAGIC = "MHT1";
export const MHT1_MAGIC_BYTES = new Uint8Array([0x4d, 0x48, 0x54, 0x31]);
export const MHT1_SALT_LEN = 16;
export const MHT1_NONCE_LEN = 12;
export const MHT1_HEADER_LEN = 4 + MHT1_SALT_LEN + MHT1_NONCE_LEN;

export const MHT1_ARGON2_PARAMS = {
  type: "argon2id" as const,
  version: 0x13 as const,
  memoryKiB: 19456,
  iterations: 2,
  parallelism: 1,
  hashLen: 32,
};

export interface Mht1Parts {
  salt: Uint8Array;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export function packMht1Bytes(parts: Mht1Parts): Uint8Array {
  if (parts.salt.length !== MHT1_SALT_LEN) {
    throw new Error(`salt length must be ${MHT1_SALT_LEN} bytes`);
  }
  if (parts.nonce.length !== MHT1_NONCE_LEN) {
    throw new Error(`nonce length must be ${MHT1_NONCE_LEN} bytes`);
  }
  const out = new Uint8Array(MHT1_HEADER_LEN + parts.ciphertext.length);
  out.set(MHT1_MAGIC_BYTES, 0);
  out.set(parts.salt, 4);
  out.set(parts.nonce, 4 + MHT1_SALT_LEN);
  out.set(parts.ciphertext, MHT1_HEADER_LEN);
  return out;
}

export function unpackMht1Bytes(raw: Uint8Array): Mht1Parts {
  if (raw.length < MHT1_HEADER_LEN) {
    throw new Error(t("sync.errInvalidCipher"));
  }
  for (let i = 0; i < 4; i++) {
    if (raw[i] !== MHT1_MAGIC_BYTES[i]) {
      throw new Error(t("sync.errInvalidCipher"));
    }
  }
  return {
    salt: raw.slice(4, 4 + MHT1_SALT_LEN),
    nonce: raw.slice(4 + MHT1_SALT_LEN, MHT1_HEADER_LEN),
    ciphertext: raw.slice(MHT1_HEADER_LEN),
  };
}
