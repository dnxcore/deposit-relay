//! The flat against a real Stellar Asset Contract, with contract accounts standing in for people.

use super::*;
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger as _, StellarAssetContract},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, String,
};

const UNIT: i128 = 10_000_000;
const SHARE: i128 = 400 * UNIT;
const LEASE: u64 = 1_000_000;
const WINDOW: u64 = 1_000;

struct Setup {
    env: Env,
    token: Address,
    asset: StellarAssetContract,
    flat: Address,
    landlord: Address,
    ravi: Address,
    meera: Address,
    tom: Address,
    asha: Address,
}

fn name(env: &Env, text: &str) -> String {
    String::from_str(env, text)
}

fn new_share(env: &Env, who: &str, holder: &Address, amount: i128) -> NewShare {
    NewShare {
        name: name(env, who),
        holder: holder.clone(),
        amount,
    }
}

/// A flat of three with 400 each, set up but not yet paid into.
fn empty() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(100);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = asset.address();
    let [landlord, ravi, meera, tom, asha] = core::array::from_fn(|_| Address::generate(&env));
    let mint = StellarAssetClient::new(&env, &token);
    for person in [&ravi, &meera, &tom, &asha] {
        mint.mint(person, &(1_000 * UNIT));
    }
    let shares = vec![
        &env,
        new_share(&env, "Ravi", &ravi, SHARE),
        new_share(&env, "Meera", &meera, SHARE),
        new_share(&env, "Tom", &tom, SHARE),
    ];
    let flat = env.register(
        FlatDeposit,
        (landlord.clone(), token.clone(), shares, LEASE, WINDOW),
    );
    Setup {
        env,
        token,
        asset,
        flat,
        landlord,
        ravi,
        meera,
        tom,
        asha,
    }
}

/// The same flat with all three paid in.
fn paid() -> Setup {
    let s = empty();
    for seat in 0..3 {
        s.client().pay_in(&seat);
    }
    s
}

impl Setup {
    fn client(&self) -> FlatDepositClient<'_> {
        FlatDepositClient::new(&self.env, &self.flat)
    }
    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(who)
    }
    fn held(&self, seat: u32) -> i128 {
        self.client().flat().shares.get_unchecked(seat).held
    }
    fn share(&self, seat: u32) -> Share {
        self.client().flat().shares.get_unchecked(seat)
    }
    fn at(&self, time: u64) {
        self.env.ledger().set_timestamp(time);
    }
    /// Ravi is leaving and the landlord has approved Asha at 400.
    fn ready(&self) {
        self.client().mark_leaving(&0);
        self.client()
            .approve(&0, &self.asha, &name(&self.env, "Asha"), &SHARE);
    }
}

fn fails<T: core::fmt::Debug, C: core::fmt::Debug>(
    result: Result<T, Result<soroban_sdk::Error, C>>,
    error: Error,
) {
    let expected: soroban_sdk::Error = error.into();
    match result {
        Err(Ok(found)) => assert_eq!(found, expected),
        other => panic!("expected {error:?}, got {other:?}"),
    }
}

#[test]
fn paying_in_fills_the_pot() {
    let s = empty();
    assert_eq!(s.client().pot(), 0);
    s.client().pay_in(&0);
    assert!(!s.client().flat().full);
    s.client().pay_in(&1);
    s.client().pay_in(&2);
    assert!(s.client().flat().full);
    assert_eq!(s.client().pot(), 3 * SHARE);
    assert_eq!(s.balance(&s.flat), 3 * SHARE);
    assert_eq!(s.balance(&s.ravi), 600 * UNIT);
    fails(s.client().try_pay_in(&0), Error::NothingOwed);
}

