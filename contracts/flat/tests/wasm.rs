//! The built wasm, deployed and driven as on a network. Run `stellar contract build` first.

mod built {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/flat.wasm");
}

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, String,
};

const UNIT: i128 = 10_000_000;

#[test]
fn the_built_wasm_does_the_handover_and_returns_the_deposit() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(100);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let money = TokenClient::new(&env, &asset.address());
    let [landlord, ravi, meera, tom, asha] = core::array::from_fn(|_| Address::generate(&env));
    for person in [&ravi, &meera, &tom, &asha] {
        StellarAssetClient::new(&env, &asset.address()).mint(person, &(1_000 * UNIT));
    }
    let share = |name: &str, holder: &Address| built::NewShare {
        name: String::from_str(&env, name),
        holder: holder.clone(),
        amount: 400 * UNIT,
    };
    let shares = vec![
        &env,
        share("Ravi", &ravi),
        share("Meera", &meera),
        share("Tom", &tom),
    ];
    // `register` runs the constructor outside a contract call, so the landlord's approval of it
    // is not the root of any call here. On a network it is the deploy transaction's signature.
    env.mock_all_auths_allowing_non_root_auth();
    let id = env.register(
        built::WASM,
        (landlord.clone(), asset.address(), shares, 1_000u64, 100u64),
    );
    env.mock_all_auths();
    let flat = built::Client::new(&env, &id);
    for seat in 0..3 {
        flat.pay_in(&seat);
    }

    flat.mark_leaving(&0);
    flat.approve(&0, &asha, &String::from_str(&env, "Asha"), &(400 * UNIT));
    flat.take_over(&0, &asha, &(400 * UNIT));

    assert_eq!(money.balance(&ravi), 1_000 * UNIT);
    assert_eq!(money.balance(&asha), 600 * UNIT);
    assert_eq!(money.balance(&id), 1_200 * UNIT);
    assert_eq!(flat.flat().shares.get_unchecked(0).holder, asha);
    assert_eq!(flat.flat().history.len(), 1);

    env.ledger().set_timestamp(1_100);
    for seat in 0..3 {
        flat.refund(&seat);
    }
    assert_eq!(money.balance(&id), 0);
    assert_eq!(money.balance(&asha), 1_000 * UNIT);
}
