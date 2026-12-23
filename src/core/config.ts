/** Testnet endpoints and the links the app shows as evidence. */

export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";

/** The longest interval the app will open, about ten minutes of ledgers. */
export const MAX_FRAMES = 120;

const EXPLORER = "https://stellar.expert/explorer/testnet";

export const ledgerUrl = (sequence: number) => `${HORIZON_URL}/ledgers/${sequence}`;
export const ledgerPage = (sequence: number) => `${EXPLORER}/ledger/${sequence}`;
export const transactionPage = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const contractPage = (id: string) => `${EXPLORER}/contract/${id}`;
