import { createCipheriv, createDecipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MHT1_ARGON2_PARAMS,
  MHT1_NONCE_LEN,
  MHT1_SALT_LEN,
  packMht1Bytes,
  unpackMht1Bytes,
} from "@dolatodo/core";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  mobileCryptoDecrypt,
  mobileCryptoEncrypt,
  mobileDecryptBytes,
  mobileEncryptBytes,
  registerNativeMht1Engine,
  utf8ToBytes,
} from "../apps/mobile/src/adapter/mobileCrypto";

interface GoldenVector {
  passphrase: string;
  plaintext: string;
  saltHex: string;
  nonceHex: string;
  derivedKeyHex: string;
  ciphertextHex: string;
  payloadBase64: string;
}

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const GOLDEN_PATH = join(REPO_ROOT, "tests", "fixtures", "mht1-golden-vector.json");
const GOLDEN = JSON.parse(readFileSync(GOLDEN_PATH, "utf8")) as GoldenVector;

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function nodeAes256GcmEncrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
): Uint8Array {
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const enc = cipher.update(plaintext);
  const final = cipher.final();
  const tag = cipher.getAuthTag();
  return Uint8Array.from(Buffer.concat([enc, final, tag]));
}

function nodeAes256GcmDecrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertextWithTag: Uint8Array,
): Uint8Array {
  const tagStart = ciphertextWithTag.length - 16;
  const ciphertext = ciphertextWithTag.subarray(0, tagStart);
  const tag = ciphertextWithTag.subarray(tagStart);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  const dec = decipher.update(ciphertext);
  const final = decipher.final();
  return Uint8Array.from(Buffer.concat([dec, final]));
}

describe("cross-platform MHT1 crypto golden vector", () => {
  it("packs and unpacks the exact Rust-generated MHT1 envelope via @dolatodo/core", () => {
    const salt = hexToBytes(GOLDEN.saltHex);
    const nonce = hexToBytes(GOLDEN.nonceHex);
    const key = hexToBytes(GOLDEN.derivedKeyHex);
    const expectedCiphertext = hexToBytes(GOLDEN.ciphertextHex);

    // Independent Node AES-256-GCM encryption must match Rust's ciphertext + auth tag byte-for-byte
    const encrypted = nodeAes256GcmEncrypt(key, nonce, utf8ToBytes(GOLDEN.plaintext));
    expect(bytesToHex(encrypted)).toBe(GOLDEN.ciphertextHex);

    // Core MHT1 envelope packing must match Rust's Base64 payload byte-for-byte
    const packed = packMht1Bytes({ salt, nonce, ciphertext: encrypted });
    expect(Buffer.from(packed).toString("base64")).toBe(GOLDEN.payloadBase64);

    // Unpacking Rust's payload must recover salt, nonce, ciphertext, and plaintext
    const unpacked = unpackMht1Bytes(Uint8Array.from(Buffer.from(GOLDEN.payloadBase64, "base64")));
    expect(bytesToHex(unpacked.salt)).toBe(GOLDEN.saltHex);
    expect(bytesToHex(unpacked.nonce)).toBe(GOLDEN.nonceHex);
    expect(bytesToHex(unpacked.ciphertext)).toBe(bytesToHex(expectedCiphertext));

    const decrypted = nodeAes256GcmDecrypt(key, unpacked.nonce, unpacked.ciphertext);
    expect(bytesToUtf8(decrypted)).toBe(GOLDEN.plaintext);
  });

  it("interoperates byte-for-byte with apps/mobile mobileCrypto helpers and engine contract", async () => {
    const salt = hexToBytes(GOLDEN.saltHex);
    const nonce = hexToBytes(GOLDEN.nonceHex);
    const key = hexToBytes(GOLDEN.derivedKeyHex);

    // Mobile base64 & UTF-8 codecs must match Node Buffer for non-ASCII payloads
    const rawFromPayload = base64ToBytes(GOLDEN.payloadBase64);
    expect(bytesToBase64(rawFromPayload)).toBe(GOLDEN.payloadBase64);
    expect(bytesToUtf8(utf8ToBytes(GOLDEN.plaintext))).toBe(GOLDEN.plaintext);

    // Wire a deterministic NativeMht1Engine that enforces exact MHT1 Argon2id params
    registerNativeMht1Engine({
      async randomBytes(length) {
        if (length === MHT1_SALT_LEN) return salt;
        if (length === MHT1_NONCE_LEN) return nonce;
        throw new Error(`unexpected randomBytes length ${length}`);
      },
      async argon2id(passphrase, passedSalt, params) {
        expect(params).toEqual(MHT1_ARGON2_PARAMS);
        expect(passphrase).toBe(GOLDEN.passphrase);
        expect(bytesToHex(passedSalt)).toBe(GOLDEN.saltHex);
        return key;
      },
      async aes256GcmEncrypt(k, n, plain) {
        return nodeAes256GcmEncrypt(k, n, plain);
      },
      async aes256GcmDecrypt(k, n, cipher) {
        return nodeAes256GcmDecrypt(k, n, cipher);
      },
    });

    const mobileEncrypted = await mobileCryptoEncrypt(GOLDEN.passphrase, GOLDEN.plaintext);
    expect(mobileEncrypted).toBe(GOLDEN.payloadBase64);

    const mobileDecrypted = await mobileCryptoDecrypt(GOLDEN.passphrase, GOLDEN.payloadBase64);
    expect(mobileDecrypted).toBe(GOLDEN.plaintext);

    // Tampered ciphertext must fail GCM authentication
    const tamperedBytes = base64ToBytes(GOLDEN.payloadBase64);
    tamperedBytes[tamperedBytes.length - 1] ^= 0xff;
    await expect(
      mobileCryptoDecrypt(GOLDEN.passphrase, bytesToBase64(tamperedBytes)),
    ).rejects.toThrow();
  });

  it("encrypts a batch of mobile attachments with one key derivation and a fresh nonce each", async () => {
    let derived = 0;
    let counter = 0;
    registerNativeMht1Engine({
      randomBytes: async (length) => new Uint8Array(length).fill(++counter),
      argon2id: async (passphrase, salt) => {
        derived += 1;
        return new Uint8Array(32).fill(passphrase.length + salt[0]);
      },
      aes256GcmEncrypt: async (k, n, plain) => nodeAes256GcmEncrypt(k, n, plain),
      aes256GcmDecrypt: async (k, n, cipher) => nodeAes256GcmDecrypt(k, n, cipher),
    });
    const file = Uint8Array.from([0, 255, 128, 7]);
    const sealed = [];
    for (let i = 0; i < 3; i++) sealed.push(await mobileEncryptBytes("pass", file));
    expect(new Set(sealed.map((x) => bytesToHex(unpackMht1Bytes(x).nonce))).size).toBe(3);
    for (const x of sealed) expect(await mobileDecryptBytes("pass", x)).toEqual(file);
    expect(derived).toBe(1);
    await expect(mobileDecryptBytes("wrong!", sealed[0])).rejects.toThrow();
    await mobileEncryptBytes("another", file);
    expect(derived).toBe(3);
  });
});
