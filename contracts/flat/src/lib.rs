#![no_std]
//! One flat's rent deposit: a pot with a named share for each flatmate.
//!
//! When a flatmate is replaced, the newcomer pays the leaver directly and the share changes name,
//! in one transaction. The contract's balance does not move, so the landlord's deposit is whole
//! before, during and after.
//!
//! For readers who know Solidity: each flat is its own deployed contract, `__constructor` is the
//! constructor, `address.require_auth()` plays the part of a `msg.sender` check (and covers the
//! token transfer made inside the call, so there is no separate `approve` step), and the token is
//! any SEP-41 token, the role ERC-20 plays.

mod events;
mod types;

use events::*;
pub use types::*;

use soroban_sdk::{
    contract, contractimpl, panic_with_error, symbol_short, token::TokenClient, Address, Env,
    IntoVal, String, Symbol, Vec,
};

const FLAT: Symbol = symbol_short!("flat");
pub const MAX_SHARES: u32 = 8;
pub const MAX_NAME_BYTES: u32 = 24;
pub const MAX_REASON_BYTES: u32 = 80;
/// The page keeps this many lines of history. Older ones stay readable as ledger events.
pub const MAX_HISTORY: u32 = 40;
pub const MAX_CLAIM_WINDOW: u64 = 60 * 24 * 60 * 60;
pub const MAX_LEASE: u64 = 5 * 365 * 24 * 60 * 60;
/// Ledgers in a day, at five seconds each.
const DAY: u32 = 17_280;

#[contract]
pub struct FlatDeposit;

#[contractimpl]
impl FlatDeposit {
    /// Sets up a flat. The landlord signs; nobody pays anything yet.
    pub fn __constructor(
        env: Env,
        landlord: Address,
        token: Address,
        shares: Vec<NewShare>,
        lease_end: u64,
        claim_window: u64,
    ) {
        landlord.require_auth();
        let now = env.ledger().timestamp();
        if lease_end <= now
            || lease_end > now + MAX_LEASE
            || claim_window == 0
            || claim_window > MAX_CLAIM_WINDOW
        {
            panic_with_error!(&env, Error::BadDates);
        }
        if shares.is_empty() || shares.len() > MAX_SHARES {
            panic_with_error!(&env, Error::BadShares);
        }
        // Deductions are paid to the landlord, so they must be able to receive the token.
        must_receive(&env, &token, &landlord);

        let mut pot: i128 = 0;
        let mut list: Vec<Share> = Vec::new(&env);
        for new in shares.iter() {
            check_name(&env, &new.name);
            let taken = list.iter().any(|share| share.holder == new.holder);
            pot = match pot.checked_add(new.amount) {
                Some(sum) if new.amount > 0 && new.holder != landlord && !taken => sum,
                _ => panic_with_error!(&env, Error::BadShares),
            };
            list.push_back(Share {
                name: new.name,
                holder: new.holder,
                agreed: new.amount,
                held: 0,
                leaving: false,
                approved: None,
                approved_name: String::from_str(&env, ""),
                approved_amount: 0,
                claim: 0,
                claim_reason: String::from_str(&env, ""),
            });
        }
        save(
            &env,
            &Flat {
                landlord,
                token,
                lease_end,
                claim_window,
                released: false,
                full: false,
                shares: list,
                history: Vec::new(&env),
            },
        );
    }

    /// A flatmate pays whatever their share is short of: all of it at the start, or a top-up
    /// after a deduction.
    pub fn pay_in(env: Env, seat: u32) {
        let mut flat = load(&env);
        let mut share = share(&env, &flat, seat);
        share.holder.require_auth();
        running(&env, &flat);
        let owed = share.agreed - share.held;
        if owed <= 0 {
            panic_with_error!(&env, Error::NothingOwed);
        }
        share.held = share.agreed;
        unapprove(&env, &mut share);
        flat.shares.set(seat, share.clone());
        flat.full = flat.full || flat.shares.iter().all(|s| s.held == s.agreed);
        save(&env, &flat);

        TokenClient::new(&env, &flat.token).transfer(
            &share.holder,
            env.current_contract_address(),
            &owed,
        );
        PaidIn {
            seat,
            holder: share.holder,
            amount: owed,
        }
        .publish(&env);
    }

