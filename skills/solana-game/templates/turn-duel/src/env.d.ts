/// <reference types="vite/client" />

// Build-time switches set in vite.config.ts. A build only contains the modes it is made for, so a
// practice build carries no chain or burner code at all (scan.mjs checks production bundles).

/** True when this build includes local mode (the dev server, and `vite build --mode local-chain`). */
declare const __MODE_LOCAL__: boolean;
/** True when this build includes devnet mode (the dev server, and `vite build --mode devnet`). */
declare const __MODE_DEVNET__: boolean;
/** The mode a visitor lands in when the address does not name one. */
declare const __DEFAULT_MODE__: 'practice' | 'local' | 'devnet';
