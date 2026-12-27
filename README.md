# Deposit Relay

https://github.com/user-attachments/assets/8993858f-fabe-4741-8748-0ceadb4c10b9

When one flatmate replaces another, the newcomer pays the leaver for their share of the rent deposit,
the share changes name, and the landlord's total never moves. One Soroban contract per flat, on
Stellar testnet.

## The problem

Ravi moves out of a shared flat in March. The joint deposit only comes back when the whole lease
ends, and a third of it is Ravi's, needed now for the next flat.

The usual answer is that whoever moves in pays Ravi. That is a documented process already, but it
runs on trust and paperwork:

- The UK's Deposit Protection Service, for a joint tenancy where the landlord has no claim: "The
  incoming tenant must pay the outgoing tenant their share of the deposit"
  ([tenant transfer process](https://www.depositprotection.com/tenants/during-a-tenancy/transfer-process)).
  That page is about removing and adding tenants on a protected deposit.
- Shelter says that all joint tenants and the landlord need to agree to a replacement tenant
  ([moving into an existing joint tenancy](https://england.shelter.org.uk/housing_advice/private_renting/joint_tenancies/moving_into_an_existing_joint_tenancy)).

Deposit Relay makes the payment and the change of name one transaction, so neither can happen
without the other, and the payment is its own proof.

**Who it is for:** flatmates who come and go during one lease, and a landlord who is happy to hold
the deposit this way, in a place where no law requires an official scheme. No user research or
interviews were done; the need is inferred from the published processes above.

## How it works

| Who | What they do |
| --- | --- |
| Landlord | Sets up the flat: each flatmate's name, account and share, the lease end, and how long afterwards deductions can still be asked for. Only they approve a newcomer or ask for a deduction. |
| Flatmates | Each pays their own share into the flat's contract. |
| Leaver | Marks the share as leaving. An account that could not be paid (no trustline, or frozen) is refused here, not at the last step. |
| Landlord | Approves one newcomer, for that share, at exactly what it holds. |
| Newcomer | Presses one button. Their money goes straight to the leaver and the share takes their name. The contract's balance does not change. |

The newcomer's signature names the share and the amount. An approval is cleared by anything that
touches the share, so a deduction asked for afterwards cannot leave the newcomer paying for money
that is gone.

| What the newcomer sees before pressing | And just after |
| --- | --- |
| ![The newcomer's view: Ravi receives 400, the pot stays 1,200](docs/images/newcomer.png) | ![After the handover: Ravi received 400, pot before and after 1,200](docs/images/handover.png) |

### Money in, money out

Nothing can be stranded, whoever disappears:

| Situation | What happens |
| --- | --- |
| Not every flatmate has paid in yet | Each can take their own money back at any time. |
| Every share is in | Locked for the lease. |
| The landlord asks for a deduction | Nothing moves until that share's holder accepts it, and only then is it paid to the landlord. The share cannot change hands while the claim is open. |
| The landlord releases the flat (early or at the end) | Every share can be returned at once, and no new claims can be made. |
| The landlord does nothing | After the lease and the claim window, **anyone** can send each share home. The money can only go to its holder. |
| A claim is never accepted | It is held back until two claim windows after the lease ends, then lapses and returns to the holder. |
| Money is sent to the contract by mistake | The landlord can send the surplus back with the contract's `rescue` call (not in the page). It cannot touch any share. |

A share that is short after a deduction can be topped up. The newcomer pays what it holds, not what
it once held.

## Run it

You need [Node](https://nodejs.org) 22.18 or later and an internet connection. No wallet, account or
key: the page makes testnet accounts for you.

```bash
npm run demo
```

That installs and opens the app. Then:

1. **Start a demo flat** (about half a minute): five testnet accounts, a new contract, and three
   shares of 400 paid in.
2. **Act as Ravi** and press *I'm moving out*.
3. **Act as Landlord**, choose *Use Asha*, and *Approve*.
4. **Act as Asha** and press *Take Ravi's place*. Ravi receives 400, the share says Asha, and the pot
   still reads 1,200. The page links the transaction.

To try the rest: ask for a deduction as the landlord and accept it as the flatmate, or release the
deposit and return the shares. **Set up your own flat** takes any testnet accounts, and *Connect
Freighter* signs with a wallet instead of a browser key (not yet tried; see Limits).

## Check it on testnet

`npm run verify` reads testnet and checks every line below, including that the handover transaction
debits Asha 400, credits Ravi 400 and moves nothing into or out of the flat contract.

| What | Where |
| --- | --- |
| Finished flat: a handover, then a deduction and top-up | [`CBCYDGBKD3CL7ACXHOLSGSLQBLELHCTUUDNPPGQEIA7BWTI3K4BKYUJZ`](https://stellar.expert/explorer/testnet/contract/CBCYDGBKD3CL7ACXHOLSGSLQBLELHCTUUDNPPGQEIA7BWTI3K4BKYUJZ) |
| **The handover** | [`5aa03a6d40eb…`](https://stellar.expert/explorer/testnet/tx/5aa03a6d40eb584a3e8ca1e9123c9cdf48df2064cb8ee4572c7b53c0a4212041) |
| Flat deployed by the landlord | [`b3d339d40872…`](https://stellar.expert/explorer/testnet/tx/b3d339d408727963fd1a2c8b8a4a9e40eefbe0dd99b048f13e922080bdecf471) |
| Shares paid in | [`cbff954c43eb…`](https://stellar.expert/explorer/testnet/tx/cbff954c43eb32d3340df5b61c76303b050f5c97c86fa48e39d7d47b65894fd6) [`451a51c441aa…`](https://stellar.expert/explorer/testnet/tx/451a51c441aa2ba70df391df8512cdde3489661c7a0ab51c589d15db20ae8cd6) [`2676e03477a1…`](https://stellar.expert/explorer/testnet/tx/2676e03477a1f2c1661e6353deb5fb4b1279aa94f8e0bb5df27516d0484a11cf) |
| Leaver marks the share | [`ce09f5b66d04…`](https://stellar.expert/explorer/testnet/tx/ce09f5b66d0492ecd2de7468a954df3bad0d88f8281b9758960f1bff4d3b417d) |
| Landlord approves the newcomer | [`b5a63202bfd9…`](https://stellar.expert/explorer/testnet/tx/b5a63202bfd982f316173144b969ac3798ec2529805555fd5b54fcbf2e73d461) |
| Deduction asked, accepted, topped up | [`9d514688e580…`](https://stellar.expert/explorer/testnet/tx/9d514688e58036c384dfc85977115fa4d9b5e3ca961edcf8727fa06c5debc03f) [`16faae45976e…`](https://stellar.expert/explorer/testnet/tx/16faae45976ea1d013eeea417253010849a1401ac547b8d238145cd1caa087ed) [`221fd94da819…`](https://stellar.expert/explorer/testnet/tx/221fd94da81909c78bb4b2431753acee96d6aa6c325a46cff28db58fa9a92ec7) |
| A flat whose landlord never acted, emptied by a stranger | [`CC5ZUCLIQXX5NHDBQNSTY3ZWTEOZNQIBC45365FLBKEKYOYSA7UKUYRJ`](https://stellar.expert/explorer/testnet/contract/CC5ZUCLIQXX5NHDBQNSTY3ZWTEOZNQIBC45365FLBKEKYOYSA7UKUYRJ) |
| Its two shares sent home | [`6bb83f995c52…`](https://stellar.expert/explorer/testnet/tx/6bb83f995c5238dda54f4c3e84c1bb4fa89bad7c3381c28be34b6d8dfe6a7e14) [`0c793e86e374…`](https://stellar.expert/explorer/testnet/tx/0c793e86e374ab598e6091c134f25165babf3fc8f5e2966964352e510205fe1c) |
| Test dollar (`DEMOUSD`) | [`CANOEQMFBUFDEST54R7CA72S35GDZ6TBKCREZDHSMX62D6Q4UVDG7QUS`](https://stellar.expert/explorer/testnet/contract/CANOEQMFBUFDEST54R7CA72S35GDZ6TBKCREZDHSMX62D6Q4UVDG7QUS) |
| Test dollar faucet | [`CACV5LBH7D4U22OTRNR757RISPV47IBSWJTT5EBHJB47WWMMKTDXBKII`](https://stellar.expert/explorer/testnet/contract/CACV5LBH7D4U22OTRNR757RISPV47IBSWJTT5EBHJB47WWMMKTDXBKII) |

The flat code's hash is `67761c2d7e1dee917d43e8db0bda38552377a6adfe35c28b9ceefa3164fafa0d`. The handover above cost 0.072 XLM in fees.
`npm run deploy` makes a fresh set (testnet is reset from time to time).

## Tests

```bash
npm ci
```

| Command | What it covers |
| --- | --- |
| `npm run contracts:test` | 27 contract tests: every rule above against a Stellar Asset Contract, and one run of the built wasm. Needs Rust 1.95 and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30. |
| `npm test` | 11 tests of what the page offers to whom, and of its error messages. |
| `npm run test:browser` | 4 browser tests on real testnet: the handover, a deduction and the return of the deposit, a new flat with a leaver who has no trustline, and the finished flat. Run `npx playwright install chromium` first. |
| `npm run check` | Type check and formatting. |
| `npm run verify` | The testnet table above. |

CI runs all of them (`.github/workflows/ci.yml`).

## Layout

| Path | What is there |
| --- | --- |
| `contracts/flat` | The deposit contract and its tests. |
| `contracts/faucet` | The test dollar's tap. |
| `web/src/model.ts` | What each person can do at each moment, with no network calls. |
| `web/src/chain` | Every transaction and read. |
| `web/src/components` | The landlord's, flatmate's and newcomer's views. |
| `scripts` | Deploy to testnet, and verify it. |

The page reads each flat from the contract itself; there is no server or database. Links from the
history to transactions come from Horizon, testnet's public API.

## What is mocked

- **The money.** `DEMOUSD` is a test dollar issued for this project, with a faucet anyone can call.
  It stands in for a stablecoin such as USDC, so that the demo can hand out money by itself. The
  contract takes any token with the standard interface.
- **The people.** Ravi, Meera, Tom and Asha are labels on test accounts, all held by whoever is
  using the page.
- **The wallets.** Test keys live in the browser's storage so one person can play every role. That
  is safe only because nothing here has value.

The contract calls, payments and signatures are all real testnet transactions.

## Limits

- **Official deposit schemes.** Some places require a landlord to protect a deposit in an approved
  scheme. In England, for instance, a deposit for an assured periodic tenancy must go into a
  [government-approved scheme](https://www.gov.uk/tenancy-deposit-protection) within 30 days. This
  contract is not such a scheme and cannot hold those deposits. Check the law where the flat is.
- **It is not a tenancy agreement.** It changes whose money is in the pot. Adding the newcomer to
  the lease, and releasing the leaver from rent, is between the people.
- **No adjudicator.** A deduction needs both sides. A flatmate who refuses a fair one keeps the
  money once the claim lapses; the landlord's levers are refusing a handover while a claim is open,
  and whatever they would do without a deposit. Disputes and damage photos are out of scope.
- **Everything is public and permanent**, including the names typed into a flat. Use first names or
  nicknames.
- **A token's issuer keeps its powers.** If it can freeze accounts, a frozen leaver is refused when
  marking the share, but a freeze placed later makes the payment fail (nothing moves).
- **Trustline limits** are checked by the page, not the contract. If a limit is too low, the
  handover fails and nothing moves.
- **Long leases.** The network limits storage lifetime to about six months. Every change renews the
  flat to the maximum and anyone can renew it; a lapsed entry is archived and restored by the next
  transaction that needs it, not lost.
- Up to 8 flatmates; the page shows the last 40 history lines (older ones remain as ledger events,
  which public servers keep only for a while).
- Freighter signing is wired in but **has not been tried with the extension installed**.
- Not audited. Testnet only.

## Related work

Several Stellar projects hold a rent deposit in escrow. [SureD](https://github.com/Khushal-93/SureD)
is the closest: its
[V2 proposal](https://github.com/Khushal-93/SureD/blob/main/Upcoming/README.md) describes a shared
escrow with replacement-first tenant exit, both marked there as not implemented.
[Pledge](https://github.com/jzelada97/Pledge) and [Twindoor](https://github.com/BahianDev/twindoor)
hold one tenant's deposit for one landlord. In those we read, we found no built way for a newcomer
to buy out a leaver while the deposit stays where it is. The search was of public GitHub, on 26
December 2026, and cannot rule out others.

## License

[MIT](LICENSE).
