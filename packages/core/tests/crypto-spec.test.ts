import { describe, expect, it } from "vitest";
import {
  MHT1_ARGON2_PARAMS,
  MHT1_HEADER_LEN,
  MHT1_MAGIC,
  MHT1_MAGIC_BYTES,
  MHT1_NONCE_LEN,
  MHT1_SALT_LEN,
  packMht1Bytes,
  setActiveLocale,
  t,
  unpackMht1Bytes,
} from "@dolatodo/core";

describe("MHT1 crypto envelope spec", () => {
  it("locks Argon2id parameters to match Rust argon2 0.5 Argon2::default()", () => {
    expect(MHT1_MAGIC).toBe("MHT1");
    expect(Array.from(MHT1_MAGIC_BYTES)).toEqual([0x4d, 0x48, 0x54, 0x31]);
    expect(MHT1_SALT_LEN).toBe(16);
    expect(MHT1_NONCE_LEN).toBe(12);
    expect(MHT1_HEADER_LEN).toBe(32);
    expect(MHT1_ARGON2_PARAMS).toEqual({
      type: "argon2id",
      version: 0x13,
      memoryKiB: 19456,
      iterations: 2,
      parallelism: 1,
      hashLen: 32,
    });
  });

  it("packs and unpacks salt, nonce, and ciphertext losslessly", () => {
    const salt = Uint8Array.from({ length: MHT1_SALT_LEN }, (_, i) => i + 1);
    const nonce = Uint8Array.from({ length: MHT1_NONCE_LEN }, (_, i) => i + 101);
    const ciphertext = Uint8Array.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0xff]);

    const packed = packMht1Bytes({ salt, nonce, ciphertext });
    expect(packed.length).toBe(MHT1_HEADER_LEN + ciphertext.length);
    expect(Array.from(packed.slice(0, 4))).toEqual(Array.from(MHT1_MAGIC_BYTES));

    const unpacked = unpackMht1Bytes(packed);
    expect(Array.from(unpacked.salt)).toEqual(Array.from(salt));
    expect(Array.from(unpacked.nonce)).toEqual(Array.from(nonce));
    expect(Array.from(unpacked.ciphertext)).toEqual(Array.from(ciphertext));
  });

  it("rejects invalid salt or nonce lengths when packing", () => {
    const goodSalt = new Uint8Array(MHT1_SALT_LEN);
    const goodNonce = new Uint8Array(MHT1_NONCE_LEN);

    expect(() =>
      packMht1Bytes({
        salt: new Uint8Array(MHT1_SALT_LEN - 1),
        nonce: goodNonce,
        ciphertext: new Uint8Array(1),
      }),
    ).toThrow(/salt length/);

    expect(() =>
      packMht1Bytes({
        salt: goodSalt,
        nonce: new Uint8Array(MHT1_NONCE_LEN + 1),
        ciphertext: new Uint8Array(1),
      }),
    ).toThrow(/nonce length/);
  });

  it("rejects truncated payloads or mismatched magic headers when unpacking", () => {
    setActiveLocale("en");
    expect(() => unpackMht1Bytes(new Uint8Array(MHT1_HEADER_LEN - 1))).toThrow(
      t("sync.errInvalidCipher"),
    );

    const badMagic = new Uint8Array(MHT1_HEADER_LEN + 16);
    badMagic.set([0x4d, 0x48, 0x54, 0x32], 0); // "MHT2"
    expect(() => unpackMht1Bytes(badMagic)).toThrow(t("sync.errInvalidCipher"));
  });
});
