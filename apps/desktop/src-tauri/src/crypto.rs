use crate::{msg, run_blocking};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use rand::RngCore;
use std::sync::Mutex;

const MAGIC: &[u8; 4] = b"MHT1";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;

fn derive_key(passphrase: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(passphrase.as_bytes(), salt, &mut key)
        .map_err(|e| format!("{}: {e}", msg("密钥派生失败", "Key derivation failed")))?;
    Ok(key)
}

struct SessionKey {
    passphrase: String,
    salt: [u8; SALT_LEN],
    key: [u8; 32],
}

/// 本次运行中同一口令共用一个盐：手机解密一批附件时只需派生一次密钥。
/// 随机数每次都重新生成，所以同一密钥加密多个文件是安全的。
static SESSION_KEY: Mutex<Option<SessionKey>> = Mutex::new(None);

fn session_key(passphrase: &str) -> Result<([u8; SALT_LEN], [u8; 32]), String> {
    let mut slot = SESSION_KEY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(s) = slot.as_ref().filter(|s| s.passphrase == passphrase) {
        return Ok((s.salt, s.key));
    }
    let mut salt = [0u8; SALT_LEN];
    rand::thread_rng().fill_bytes(&mut salt);
    let key = derive_key(passphrase, &salt)?;
    *slot = Some(SessionKey {
        passphrase: passphrase.to_string(),
        salt,
        key,
    });
    Ok((salt, key))
}

