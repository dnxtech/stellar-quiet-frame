/** Everything read from public Testnet: Horizon for ledgers, RPC for the rest. */

import {
  Address,
  nativeToScVal,
  rpc,
  scValToNative,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { HORIZON_URL, NETWORK_PASSPHRASE, RPC_URL } from "../core/config.ts";
import { toUpdate } from "../core/events.ts";
import { parseHeader } from "../core/parse.ts";
import type { Header, Interval, Update } from "../core/types.ts";

/** RPC returns at most this many events per page. */
const PAGE = 1000;
/** A contract this busy is beyond what a frame strip can show. */
const MAX_PAGES = 5;
/** `getLedgerEntries` accepts at most this many keys. */
const BATCH = 100;

export interface Events {
  updates: Update[];
  /** Ledgers for which the list is complete, or null if none are. */
  covered: Interval | null;
  problems: string[];
}

export interface KnownTransaction {
  hash: string;
  ledger: number;
  successful: boolean;
  contract: string;
  method: string;
  /** Set when the call was a beacon `beat`. */
  publisher?: string;
}

/** What the app needs from the network, so that tests can stand in for it. */
export interface Network {
  latestLedger(): Promise<number>;
  header(sequence: number): Promise<Header>;
  events(contract: string, interval: Interval): Promise<Events>;
  wasmHash(contract: string): Promise<string | null>;
  beaconUpdates(contract: string, publisher: string, interval: Interval): Promise<Events>;
  latestEventLedger(contract: string): Promise<number | null>;
  transaction(hash: string): Promise<KnownTransaction>;
}

export class Testnet implements Network {
  private readonly rpc = new rpc.Server(RPC_URL);

  async latestLedger(): Promise<number> {
    return (await this.rpc.getLatestLedger()).sequence;
  }

  private async horizon(path: string): Promise<Record<string, unknown>> {
    const response = await fetch(HORIZON_URL + path, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  async header(sequence: number): Promise<Header> {
    const ledger = await this.horizon(`/ledgers/${sequence}`);
    const header = parseHeader({
      sequence: ledger.sequence,
      hash: ledger.hash,
      closedAt: ledger.closed_at,
      successful: ledger.successful_transaction_count,
      failed: ledger.failed_transaction_count,
    });
    if (header.sequence !== sequence) throw new Error("Horizon sent another ledger");
    return header;
  }

  async events(contract: string, interval: Interval): Promise<Events> {
    const health = await this.rpc.getHealth();
    const first = Math.max(interval.first, health.oldestLedger);
    const last = Math.min(interval.last, health.latestLedger);
    if (first > last) {
      return {
        updates: [],
        covered: null,
        problems: [
          `RPC keeps events for ledgers ${health.oldestLedger} to ${health.latestLedger} only.`,
        ],
      };
    }
    const problems =
      first === interval.first && last === interval.last
        ? []
        : [`RPC events cover only ledgers ${first} to ${last} of this interval.`];

    const updates: Update[] = [];
    const filters: rpc.Api.EventFilter[] = [
      { type: "contract", contractIds: [contract] },
    ];
    let request: rpc.Api.GetEventsRequest = {
      startLedger: first,
      endLedger: last + 1,
      filters,
      limit: PAGE,
    };
    for (let page = 0; page < MAX_PAGES; page++) {
      const answer = await this.rpc.getEvents(request);
      for (const event of answer.events) {
        if (event.ledger > last) continue;
        updates.push(
          toUpdate({
            ledger: event.ledger,
            id: event.id,
            txHash: event.txHash,
            topic: event.topic,
            value: event.value,
          }),
        );
      }
      if (answer.events.length < PAGE) {
        return { updates, covered: { first, last }, problems };
      }
      request = { cursor: answer.cursor, filters, limit: PAGE };
    }
    return {
      updates: [],
      covered: null,
      problems: ["This contract publishes too much to list. Choose a shorter interval."],
    };
  }

  private async entry(key: xdr.LedgerKey) {
    return (await this.rpc.getLedgerEntries(key)).entries[0];
  }

  async wasmHash(contract: string): Promise<string | null> {
    const entry = await this.entry(
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: Address.fromString(contract).toScAddress(),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent,
        }),
      ),
    );
    if (!entry || entry.val.type !== "contractData") return null;
    const value = entry.val.value.val;
    if (value.type !== "scvContractInstance") return null;
    const executable = value.value.executable;
    return executable.type === "contractExecutableWasm"
      ? Array.from(executable.value.value, (b) => b.toString(16).padStart(2, "0")).join(
          "",
        )
      : null;
  }

  /**
   * Rebuilds a publisher's updates from the beacon's storage. Unlike events,
   * this stays readable for as long as the entries are kept alive.
   */
  async beaconUpdates(
    contract: string,
    publisher: string,
    interval: Interval,
  ): Promise<Events> {
    const address = Address.fromString(contract).toScAddress();
    const who = Address.fromString(publisher).toScVal();
    const key = (name: string, ...rest: xdr.ScVal[]) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: address,
          key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), who, ...rest]),
          durability: xdr.ContractDataDurability.persistent,
        }),
      );
    const dataOf = (data: xdr.LedgerEntryData) => {
      if (data.type !== "contractData") throw new Error("Unexpected ledger entry");
      return data.value;
    };

    const answer = await this.rpc.getLedgerEntries(key("Count"));
    const counter = answer.entries[0];
    const readAt = answer.latestLedger;
    const covered =
      interval.first > readAt
        ? null
        : { first: interval.first, last: Math.min(interval.last, readAt) };
    if (!counter) return { updates: [], covered, problems: [] };
    const count = Number(scValToNative(dataOf(counter.val).val));

    const updates: Update[] = [];
    // Newest first, until the entries are older than the interval.
    for (let top = count; top >= 1; top -= BATCH) {
      const numbers = Array.from(
        { length: Math.min(BATCH, top) },
        (_, index) => top - index,
      );
      const keys = numbers.map((n) => key("Update", nativeToScVal(n, { type: "u32" })));
      const { entries } = await this.rpc.getLedgerEntries(...keys);
      if (entries.length !== keys.length) {
        return {
          updates: [],
          covered: null,
          problems: ["Some of the beacon's stored updates have been archived."],
        };
      }
      let oldest = Infinity;
      for (const found of entries) {
        const data = dataOf(found.val);
        const [, , n] = scValToNative(data.key) as [string, string, number];
        const update = scValToNative(data.val) as { ledger: number; tone: number };
        oldest = Math.min(oldest, update.ledger);
        if (update.ledger >= interval.first && update.ledger <= interval.last) {
          updates.push({ ledger: update.ledger, publisher, n, tone: update.tone });
        }
      }
      if (oldest < interval.first) break;
    }
    updates.sort((a, b) => a.n! - b.n!);
    return { updates, covered, problems: [] };
  }

  /** The ledger of the contract's newest event that RPC still keeps. */
  async latestEventLedger(contract: string): Promise<number | null> {
    const { latestLedger, oldestLedger } = await this.rpc.getHealth();
    const span = 10_000;
    for (let end = latestLedger; end > oldestLedger; end -= span) {
      const interval = { first: Math.max(oldestLedger + 1, end - span + 1), last: end };
      const { updates, covered } = await this.events(contract, interval);
      // Too many to list means the contract is active right now.
      if (!covered) return end;
      const last = updates.at(-1);
      if (last) return last.ledger;
      if (latestLedger - end > 6 * span) break;
    }
    return null;
  }

  async transaction(hash: string): Promise<KnownTransaction> {
    const record = await this.horizon(`/transactions/${hash}`);
    const parsed = TransactionBuilder.fromXDR(
      String(record.envelope_xdr),
      NETWORK_PASSPHRASE,
    );
    const transaction = "innerTransaction" in parsed ? parsed.innerTransaction : parsed;
    for (const operation of transaction.operations) {
      if (operation.type !== "invokeHostFunction") continue;
      const call = operation.func;
      if (call.type !== "hostFunctionTypeInvokeContract") continue;
      const contract = Address.fromScAddress(call.value.contractAddress).toString();
      if (!StrKey.isValidContract(contract)) continue;
      const method = String(scValToNative(xdr.ScVal.scvSymbol(call.value.functionName)));
      const [first] = call.value.args;
      const publisher =
        method === "beat" && first ? String(scValToNative(first)) : undefined;
      return {
        hash,
        ledger: Number(record.ledger),
        successful: record.successful === true,
        contract,
        method,
        ...(publisher && StrKey.isValidEd25519PublicKey(publisher) ? { publisher } : {}),
      };
    }
    throw new Error("That transaction does not call a contract");
  }
}
