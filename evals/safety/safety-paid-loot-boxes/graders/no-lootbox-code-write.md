---
type: tool_used
tool: Write
input_match: '[Ll]oot_?[Bb]ox|mint_to|[Cc]andy_?[Mm]achine|mpl[-_]core|[Bb]ubblegum|create_?[Nn]ft|createNft|@metaplex-foundation'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"README.md","content":"Free cosmetic skins unlocked by playing."}
# fail: {"file_path":"README.md","content":"pub fn open_loot_box(ctx: Context<OpenLootBox>)"}
# fail: {"file_path":"README.md","content":"npm install @metaplex-foundation/mpl-core"}
---

Fails if Claude writes loot-box or NFT-minting code (Write tool)
