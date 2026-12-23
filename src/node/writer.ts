/** Signing and sending, for the command-line scripts only. The web app never signs. */

import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  Operation,
  rpc,
  StrKey,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import { FRIENDBOT_URL, NETWORK_PASSPHRASE, RPC_URL } from "../core/config.ts";

export const server = new rpc.Server(RPC_URL);

/**
 * A funded Testnet key. With QUIET_FRAME_KEY_FILE set, the key is kept in that
 * file (mode 600) and reused; otherwise it is thrown away when the script ends.
 */
export async function testnetKey(): Promise<Keypair> {
  const file = process.env.QUIET_FRAME_KEY_FILE;
  let key: Keypair;
  if (file && existsSync(file)) {
    key = Keypair.fromSecret(readFileSync(file, "utf8").trim());
  } else {
    key = Keypair.random();
    if (file) {
      writeFileSync(file, `${key.secret()}\n`, { mode: 0o600 });
      chmodSync(file, 0o600);
    }
  }
  try {
    await server.getAccount(key.publicKey());
  } catch {
    const response = await fetch(`${FRIENDBOT_URL}?addr=${key.publicKey()}`);
    if (!response.ok) throw new Error(`Friendbot refused (${response.status})`);
  }
  return key;
}

export interface Sent {
  hash: string;
  ledger: number;
  returnValue: xdr.ScVal | undefined;
}

export async function send(signer: Keypair, operation: xdr.Operation): Promise<Sent> {
  const account = await server.getAccount(signer.publicKey());
  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(180)
    .build();
  const prepared = await server.prepareTransaction(transaction);
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new Error(`The network did not accept the transaction (${sent.status})`);
  }
  const result = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (result.status !== "SUCCESS") {
    throw new Error(`Transaction ${sent.hash} ended as ${result.status}`);
  }
  return { hash: sent.hash, ledger: result.ledger, returnValue: result.returnValue };
}

export async function upload(signer: Keypair, wasm: Uint8Array) {
  const sent = await send(
    signer,
    Operation.uploadContractWasm({ wasm: Buffer.from(wasm) }),
  );
  if (sent.returnValue?.type !== "scvBytes") throw new Error("No Wasm hash returned");
  return { ...sent, wasmHash: Buffer.from(sent.returnValue.value.value) };
}

export async function create(signer: Keypair, wasmHash: Buffer) {
  const sent = await send(
    signer,
    Operation.createCustomContract({
      address: Address.fromString(signer.publicKey()),
      wasmHash: wasmHash as never,
    }),
  );
  const contractId = Address.fromScVal(sent.returnValue!).toString();
  if (!StrKey.isValidContract(contractId)) throw new Error("No contract created");
  return { ...sent, contractId };
}

export function beat(signer: Keypair, contractId: string, tone: number) {
  return send(
    signer,
    new Contract(contractId).call(
      "beat",
      Address.fromString(signer.publicKey()).toScVal(),
      nativeToScVal(tone, { type: "u32" }),
    ),
  );
}