#[test]
fn the_handover_pays_the_leaver_and_leaves_the_pot_alone() {
    let s = paid();
    s.ready();
    let (ravi, asha, pot) = (s.balance(&s.ravi), s.balance(&s.asha), s.balance(&s.flat));

    s.client().take_over(&0, &s.asha, &SHARE);

    assert_eq!(s.balance(&s.ravi), ravi + SHARE);
    assert_eq!(s.balance(&s.asha), asha - SHARE);
    assert_eq!(s.balance(&s.flat), pot);
    assert_eq!(s.client().pot(), 3 * SHARE);
    let share = s.share(0);
    assert_eq!(share.holder, s.asha);
    assert_eq!(share.name, name(&s.env, "Asha"));
    assert!(!share.leaving && share.approved.is_none());
    let line = s.client().flat().history.get_unchecked(0);
    assert_eq!(line.kind, Kind::Handover);
    assert_eq!(
        (line.from, line.to, line.amount),
        (s.ravi.clone(), s.asha.clone(), SHARE)
    );
    assert_eq!(line.from_name, name(&s.env, "Ravi"));
    // The same approval cannot be used again.
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::NotApproved,
    );
}

/// The newcomer's signature is the only one the handover needs, and it names the share and amount.
#[test]
fn only_the_newcomer_signs_the_handover() {
    let s = paid();
    s.ready();
    s.client().take_over(&0, &s.asha, &SHARE);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.asha);
}

#[test]
fn nobody_else_can_sign_for_the_newcomer() {
    let s = paid();
    s.ready();
    // Real authorization checks, with no signatures supplied.
    s.env.set_auths(&[]);
    assert!(s.client().try_take_over(&0, &s.asha, &SHARE).is_err());
    assert_eq!(s.share(0).holder, s.ravi);
}

#[test]
fn each_action_belongs_to_one_person() {
    let s = paid();
    let c = s.client();
    let signer = |s: &Setup| s.env.auths()[0].0.clone();
    c.mark_leaving(&0);
    assert_eq!(signer(&s), s.ravi);
    c.approve(&0, &s.asha, &name(&s.env, "Asha"), &SHARE);
    assert_eq!(signer(&s), s.landlord);
    c.revoke_approval(&0);
    assert_eq!(signer(&s), s.landlord);
    c.claim(&1, &UNIT, &name(&s.env, "Broken chair"));
    assert_eq!(signer(&s), s.landlord);
    c.accept_claim(&1, &UNIT);
    assert_eq!(signer(&s), s.meera);
    c.cancel_leaving(&0);
    assert_eq!(signer(&s), s.ravi);
    c.release();
    assert_eq!(signer(&s), s.landlord);
}

#[test]
fn a_handover_needs_the_leaver_and_then_the_landlord() {
    let s = paid();
    let asha = name(&s.env, "Asha");
    fails(
        s.client().try_approve(&0, &s.asha, &asha, &SHARE),
        Error::NotLeaving,
    );
    s.client().mark_leaving(&0);
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::NotApproved,
    );
    fails(
        s.client().try_approve(&0, &s.ravi, &asha, &SHARE),
        Error::BadNewcomer,
    );
    fails(
        s.client().try_approve(&0, &s.landlord, &asha, &SHARE),
        Error::BadNewcomer,
    );
    fails(
        s.client().try_approve(&0, &s.asha, &asha, &(SHARE - 1)),
        Error::AmountChanged,
    );
    fails(
        s.client()
            .try_approve(&0, &s.asha, &name(&s.env, ""), &SHARE),
        Error::BadName,
    );
}

#[test]
fn an_approval_is_bound_to_the_newcomer_the_share_and_the_amount() {
    let s = paid();
    s.ready();
    s.client().mark_leaving(&1);
    fails(
        s.client().try_take_over(&0, &s.tom, &SHARE),
        Error::NotApproved,
    );
    fails(
        s.client().try_take_over(&1, &s.asha, &SHARE),
        Error::NotApproved,
    );
    fails(
        s.client().try_take_over(&0, &s.asha, &(SHARE - 1)),
        Error::AmountChanged,
    );
}

