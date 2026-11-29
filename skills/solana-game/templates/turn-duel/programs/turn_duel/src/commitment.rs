//! The coin-flip commitment. Each player picks a random 32-byte secret, sends only
//! `commitment(secret, match, player)` when creating or joining, and reveals the secret later.
//!
//! The hash covers the match address and the player's address, so a revealed secret cannot be
//! replayed in another match, and the opponent cannot copy your commitment and reveal your
//! secret as their own. The TypeScript kernel computes the same hash (see
//! `tests/vectors/commitment.json`).

use solana_sha256_hasher::hashv;

/// `sha256(secret || match_address || player_address)`.
pub fn commitment(secret: &[u8; 32], match_address: &[u8; 32], player_address: &[u8; 32]) -> [u8; 32] {
    hashv(&[secret, match_address, player_address]).to_bytes()
}

#[cfg(test)]
mod tests {
    use {super::*, crate::rules, serde_json::Value};

    const VECTORS: &str = include_str!("../../../tests/vectors/commitment.json");

    fn hex32(value: &Value) -> [u8; 32] {
        let text = value.as_str().expect("hex string");
        assert_eq!(text.len(), 64, "32 bytes of hex");
        let mut out = [0u8; 32];
        for (i, byte) in out.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).expect("hex digit");
        }
        out
    }

    #[test]
    fn every_commitment_vector_passes() {
        let doc: Value = serde_json::from_str(VECTORS).expect("tests/vectors/commitment.json is not valid JSON");
        let cases = doc["commitments"].as_array().expect("commitments list");
        assert!(cases.len() >= 3);
        for case in cases {
            let name = case["name"].as_str().unwrap_or("?");
            let got = commitment(&hex32(&case["secretHex"]), &hex32(&case["matchHex"]), &hex32(&case["playerHex"]));
            assert_eq!(got, hex32(&case["commitmentHex"]), "commitment vector {name}");
            // The base58 address strings are what the TypeScript side reads.
            let match_address = anchor_lang::prelude::Pubkey::new_from_array(hex32(&case["matchHex"]));
            assert_eq!(match_address.to_string(), case["matchAddress"].as_str().unwrap(), "{name}: matchAddress");
            let player_address = anchor_lang::prelude::Pubkey::new_from_array(hex32(&case["playerHex"]));
            assert_eq!(player_address.to_string(), case["playerAddress"].as_str().unwrap(), "{name}: playerAddress");
        }
    }

    #[test]
    fn every_first_mover_vector_passes() {
        let doc: Value = serde_json::from_str(VECTORS).unwrap();
        for case in doc["firstMover"].as_array().expect("firstMover list") {
            let mut secret_x = [0u8; 32];
            let mut secret_o = [0u8; 32];
            secret_x[0] = case["secretX0"].as_u64().unwrap() as u8;
            secret_o[0] = case["secretO0"].as_u64().unwrap() as u8;
            let expected = if case["first"] == "X" { rules::X } else { rules::O };
            assert_eq!(rules::first_mover(&secret_x, &secret_o), expected, "first mover for {case}");
        }
    }

    #[test]
    fn the_match_and_the_player_change_the_commitment() {
        let secret = [7u8; 32];
        let base = commitment(&secret, &[1; 32], &[2; 32]);
        assert_ne!(base, commitment(&secret, &[3; 32], &[2; 32]), "another match");
        assert_ne!(base, commitment(&secret, &[1; 32], &[3; 32]), "another player");
        assert_ne!(base, commitment(&[8; 32], &[1; 32], &[2; 32]), "another secret");
    }
}