    /// The holder says they are moving out. Refused if they could not receive the newcomer's
    /// payment, so that shows up now and not at the last step.
    pub fn mark_leaving(env: Env, seat: u32) {
        let mut flat = load(&env);
        let mut share = share(&env, &flat, seat);
        share.holder.require_auth();
        running(&env, &flat);
        full(&env, &flat);
        must_receive(&env, &flat.token, &share.holder);
        share.leaving = true;
        flat.shares.set(seat, share.clone());
        save(&env, &flat);
        LeavingChanged {
            seat,
            holder: share.holder,
            leaving: true,
        }
        .publish(&env);
    }

    /// The holder is staying after all. Any approval falls away.
    pub fn cancel_leaving(env: Env, seat: u32) {
        let mut flat = load(&env);
        let mut share = share(&env, &flat, seat);
        share.holder.require_auth();
        if !share.leaving {
            panic_with_error!(&env, Error::NotLeaving);
        }
        share.leaving = false;
        unapprove(&env, &mut share);
        flat.shares.set(seat, share.clone());
        save(&env, &flat);
        LeavingChanged {
            seat,
            holder: share.holder,
            leaving: false,
        }
        .publish(&env);
    }

    /// The landlord accepts a newcomer for a leaving share. `amount` is what the newcomer will
    /// pay the leaver, and must be exactly what the share holds.
    pub fn approve(env: Env, seat: u32, newcomer: Address, name: String, amount: i128) {
        let mut flat = load(&env);
        flat.landlord.require_auth();
        let mut share = share(&env, &flat, seat);
        running(&env, &flat);
        full(&env, &flat);
        if !share.leaving {
            panic_with_error!(&env, Error::NotLeaving);
        }
        if share.claim > 0 {
            panic_with_error!(&env, Error::ClaimOpen);
        }
        if newcomer == share.holder || newcomer == flat.landlord {
            panic_with_error!(&env, Error::BadNewcomer);
        }
        if amount != share.held {
            panic_with_error!(&env, Error::AmountChanged);
        }
        check_name(&env, &name);
        must_receive(&env, &flat.token, &share.holder);
        share.approved = Some(newcomer.clone());
        share.approved_name = name;
        share.approved_amount = amount;
        flat.shares.set(seat, share);
        save(&env, &flat);
        ApprovalChanged {
            seat,
            newcomer: Some(newcomer),
            amount,
        }
        .publish(&env);
    }

    pub fn revoke_approval(env: Env, seat: u32) {
        let mut flat = load(&env);
        flat.landlord.require_auth();
        let mut share = share(&env, &flat, seat);
        if share.approved.is_none() {
            panic_with_error!(&env, Error::NotApproved);
        }
        unapprove(&env, &mut share);
        flat.shares.set(seat, share);
        save(&env, &flat);
        ApprovalChanged {
            seat,
            newcomer: None,
            amount: 0,
        }
        .publish(&env);
    }

    /// The one step that does the handover. The newcomer signs for this share and this amount;
    /// their money goes to the leaver and the share takes their name. The pot does not change.
    pub fn take_over(env: Env, seat: u32, newcomer: Address, amount: i128) {
        newcomer.require_auth();
        let mut flat = load(&env);
        let mut share = share(&env, &flat, seat);
        running(&env, &flat);
        if !share.leaving || share.approved.as_ref() != Some(&newcomer) {
            panic_with_error!(&env, Error::NotApproved);
        }
        // Anything that changes what is held clears the approval; this holds even if it did not.
        if amount != share.approved_amount || amount != share.held {
            panic_with_error!(&env, Error::AmountChanged);
        }
        let leaver = share.holder.clone();
        let leaver_name = share.name.clone();
        share.holder = newcomer.clone();
        let newcomer_name = share.approved_name.clone();
        share.name = newcomer_name.clone();
        share.leaving = false;
        unapprove(&env, &mut share);
        flat.shares.set(seat, share);
        record(
            &env,
            &mut flat,
            Kind::Handover,
            seat,
            (leaver.clone(), leaver_name),
            (newcomer.clone(), newcomer_name),
            (amount, String::from_str(&env, "")),
        );
        save(&env, &flat);

        TokenClient::new(&env, &flat.token).transfer(&newcomer, &leaver, &amount);
        TookOver {
            seat,
            from: leaver,
            to: newcomer,
            amount,
        }
        .publish(&env);
    }