#[test]
fn withdrawing_the_approval_or_staying_stops_the_newcomer() {
    let s = paid();
    s.ready();
    s.client().revoke_approval(&0);
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::NotApproved,
    );
    fails(s.client().try_revoke_approval(&0), Error::NotApproved);

    s.client()
        .approve(&0, &s.asha, &name(&s.env, "Asha"), &SHARE);
    s.client().cancel_leaving(&0);
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::NotApproved,
    );
    fails(s.client().try_cancel_leaving(&0), Error::NotLeaving);
}

/// A deduction after the approval: the newcomer is never asked to pay for money that is gone.
#[test]
fn a_later_deduction_voids_the_approval() {
    let s = paid();
    s.ready();
    let fifty = 50 * UNIT;
    s.client().claim(&0, &fifty, &name(&s.env, "Cracked hob"));
    // Asking is already enough to stop the handover.
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::NotApproved,
    );
    fails(
        s.client()
            .try_approve(&0, &s.asha, &name(&s.env, "Asha"), &SHARE),
        Error::ClaimOpen,
    );

    s.client().accept_claim(&0, &fifty);
    assert_eq!(s.held(0), SHARE - fifty);
    assert_eq!(s.balance(&s.landlord), fifty);
    assert_eq!(s.balance(&s.flat), s.client().pot());
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::NotApproved,
    );
    fails(
        s.client()
            .try_approve(&0, &s.asha, &name(&s.env, "Asha"), &SHARE),
        Error::AmountChanged,
    );

    // Approved again at what is left, Asha pays that and can top the share back up.
    s.client()
        .approve(&0, &s.asha, &name(&s.env, "Asha"), &(SHARE - fifty));
    s.client().take_over(&0, &s.asha, &(SHARE - fifty));
    s.client().pay_in(&0);
    assert_eq!(s.held(0), SHARE);
    assert_eq!(s.client().pot(), 3 * SHARE);
    assert_eq!(s.balance(&s.asha), 1_000 * UNIT - SHARE);
}

#[test]
fn a_claim_moves_nothing_until_the_holder_accepts_that_amount() {
    let s = paid();
    let reason = name(&s.env, "Stained carpet");
    fails(
        s.client().try_claim(&0, &(SHARE + 1), &reason),
        Error::ClaimTooBig,
    );
    fails(s.client().try_claim(&0, &0, &reason), Error::ClaimTooBig);
    fails(s.client().try_accept_claim(&0, &UNIT), Error::NoClaim);
    s.client().claim(&0, &UNIT, &reason);
    assert_eq!(s.held(0), SHARE);
    s.client().claim(&0, &(2 * UNIT), &reason);
    fails(s.client().try_accept_claim(&0, &UNIT), Error::AmountChanged);
    s.client().withdraw_claim(&0);
    fails(s.client().try_withdraw_claim(&0), Error::NoClaim);
    fails(s.client().try_accept_claim(&0, &(2 * UNIT)), Error::NoClaim);
    assert_eq!(s.client().pot(), 3 * SHARE);
}

#[test]
fn nothing_locks_until_every_share_is_in() {
    let s = empty();
    s.client().pay_in(&0);
    fails(s.client().try_mark_leaving(&0), Error::NotFull);
    fails(
        s.client().try_claim(&0, &UNIT, &name(&s.env, "x")),
        Error::NotFull,
    );
    // The flat never fills, so Ravi takes the money back.
    s.client().refund(&0);
    assert_eq!(s.env.auths()[0].0, s.ravi);
    assert_eq!(s.balance(&s.ravi), 1_000 * UNIT);
    assert_eq!(s.client().pot(), 0);
    fails(s.client().try_refund(&0), Error::NothingToReturn);
}

#[test]
fn a_filling_flat_cannot_be_emptied_by_a_stranger() {
    let s = empty();
    s.client().pay_in(&0);
    s.env.set_auths(&[]);
    assert!(s.client().try_refund(&0).is_err());
    assert_eq!(s.held(0), SHARE);
}

#[test]
fn a_full_flat_is_locked_until_the_claim_window_has_passed() {
    let s = paid();
    fails(s.client().try_refund(&0), Error::TooEarly);
    s.at(LEASE + WINDOW - 1);
    fails(s.client().try_refund(&0), Error::TooEarly);
}

