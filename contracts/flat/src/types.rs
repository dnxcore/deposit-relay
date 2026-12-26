use soroban_sdk::{contracterror, contracttype, Address, String, Vec};

/// A share as the landlord sets it up: who, and how much of the deposit is theirs.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct NewShare {
    pub name: String,
    pub holder: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Share {
    pub name: String,
    pub holder: Address,
    /// The full share of the deposit, as agreed when the flat was set up.
    pub agreed: i128,
    /// What the contract holds for this share now. The pot is the sum of these.
    pub held: i128,
    pub leaving: bool,
    /// The landlord's yes: one newcomer, for this share, at one price. Cleared by anything that
    /// changes the share.
    pub approved: Option<Address>,
    pub approved_name: String,
    pub approved_amount: i128,
    /// A deduction the landlord has asked for, or zero. It moves no money until the share's
    /// holder accepts it.
    pub claim: i128,
    pub claim_reason: String,
}

#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(u32)]
pub enum Kind {
    Handover = 0,
    Deduction = 1,
    Refund = 2,
}

/// One line of the flat's history. `ledger` lets a page find the transaction that made it.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub kind: Kind,
    pub seat: u32,
    pub from: Address,
    pub from_name: String,
    pub to: Address,
    pub to_name: String,
    pub amount: i128,
    /// The landlord's reason, for a deduction. Empty otherwise.
    pub note: String,
    pub ledger: u32,
    pub at: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Flat {
    pub landlord: Address,
    pub token: Address,
    /// Seconds since 1970. Handovers stop here.
    pub lease_end: u64,
    /// How long after `lease_end` the landlord may still ask for a deduction.
    pub claim_window: u64,
    /// The landlord has signed the flat off: no new claims, shares can be returned now.
    pub released: bool,
    /// Every share has been paid in at least once, so the deposit is locked for the lease.
    pub full: bool,
    pub shares: Vec<Share>,
    pub history: Vec<Entry>,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    NoSuchShare = 1,
    BadShares = 2,
    BadName = 3,
    BadDates = 4,
    /// Not every flatmate has paid in yet.
    NotFull = 5,
    LeaseOver = 6,
    NothingOwed = 7,
    /// The account has no trustline for the token, or it is frozen.
    CannotReceive = 8,
    NotLeaving = 9,
    /// A deduction is waiting on this share. Settle or withdraw it first.
    ClaimOpen = 10,
    BadNewcomer = 11,
    NotApproved = 12,
    /// The amount signed for is not the amount the contract holds now.
    AmountChanged = 13,
    NoClaim = 14,
    ClaimTooBig = 15,
    ClaimsClosed = 16,
    NothingToReturn = 17,
    TooEarly = 18,
    AlreadyReleased = 19,
}