    /// The landlord asks for a deduction from one share. Nothing moves until the holder accepts.
    /// While it is open the share cannot be handed over.
    pub fn claim(env: Env, seat: u32, amount: i128, reason: String) {
        let mut flat = load(&env);
        flat.landlord.require_auth();
        let mut share = share(&env, &flat, seat);
        full(&env, &flat);
        if flat.released || env.ledger().timestamp() >= flat.lease_end + flat.claim_window {
            panic_with_error!(&env, Error::ClaimsClosed);
        }
        if amount <= 0 || amount > share.held {
            panic_with_error!(&env, Error::ClaimTooBig);
        }
        if reason.len() > MAX_REASON_BYTES {
            panic_with_error!(&env, Error::BadName);
        }
        share.claim = amount;
        share.claim_reason = reason;
        unapprove(&env, &mut share);
        flat.shares.set(seat, share);
        save(&env, &flat);
        ClaimChanged { seat, amount }.publish(&env);
    }

    pub fn withdraw_claim(env: Env, seat: u32) {
        let mut flat = load(&env);
        flat.landlord.require_auth();
        let mut share = share(&env, &flat, seat);
        if share.claim == 0 {
            panic_with_error!(&env, Error::NoClaim);
        }
        drop_claim(&env, &mut share);
        flat.shares.set(seat, share);
        save(&env, &flat);
        ClaimChanged { seat, amount: 0 }.publish(&env);
    }

    /// The holder agrees to a deduction, and it is paid to the landlord. `amount` must be the
    /// amount claimed, so a claim cannot be raised between reading it and signing.
    pub fn accept_claim(env: Env, seat: u32, amount: i128) {
        let mut flat = load(&env);
        let mut share = share(&env, &flat, seat);
        share.holder.require_auth();
        if share.claim == 0 || claim_lapsed(&env, &flat) {
            panic_with_error!(&env, Error::NoClaim);
        }
        if amount != share.claim {
            panic_with_error!(&env, Error::AmountChanged);
        }
        let reason = share.claim_reason.clone();
        share.held -= amount;
        drop_claim(&env, &mut share);
        unapprove(&env, &mut share);
        flat.shares.set(seat, share.clone());
        let landlord = flat.landlord.clone();
        record(
            &env,
            &mut flat,
            Kind::Deduction,
            seat,
            (share.holder, share.name),
            (landlord.clone(), String::from_str(&env, "Landlord")),
            (amount, reason),
        );
        save(&env, &flat);

        TokenClient::new(&env, &flat.token).transfer(
            &env.current_contract_address(),
            &landlord,
            &amount,
        );
        Deducted {
            seat,
            landlord,
            amount,
        }
        .publish(&env);
    }

    /// The landlord signs the flat off, early or at the end: the lease ends now, no more claims
    /// can be made, and shares can be returned at once.
    pub fn release(env: Env) {
        let mut flat = load(&env);
        flat.landlord.require_auth();
        if flat.released {
            panic_with_error!(&env, Error::AlreadyReleased);
        }
        flat.released = true;
        flat.lease_end = flat.lease_end.min(env.ledger().timestamp());
        save(&env, &flat);
        Released {
            lease_end: flat.lease_end,
        }
        .publish(&env);
    }

    /// Returns a share to its holder. After the lease and the claim window anyone may send this,
    /// and the money can only go to the holder, so a landlord who never acts strands nothing.
    ///
    /// Before every share is paid in, the holder alone may take their money back at any time.
    ///
    /// An open claim is held back until one more claim window has passed. If the holder has
    /// still not accepted it by then, it lapses and the money is theirs.
    pub fn refund(env: Env, seat: u32) {
        let mut flat = load(&env);
        let mut share = share(&env, &flat, seat);
        let due = flat.released || env.ledger().timestamp() >= flat.lease_end + flat.claim_window;
        if !due {
            if flat.full {
                panic_with_error!(&env, Error::TooEarly);
            }
            share.holder.require_auth();
        }
        let lapsed = claim_lapsed(&env, &flat);
        let kept = if lapsed { 0 } else { share.claim };
        let amount = share.held - kept;
        if amount <= 0 {
            panic_with_error!(&env, Error::NothingToReturn);
        }
        share.held = kept;
        if lapsed {
            drop_claim(&env, &mut share);
        }
        share.leaving = false;
        unapprove(&env, &mut share);
        flat.shares.set(seat, share.clone());
        record(
            &env,
            &mut flat,
            Kind::Refund,
            seat,
            (
                env.current_contract_address(),
                String::from_str(&env, "Pot"),
            ),
            (share.holder.clone(), share.name),
            (amount, String::from_str(&env, "")),
        );
        save(&env, &flat);

        TokenClient::new(&env, &flat.token).transfer(
            &env.current_contract_address(),
            &share.holder,
            &amount,
        );
        Returned {
            seat,
            holder: share.holder,
            amount,
        }
        .publish(&env);
    }