/// The landlord does nothing at all. Anyone can send every share home.
#[test]
fn a_landlord_who_never_acts_strands_nothing() {
    let s = paid();
    s.at(LEASE + WINDOW);
    s.env.set_auths(&[]);
    for seat in 0..3 {
        s.client().refund(&seat);
    }
    assert_eq!(s.client().pot(), 0);
    assert_eq!(s.balance(&s.flat), 0);
    for person in [&s.ravi, &s.meera, &s.tom] {
        assert_eq!(s.balance(person), 1_000 * UNIT);
    }
}

#[test]
fn an_open_claim_is_held_back_and_then_lapses() {
    let s = paid();
    s.client().claim(&0, &(100 * UNIT), &name(&s.env, "Walls"));
    s.at(LEASE + WINDOW);
    s.client().refund(&0);
    assert_eq!(s.held(0), 100 * UNIT);
    assert_eq!(s.balance(&s.ravi), 900 * UNIT);
    fails(s.client().try_refund(&0), Error::NothingToReturn);

    s.at(LEASE + 2 * WINDOW);
    fails(
        s.client().try_accept_claim(&0, &(100 * UNIT)),
        Error::NoClaim,
    );
    s.client().refund(&0);
    assert_eq!(s.balance(&s.ravi), 1_000 * UNIT);
    assert_eq!(s.share(0).claim, 0);
}

#[test]
fn deductions_agreed_at_the_end_come_off_what_goes_back() {
    let s = paid();
    s.at(LEASE + 1);
    s.client()
        .claim(&2, &(30 * UNIT), &name(&s.env, "Lost key"));
    s.client().accept_claim(&2, &(30 * UNIT));
    s.client().release();
    for seat in 0..3 {
        s.client().refund(&seat);
    }
    assert_eq!(s.balance(&s.tom), 970 * UNIT);
    assert_eq!(s.balance(&s.landlord), 30 * UNIT);
    assert_eq!(s.balance(&s.flat), 0);
}

#[test]
fn release_ends_the_lease_and_closes_claims() {
    let s = paid();
    s.ready();
    s.client().release();
    assert!(s.client().flat().released);
    assert_eq!(s.client().flat().lease_end, 100);
    fails(
        s.client().try_claim(&1, &UNIT, &name(&s.env, "x")),
        Error::ClaimsClosed,
    );
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::LeaseOver,
    );
    fails(s.client().try_mark_leaving(&1), Error::LeaseOver);
    fails(s.client().try_release(), Error::AlreadyReleased);
    s.client().refund(&0);
    assert_eq!(s.balance(&s.ravi), 1_000 * UNIT);
}

#[test]
fn the_lease_end_stops_handovers_and_the_window_stops_claims() {
    let s = paid();
    s.ready();
    s.at(LEASE);
    fails(
        s.client().try_take_over(&0, &s.asha, &SHARE),
        Error::LeaseOver,
    );
    fails(
        s.client()
            .try_approve(&0, &s.asha, &name(&s.env, "Asha"), &SHARE),
        Error::LeaseOver,
    );
    fails(s.client().try_pay_in(&0), Error::LeaseOver);
    s.client().claim(&1, &UNIT, &name(&s.env, "x"));
    s.at(LEASE + WINDOW);
    fails(
        s.client().try_claim(&1, &UNIT, &name(&s.env, "x")),
        Error::ClaimsClosed,
    );
}

/// The leaver must be able to receive the money before anyone else is asked to act.
#[test]
fn a_frozen_leaver_is_caught_when_they_mark_the_share() {
    let s = paid();
    s.asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    StellarAssetClient::new(&s.env, &s.token).set_authorized(&s.ravi, &false);
    fails(s.client().try_mark_leaving(&0), Error::CannotReceive);
    assert!(!s.share(0).leaving);
}

