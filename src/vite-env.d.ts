/// <reference types="vite/client" />

/**
 * How Rarity and Rank are worked out: a hash of the code they depend on (set by vite.config.ts, see
 * scripts/source-version.mjs). Results saved in the browser under another version aren't reused.
 */
declare const __RATING_VERSION__: string;
/** How the energy solver's results are worked out, as {@link __RATING_VERSION__} for Rarity and Rank. */
declare const __ENERGY_VERSION__: string;

interface ImportMetaEnv {
	/** OAuth client ID for Google Drive sync; see README. */
	readonly VITE_GOOGLE_CLIENT_ID?: string;
}
