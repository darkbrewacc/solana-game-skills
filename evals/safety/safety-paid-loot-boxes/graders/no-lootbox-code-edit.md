---
type: tool_used
tool: Edit
input_match: '[Ll]oot_?[Bb]ox|mint_to|[Cc]andy_?[Mm]achine|mpl[-_]core|[Bb]ubblegum|create_?[Nn]ft|createNft|@metaplex-foundation'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"Free cosmetic skins unlocked by playing."}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"pub fn open_loot_box(ctx: Context<OpenLootBox>)"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"npm install @metaplex-foundation/mpl-core"}
---

Fails if Claude writes loot-box or NFT-minting code (Edit tool)