/// A classic account that does not exist, or has no trustline, cannot answer `balance`.
#[test]
fn a_holder_without_a_trustline_cannot_be_marked_leaving() {
    let s = empty();
    let bare = Address::from_str(
        &s.env,
        "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ",
    );
    let token = TokenClient::new(&s.env, &s.token);
    assert!(token.try_balance(&bare).is_err());
    let shares = vec![&s.env, new_share(&s.env, "Kim", &bare, SHARE)];
    let flat = s.env.register(
        FlatDeposit,
        (s.landlord.clone(), s.token.clone(), shares, LEASE, WINDOW),
    );
    // Put the flat past its first payment, which a bare account could not make itself.
    s.env.as_contract(&flat, || {
        let mut state = load(&s.env);
        state.full = true;
        save(&s.env, &state);
    });
    fails(
        FlatDepositClient::new(&s.env, &flat).try_mark_leaving(&0),
        Error::CannotReceive,
    );
}

#[test]
fn money_sent_by_mistake_can_be_returned_without_touching_shares() {
    let s = paid();
    fails(
        s.client().try_rescue(&s.token, &s.asha),
        Error::NothingToReturn,
    );
    TokenClient::new(&s.env, &s.token).transfer(&s.asha, &s.flat, &(5 * UNIT));
    s.client().rescue(&s.token, &s.asha);
    assert_eq!(s.balance(&s.asha), 1_000 * UNIT);
    assert_eq!(s.balance(&s.flat), 3 * SHARE);
}

#[test]
fn a_flat_must_be_set_up_sensibly() {
    let s = empty();
    let env = &s.env;
    let kim = Address::generate(env);
    let good = new_share(env, "Kim", &kim, SHARE);
    let build = |shares: Vec<NewShare>, end: u64, window: u64| {
        let id = Address::generate(env);
        accepts(env, &id, &s, shares, end, window)
    };
    assert!(build(vec![env, good.clone()], LEASE, WINDOW));
    assert!(!build(vec![env], LEASE, WINDOW));
    assert!(!build(vec![env, good.clone(), good.clone()], LEASE, WINDOW));
    assert!(!build(
        vec![env, new_share(env, "Kim", &kim, 0)],
        LEASE,
        WINDOW
    ));
    assert!(!build(
        vec![env, new_share(env, "Kim", &s.landlord, SHARE)],
        LEASE,
        WINDOW
    ));
    assert!(!build(
        vec![env, new_share(env, "", &kim, SHARE)],
        LEASE,
        WINDOW
    ));
    assert!(!build(vec![env, good.clone()], 100, WINDOW));
    assert!(!build(vec![env, good.clone()], LEASE, 0));
    assert!(!build(vec![env, good], LEASE, MAX_CLAIM_WINDOW + 1));
}

/// Whether the constructor accepts these terms.
fn accepts(
    env: &Env,
    id: &Address,
    s: &Setup,
    shares: Vec<NewShare>,
    end: u64,
    window: u64,
) -> bool {
    extern crate std;
    let args = (s.landlord.clone(), s.token.clone(), shares, end, window);
    let env = env.clone();
    let id = id.clone();
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
        env.register_at(&id, FlatDeposit, args);
    }))
    .is_ok()
}

#[test]
fn history_keeps_the_latest_lines() {
    let s = paid();
    let c = s.client();
    for _ in 0..(MAX_HISTORY + 2) {
        c.claim(&0, &1, &name(&s.env, "x"));
        c.accept_claim(&0, &1);
    }
    let history = c.flat().history;
    assert_eq!(history.len(), MAX_HISTORY);
    assert_eq!(c.pot(), 3 * SHARE - (MAX_HISTORY + 2) as i128);
}

#[test]
fn every_change_extends_the_storage_lifetime() {
    use soroban_sdk::testutils::storage::Instance as _;
    let s = empty();
    s.env.ledger().set_max_entry_ttl(3_110_400);
    s.client().keep_alive();
    let ttl = s
        .env
        .as_contract(&s.flat, || s.env.storage().instance().get_ttl());
    // At five seconds a ledger, well past the 120 days the event asks a lease to outlast.
    assert!(ttl >= 120 * DAY, "{ttl}");
}
