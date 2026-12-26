#![no_std]
//! A tap for the demo's test dollar. It is the token's admin, so anyone can get test money for a
//! new testnet account without any secret key living in the web page.
//!
//! Test money only: a real flat would use an existing stablecoin and no tap.

use soroban_sdk::{
    contract, contracterror, contractimpl, panic_with_error, symbol_short,
    token::StellarAssetClient, Address, Env, Symbol, Vec,
};

const TOKEN: Symbol = symbol_short!("token");
/// What one drip gives each account: 1,000 test dollars at seven decimals.
pub const DRIP: i128 = 1_000 * 10_000_000;
const MAX_ACCOUNTS: u32 = 8;
const DAY: u32 = 17_280;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    TooManyAccounts = 1,
}

#[contract]
pub struct Faucet;

#[contractimpl]
impl Faucet {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&TOKEN, &token);
        keep(&env);
    }

    /// Mints test dollars to each account. A classic account needs a trustline first.
    pub fn drip(env: Env, to: Vec<Address>) {
        if to.len() > MAX_ACCOUNTS {
            panic_with_error!(&env, Error::TooManyAccounts);
        }
        let token = StellarAssetClient::new(&env, &Self::token(env.clone()));
        for account in to.iter() {
            token.mint(&account, &DRIP);
        }
        keep(&env);
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&TOKEN).unwrap()
    }
}

fn keep(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max.saturating_sub(DAY), max);
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, token::TokenClient, vec};

    #[test]
    fn drips_to_every_account_listed() {
        let env = Env::default();
        env.mock_all_auths();
        let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let faucet = env.register(Faucet, (asset.address(),));
        StellarAssetClient::new(&env, &asset.address()).set_admin(&faucet);

        let (a, b) = (Address::generate(&env), Address::generate(&env));
        FaucetClient::new(&env, &faucet).drip(&vec![&env, a.clone(), b.clone()]);

        let token = TokenClient::new(&env, &asset.address());
        assert_eq!(token.balance(&a), DRIP);
        assert_eq!(token.balance(&b), DRIP);
    }

    #[test]
    fn refuses_a_long_list() {
        let env = Env::default();
        let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let faucet = env.register(Faucet, (asset.address(),));
        let mut to = Vec::new(&env);
        for _ in 0..9 {
            to.push_back(Address::generate(&env));
        }
        let result = FaucetClient::new(&env, &faucet).try_drip(&to);
        assert_eq!(result, Err(Ok(Error::TooManyAccounts.into())));
    }
}
