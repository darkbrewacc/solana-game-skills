// Local mode: the test chain on this computer (npm run chain). The page learns where it is from
// public/chain.local.json, and each browser origin gets its own burner that funds itself from the
// local chain, so http://localhost:<port> and http://127.0.0.1:<port> are two players.

import type { GameConfig } from '../config/game-config';
import { connectFromChainFile, defaultBurnerStorage, explainFailure, loadChainFile } from '../kernel';
import { ChainSession, type PageLocation } from './chain-session';

export function createLocalSession(input: { config: GameConfig; base: string; location: PageLocation; initialMatch: string | null }): ChainSession {
  return new ChainSession({
    mode: 'local',
    config: input.config,
    storage: defaultBurnerStorage(),
    location: input.location,
    initialMatch: input.initialMatch,
    visible: () => document.visibilityState !== 'hidden',
    connect: async () => {
      const check = await loadChainFile('local', input.base);
      if (!check) return { ok: false, reason: "The local chain isn't running yet. Start it with npm run chain, then reload this page." };
      if (!check.ok) return { ok: false, reason: check.reason };
      try {
        const game = await connectFromChainFile(check.file, 'local');
        return { ok: true, chain: game.chain, configAddress: game.config, settings: game.settings, fundingRpc: game.chain.rpc };
      } catch (err) {
        return { ok: false, reason: explainFailure(err).message };
      }
    },
  });
}
