// Written by scripts/codegen.mjs from the program IDL. Do not edit by hand: change the
// program's #[msg] texts, rebuild it, and run `npm run codegen`.
//
// Codama's errors file hides its messages in production builds; this table is always there,
// so players always get the plain-English reason a move was refused.

export const TURN_DUEL_ERROR_MESSAGES: Readonly<Record<number, { readonly name: string; readonly message: string }>> = {
  6000: { name: "NotYourTurn", message: "It's not your turn." },
  6001: { name: "CellTaken", message: "That square is already taken." },
  6002: { name: "OffBoard", message: "That square is off the board." },
  6003: { name: "TurnExpired", message: "Your turn timer ran out. The other player can claim the win." },
  6004: { name: "NotWaiting", message: "This match isn't waiting for a player." },
  6005: { name: "OwnMatch", message: "You can't join your own match." },
  6006: { name: "DeadlineNotReached", message: "The timer hasn't run out yet." },
  6007: { name: "BadReveal", message: "That secret doesn't match your commitment." },
  6008: { name: "AlreadyRevealed", message: "You already revealed your secret." },
  6009: { name: "CommitmentRequired", message: "This match uses a coin flip, so you need to send a commitment." },
  6010: { name: "CommitmentNotAllowed", message: "This match doesn't use a coin flip, so leave the commitment out." },
  6011: { name: "BadSettings", message: "Those board settings are out of range." },
  6012: { name: "Paused", message: "New matches are paused." },
  6013: { name: "MatchNotOver", message: "This match isn't finished yet." },
  6014: { name: "NotAPlayer", message: "You're not a player in this match." },
  6015: { name: "BadSlug", message: "The game's short name (slug) must be 1 to 32 bytes long." },
  6016: { name: "BadTimer", message: "Turn and reveal timers must be 15 to 3,600 seconds." },
  6017: { name: "NotAuthority", message: "Only the game's owner can change its settings." },
  6018: { name: "NotCreator", message: "Only the player who created this match can cancel it." },
  6019: { name: "MatchNotActive", message: "This match isn't being played right now." },
  6020: { name: "NotRevealing", message: "This match isn't waiting for secrets." },
  6021: { name: "RevealExpired", message: "The time to reveal your secret ran out." },
};
