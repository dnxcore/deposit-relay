use soroban_sdk::{contractevent, Address};

#[contractevent]
pub struct PaidIn {
    #[topic]
    pub seat: u32,
    pub holder: Address,
    pub amount: i128,
}

#[contractevent]
pub struct LeavingChanged {
    #[topic]
    pub seat: u32,
    pub holder: Address,
    pub leaving: bool,
}

#[contractevent]
pub struct ApprovalChanged {
    #[topic]
    pub seat: u32,
    pub newcomer: Option<Address>,
    pub amount: i128,
}

/// The handover: the newcomer paid the leaver, and the share changed name.
#[contractevent]
pub struct TookOver {
    #[topic]
    pub seat: u32,
    pub from: Address,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct ClaimChanged {
    #[topic]
    pub seat: u32,
    /// Zero when the landlord withdraws the claim.
    pub amount: i128,
}

#[contractevent]
pub struct Deducted {
    #[topic]
    pub seat: u32,
    pub landlord: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Released {
    pub lease_end: u64,
}

#[contractevent]
pub struct Returned {
    #[topic]
    pub seat: u32,
    pub holder: Address,
    pub amount: i128,
}
