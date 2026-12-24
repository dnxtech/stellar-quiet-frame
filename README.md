**Demo video (1:47, narrated)**

https://github.com/user-attachments/assets/54d67c30-dfe6-4a6d-9fba-f9e4ea7b0be4

[Download the MP4](docs/demo.mp4?raw=true)

# Quiet Frame

A blank frame is not a zero. Quiet Frame shows what a blank in a Stellar contract's
activity view can honestly claim, and on what evidence.

## The problem

A data artist animates a contract's activity, one frame per ledger. A blank beat
can mean two very different things: the contract did nothing, or the recorder that
fed the animation missed an update. Both draw the same black frame. Treating both
as zero hides a hole in the recording.

Why a recorder can have holes at all:

- Stellar RPC keeps contract events only for a limited window, by default about
  [7 days](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents).
  Anything longer-lived has to be
  [ingested and stored by the application](https://developers.stellar.org/docs/build/guides/events/ingest),
  so the recording is only as complete as that process was.
- Checking a pipeline for holes is a known chore. Galexie has a
  [`detect-gaps` command](https://developers.stellar.org/docs/data/indexers/build-your-own/galexie/admin_guide/running#detect-gaps-command)
  for missing ledgers in a data lake. It answers whether ledgers are absent, not
  whether one contract's blank ledger was really quiet.

We have not interviewed data artists and found no published request for this tool.
The need is argued from how the network behaves, not from demonstrated demand.

## What it does

Each frame of an interval gets one of these, after you press **Explain the blanks**:

| Frame says | It is claimed only when |
| --- | --- |
| Ledger closed · 0 transactions | the ledger header reports 0 successful and 0 failed transactions |
| Ledger closed · nothing from this contract (or publisher) | a complete second look lists no update there, and the header shows the ledger closed. "Publisher" when the capture follows only one |
| Quiet · no update number is skipped | the updates on both sides carry consecutive numbers |
| Missing from this capture | the second look holds an update the capture lacks ("deliberately omitted" if the capture declared that very update) |
| Cannot verify | anything else: no evidence, an unreadable source, or a disagreement |

You choose what the frames are judged against, and the screen always says which in
words:

- **The capture alone.** Usually the answer is "cannot verify". The demonstration
  contract numbers its updates, so here an unbroken run proves quiet, and a skipped
  number proves something is lost without saying in which blank.
- **The saved reference**, a dated file shipped with the demonstration.
- **A live lookup**, made now: ledger headers from Horizon, updates from RPC events
  and, for the beacon, from contract storage.

## Run it

Needs Node 22.12 or later.

```bash
npm ci --ignore-scripts && npm start
```

Open <http://localhost:4305>. No account, key or wallet. The demonstration works
from saved files; a live lookup needs the internet.

### A two-minute walk through

1. The demonstration capture opens with identical black blanks.
2. Press **Explain the blanks**. Ledger by ledger, the blanks split into "nothing
   from this publisher" and one "Missing from this capture · deliberately omitted".
   Click that frame for the neighbouring ledger headers and the lost transaction.
3. Choose **the capture alone**. The missing frame and its neighbours all turn to
   "Cannot verify": update #4 is gone, but the capture cannot say from where.
4. Choose **a live lookup now** to repeat step 2 against Testnet.
5. **Empty ledgers** shows five ledgers from just after a Testnet reset in which
   nothing at all happened.

## On Testnet

The repository's own contract, `contracts/beacon`, gives each publisher an unbroken
run of update numbers and keeps the ledger of every update in contract storage. The
demonstration capture is what a recorder received while these updates were being
published, with one discarded on purpose.

<!-- deployment:start -->

- Beacon contract: [`CA6SKGDDRULQMFXLJ6PUSSWOMJUB3LAWHY7MKDY3TDCPDV3KVLA6WW5A`](https://stellar.expert/explorer/testnet/contract/CA6SKGDDRULQMFXLJ6PUSSWOMJUB3LAWHY7MKDY3TDCPDV3KVLA6WW5A)
- Code hash: `ab21e557ed0a2b3a5d98375857d3826e4abe30825c8ffd1ad58a878d3b10ea67`
- Upload: [`c32f652455c4ab21cf9887eb455fd6f6e44c8e2de652b09c4531e598a8422245`](https://stellar.expert/explorer/testnet/tx/c32f652455c4ab21cf9887eb455fd6f6e44c8e2de652b09c4531e598a8422245)
- Create: [`58ae787474883a1e6822677c66dae3d3ab4dea601625f0391de2943ba98e2d82`](https://stellar.expert/explorer/testnet/tx/58ae787474883a1e6822677c66dae3d3ab4dea601625f0391de2943ba98e2d82)
- Publisher of the demonstration updates: `GANCCNNJA7IHQJZAM6VF7YST2T6OOJ4AWK7MZ6NA5FFJXUBBQJ4BWDOI`
- Demonstration interval: ledgers 6407662 to 6407680
- Contract and code kept alive to at least ledger 8481262 (about 120 days from deployment)

| Update | Ledger | Transaction |
| --- | --- | --- |
| #1 | [6407662](https://horizon-testnet.stellar.org/ledgers/6407662) | [`11d5997e4bc57c420d1aad150d1b1e75585c0395cf4aac4d704518081f83eaf7`](https://stellar.expert/explorer/testnet/tx/11d5997e4bc57c420d1aad150d1b1e75585c0395cf4aac4d704518081f83eaf7) |
| #2 | [6407663](https://horizon-testnet.stellar.org/ledgers/6407663) | [`982b34d6293d109221b8286e764d378678ed28aec5bece39c96b513ef285af51`](https://stellar.expert/explorer/testnet/tx/982b34d6293d109221b8286e764d378678ed28aec5bece39c96b513ef285af51) |
| #3 | [6407667](https://horizon-testnet.stellar.org/ledgers/6407667) | [`bd644168ac7c17a3279fa75d0e6697d0ed5a421ee82569df4bbbe6f27326e93a`](https://stellar.expert/explorer/testnet/tx/bd644168ac7c17a3279fa75d0e6697d0ed5a421ee82569df4bbbe6f27326e93a) |
| #4 (left out of the capture) | [6407670](https://horizon-testnet.stellar.org/ledgers/6407670) | [`fcb4d341d069af964730c79d7049fdd10a5365623c9bf7e15a7085556869ba59`](https://stellar.expert/explorer/testnet/tx/fcb4d341d069af964730c79d7049fdd10a5365623c9bf7e15a7085556869ba59) |
| #5 | [6407673](https://horizon-testnet.stellar.org/ledgers/6407673) | [`daf140739f796703d0484bbd14b45e2eda52a0af071fb036b8d2ff1552c7026b`](https://stellar.expert/explorer/testnet/tx/daf140739f796703d0484bbd14b45e2eda52a0af071fb036b8d2ff1552c7026b) |
| #6 | [6407674](https://horizon-testnet.stellar.org/ledgers/6407674) | [`c851c88809019c60276877c5bbdcdcce8417981ab0376c3321f827d9cbb27a93`](https://stellar.expert/explorer/testnet/tx/c851c88809019c60276877c5bbdcdcce8417981ab0376c3321f827d9cbb27a93) |
| #7 | [6407678](https://horizon-testnet.stellar.org/ledgers/6407678) | [`744d8238883308d1babf9f615e4f355a5ca9b1b0754f91884ca8db7302853bbd`](https://stellar.expert/explorer/testnet/tx/744d8238883308d1babf9f615e4f355a5ca9b1b0754f91884ca8db7302853bbd) |

<!-- deployment:end -->

### After the first week

RPC drops these events about 7 days after deployment. The demonstration keeps working:

- the saved capture and reference are files in `data/`;
- a live lookup still finds every beacon update, because it reads contract storage;
- ledger headers and transactions stay on Horizon.

For any other contract, events older than the RPC window cannot be listed, and its
blank frames honestly read "Cannot verify".

## Check your own

**Your capture file.** Open a JSON file in the app, or on the command line:

```bash
npm run check -- my-capture.json
```

```bash
npm run check -- my-capture.json --alone
```

Two formats are read: the saved answer of an RPC `getEvents` call for one contract,
or this app's own format:

```json
{
  "format": "quiet-frame/capture@1",
  "network": "Test SDF Network ; September 2015",
  "contract": "C…",
  "publisher": "G… (optional, beacon only)",
  "interval": { "first": 100, "last": 130 },
  "recordedAt": "2026-01-01T00:00:00Z",
  "recordedFrom": "my recorder",
  "deliberateOmissions": [],
  "updates": [{ "ledger": 101, "txHash": "…", "n": 1, "tone": 40 }]
}
```

The file is read in your browser and not uploaded. A live lookup sends the contract,
publisher and ledger numbers to the public Testnet Horizon and RPC.

**Make a real capture with a real gap.** This publishes five updates from a new
throwaway account to the deployed beacon, records them, and discards the third:

```bash
npm run record -- --demo --drop 3
```

**Your contract.** Enter any Testnet contract address. The app records what RPC holds
right now; you can then leave an update out, download the file, or compare it with
your own recorder's file. From the command line:

```bash
npm run record -- --contract CA… --ledgers 40
```

**Your transaction.** Enter the hash of a transaction that calls a contract to open
the ledgers around it.

## How it uses Stellar

- A Soroban contract (Rust, `soroban-sdk` 30.1.0) with per-publisher numbering,
  `require_auth`, typed events and persistent storage.
- RPC `getEvents`, `getLedgerEntries` and `getHealth`; Horizon ledger headers and
  transactions.
- The verdict rules are plain functions in `src/core/explain.ts`, with no network
  access, shared by the web app and the command line.

## Test

```bash
npm run lint && npm run typecheck && npm test
```

`npm run test:ui` drives the built app in your installed Google Chrome with Testnet
blocked. `npm run test:live` reads the real deployment. Contract tests, with Rust
installed:

```bash
cargo test
```

## If Testnet is reset

With the Stellar CLI installed, one command builds and deploys the beacon again,
publishes and records the demonstration, and rewrites `deployment.json`, `data/` and
the Testnet section above:

```bash
npm run deploy
```

No reset is scheduled for the rest of 2026
([Stellar networks](https://developers.stellar.org/docs/networks)).

## Limits

- Testnet only. Read only: the web app holds no key and signs nothing.
- At most 120 ledgers at a time.
- A verdict is about one capture and one contract. It says nothing about why a
  recorder missed something, about validators, or about the network as a whole.
- "Quiet" never means nobody tried: a failed call publishes nothing.
- The second look trusts the public Horizon and RPC it reads. Nothing is verified
  against consensus.
- Numbering only helps contracts that number their updates. For others, a capture
  alone proves almost nothing, which is the honest answer.
- "Your contract" records from the same RPC it is compared with, so by itself it
  cannot reveal what RPC missed.

## License

[MIT](LICENSE)