fn seal(
    key: &[u8; 32],
    salt: &[u8; SALT_LEN],
    nonce: &[u8; NONCE_LEN],
    plaintext: &[u8],
) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(nonce), plaintext)
        .map_err(|e| format!("{}: {e}", msg("加密失败", "Encryption failed")))?;

    let mut out = Vec::with_capacity(4 + SALT_LEN + NONCE_LEN + ciphertext.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(salt);
    out.extend_from_slice(nonce);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

pub fn is_encrypted(raw: &[u8]) -> bool {
    raw.len() >= 4 + SALT_LEN + NONCE_LEN && &raw[..4] == MAGIC
}

pub fn encrypt_bytes(passphrase: &str, plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let (salt, key) = session_key(passphrase)?;
    let mut nonce = [0u8; NONCE_LEN];
    rand::thread_rng().fill_bytes(&mut nonce);
    seal(&key, &salt, &nonce, plaintext)
}

pub fn decrypt_bytes(passphrase: &str, raw: &[u8]) -> Result<Vec<u8>, String> {
    if !is_encrypted(raw) {
        return Err(msg(
            "不是 DoLaToDo 的加密数据",
            "Not valid DoLaToDo encrypted data",
        )
        .into());
    }
    let salt = &raw[4..4 + SALT_LEN];
    let nonce = &raw[4 + SALT_LEN..4 + SALT_LEN + NONCE_LEN];
    let key = derive_key(passphrase, salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    cipher
        .decrypt(Nonce::from_slice(nonce), &raw[4 + SALT_LEN + NONCE_LEN..])
        .map_err(|_| {
            msg(
                "口令不正确或数据已损坏",
                "Incorrect passphrase or corrupted data",
            )
            .to_string()
        })
}

#[tauri::command]
pub async fn crypto_encrypt(passphrase: String, plaintext: String) -> Result<String, String> {
    run_blocking(move || encrypt(passphrase, plaintext)).await
}

#[tauri::command]
pub async fn crypto_decrypt(passphrase: String, payload: String) -> Result<String, String> {
    run_blocking(move || decrypt(passphrase, payload)).await
}

fn encrypt(passphrase: String, plaintext: String) -> Result<String, String> {
    encrypt_bytes(&passphrase, plaintext.as_bytes()).map(|raw| STANDARD.encode(raw))
}

fn decrypt(passphrase: String, payload: String) -> Result<String, String> {
    let raw = STANDARD
        .decode(payload.trim())
        .map_err(|e| format!("{}: {e}", msg("密文格式错误", "Invalid ciphertext format")))?;
    String::from_utf8(decrypt_bytes(&passphrase, &raw)?).map_err(|e| {
        format!(
            "{}: {e}",
            msg("解密结果不是文本", "Decrypted payload is not valid UTF-8")
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct GoldenVector {
        passphrase: String,
        plaintext: String,
        salt_hex: String,
        nonce_hex: String,
        derived_key_hex: String,
        ciphertext_hex: String,
        payload_base64: String,
    }

    fn decode_hex(s: &str) -> Vec<u8> {
        assert_eq!(s.len() % 2, 0, "hex string must have even length");
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("valid hex byte"))
            .collect()
    }

    fn encode_hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn round_trip_encrypt_and_decrypt_utf8_payload() {
        let plaintext = r#"{"tasks":[{"title":"买牛奶 🥛","done":false}]}"#.to_string();
        let passphrase = "correct-horse-battery-staple".to_string();

        let encrypted = encrypt(passphrase.clone(), plaintext.clone()).expect("encrypt");
        assert_ne!(encrypted, plaintext);

        // Encrypting the same plaintext twice produces different ciphertexts (fresh nonce)
        let encrypted2 = encrypt(passphrase.clone(), plaintext.clone()).expect("encrypt2");
        assert_ne!(encrypted, encrypted2);

        let decrypted = decrypt(passphrase, encrypted).expect("decrypt");
        assert_eq!(decrypted, plaintext);
    }

    #[test]
    fn decrypt_rejects_wrong_passphrase_and_tampered_ciphertext() {
        let encrypted = encrypt("right-pass".into(), "secret body".into()).unwrap();

        assert!(decrypt("wrong-pass".into(), encrypted.clone()).is_err());

        // Flip a byte inside the ciphertext/tag region
        let mut raw = STANDARD.decode(&encrypted).unwrap();
        let last = raw.len() - 1;
        raw[last] ^= 0xff;
        let tampered = STANDARD.encode(raw);
        assert!(decrypt("right-pass".into(), tampered).is_err());
    }

    #[test]
    fn decrypt_rejects_invalid_base64_short_payload_and_bad_magic() {
        assert!(decrypt("pass".into(), "!!!not-base64!!!".into()).is_err());

        let short = STANDARD.encode(b"MHT1short");
        assert!(decrypt("pass".into(), short).is_err());

        let mut bad_magic = vec![0u8; 4 + SALT_LEN + NONCE_LEN + 16];
        bad_magic[..4].copy_from_slice(b"MHT2");
        assert!(decrypt("pass".into(), STANDARD.encode(bad_magic)).is_err());
    }

    #[test]
    fn binary_files_share_the_salt_but_never_the_nonce() {
        let data = [0u8, 159, 146, 150, 255];
        let a = encrypt_bytes("file-pass", &data).unwrap();
        let b = encrypt_bytes("file-pass", &data).unwrap();
        assert!(is_encrypted(&a));
        assert_ne!(
            a[4 + SALT_LEN..4 + SALT_LEN + NONCE_LEN],
            b[4 + SALT_LEN..4 + SALT_LEN + NONCE_LEN]
        );
        assert_eq!(decrypt_bytes("file-pass", &a).unwrap(), data);
        assert!(decrypt_bytes("other", &a).is_err());
        assert!(!is_encrypted(b"MHT1 plain"));
    }

    #[test]
    fn matches_shared_mht1_golden_vector() {
        let fixture: GoldenVector = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/mht1-golden-vector.json"
        ))
        .expect("parse mht1-golden-vector.json");

        let salt: [u8; SALT_LEN] = decode_hex(&fixture.salt_hex)
            .try_into()
            .expect("16-byte salt");
        let nonce: [u8; NONCE_LEN] = decode_hex(&fixture.nonce_hex)
            .try_into()
            .expect("12-byte nonce");

        let key = derive_key(&fixture.passphrase, &salt).expect("derive key");
        let payload = STANDARD.encode(
            seal(&key, &salt, &nonce, fixture.plaintext.as_bytes()).expect("deterministic encrypt"),
        );
        let raw = STANDARD.decode(&payload).expect("decode payload");
        let ciphertext_hex = encode_hex(&raw[4 + SALT_LEN + NONCE_LEN..]);

        assert_eq!(encode_hex(&key), fixture.derived_key_hex);
        assert_eq!(ciphertext_hex, fixture.ciphertext_hex);
        assert_eq!(payload, fixture.payload_base64);

        let decrypted =
            decrypt(fixture.passphrase, fixture.payload_base64).expect("decrypt golden");
        assert_eq!(decrypted, fixture.plaintext);
    }
}