    /// Sends back money that is in the contract but in nobody's share, such as a plain transfer
    /// made to it by mistake. It cannot touch any share.
    pub fn rescue(env: Env, token: Address, to: Address) {
        let flat = load(&env);
        flat.landlord.require_auth();
        let client = TokenClient::new(&env, &token);
        let owned = if token == flat.token { sum(&flat) } else { 0 };
        let amount = client.balance(&env.current_contract_address()) - owned;
        if amount <= 0 {
            panic_with_error!(&env, Error::NothingToReturn);
        }
        client.transfer(&env.current_contract_address(), &to, &amount);
    }

    /// Anyone can call this to push the flat's storage lifetime out to the network's maximum.
    pub fn keep_alive(env: Env) {
        load(&env);
        extend(&env);
    }

    pub fn flat(env: Env) -> Flat {
        load(&env)
    }

    /// The deposit the contract holds for the flatmates: the sum of the shares.
    pub fn pot(env: Env) -> i128 {
        sum(&load(&env))
    }
}

fn load(env: &Env) -> Flat {
    env.storage().instance().get(&FLAT).unwrap()
}

fn save(env: &Env, flat: &Flat) {
    env.storage().instance().set(&FLAT, flat);
    extend(env);
}

/// A lease can outlast the longest lifetime the network allows (about six months), so every
/// change pushes it out again. An entry that does lapse is archived, not lost, and is restored
/// by the next transaction that needs it.
fn extend(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max.saturating_sub(DAY), max);
}

fn share(env: &Env, flat: &Flat, seat: u32) -> Share {
    match flat.shares.get(seat) {
        Some(share) => share,
        None => panic_with_error!(env, Error::NoSuchShare),
    }
}

fn sum(flat: &Flat) -> i128 {
    flat.shares.iter().map(|share| share.held).sum()
}

fn unapprove(env: &Env, share: &mut Share) {
    share.approved = None;
    share.approved_name = String::from_str(env, "");
    share.approved_amount = 0;
}

fn drop_claim(env: &Env, share: &mut Share) {
    share.claim = 0;
    share.claim_reason = String::from_str(env, "");
}

fn running(env: &Env, flat: &Flat) {
    if env.ledger().timestamp() >= flat.lease_end {
        panic_with_error!(env, Error::LeaseOver);
    }
}

fn full(env: &Env, flat: &Flat) {
    if !flat.full {
        panic_with_error!(env, Error::NotFull);
    }
}

/// An unaccepted claim stops holding money one claim window after claims close.
fn claim_lapsed(env: &Env, flat: &Flat) -> bool {
    env.ledger().timestamp() >= flat.lease_end + 2 * flat.claim_window
}

fn check_name(env: &Env, name: &String) {
    if name.is_empty() || name.len() > MAX_NAME_BYTES {
        panic_with_error!(env, Error::BadName);
    }
}

/// A classic account without a trustline cannot hold the token: asking its balance fails. A
/// Stellar asset can also be frozen per account, which `authorized` reports.
fn must_receive(env: &Env, token: &Address, who: &Address) {
    let has_line = matches!(TokenClient::new(env, token).try_balance(who), Ok(Ok(_)));
    let frozen = matches!(
        env.try_invoke_contract::<bool, soroban_sdk::Error>(
            token,
            &Symbol::new(env, "authorized"),
            soroban_sdk::vec![env, who.into_val(env)],
        ),
        Ok(Ok(false))
    );
    if !has_line || frozen {
        panic_with_error!(env, Error::CannotReceive);
    }
}

fn record(
    env: &Env,
    flat: &mut Flat,
    kind: Kind,
    seat: u32,
    from: (Address, String),
    to: (Address, String),
    (amount, note): (i128, String),
) {
    if flat.history.len() >= MAX_HISTORY {
        flat.history.pop_front();
    }
    flat.history.push_back(Entry {
        kind,
        seat,
        from: from.0,
        from_name: from.1,
        to: to.0,
        to_name: to.1,
        amount,
        note,
        ledger: env.ledger().sequence(),
        at: env.ledger().timestamp(),
    });
}

#[cfg(test)]
mod test;
