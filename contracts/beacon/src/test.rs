#![cfg(test)]

use super::*;
use soroban_sdk::testutils::storage::Persistent as _;
use soroban_sdk::testutils::{Address as _, Events as _, Ledger as _};
use soroban_sdk::Event as _;

fn setup() -> (Env, BeaconClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(100);
    env.ledger().set_max_entry_ttl(TTL_EXTEND_TO + 1);
    let id = env.register(Beacon, ());
    let client = BeaconClient::new(&env, &id);
    let publisher = Address::generate(&env);
    (env, client, publisher)
}

#[test]
fn numbers_updates_without_gaps() {
    let (env, client, publisher) = setup();
    assert_eq!(client.count(&publisher), 0);
    assert_eq!(client.beat(&publisher, &10), 1);
    env.ledger().set_sequence_number(107);
    assert_eq!(client.beat(&publisher, &20), 2);

    assert_eq!(client.count(&publisher), 2);
    assert_eq!(
        client.update(&publisher, &1),
        Some(Update {
            ledger: 100,
            tone: 10
        })
    );
    assert_eq!(
        client.update(&publisher, &2),
        Some(Update {
            ledger: 107,
            tone: 20
        })
    );
    assert_eq!(client.update(&publisher, &3), None);
}

#[test]
fn publishers_are_numbered_separately() {
    let (env, client, first) = setup();
    let second = Address::generate(&env);
    client.beat(&first, &1);
    client.beat(&first, &2);
    assert_eq!(client.beat(&second, &3), 1);
}

#[test]
fn publishes_the_number_in_the_event() {
    let (env, client, publisher) = setup();
    client.beat(&publisher, &42);
    let expected = Beat {
        publisher,
        n: 1,
        tone: 42,
    };
    assert_eq!(env.events().all(), [expected.to_xdr(&env, &client.address)]);
}

#[test]
fn requires_the_publisher_to_sign() {
    let env = Env::default();
    let id = env.register(Beacon, ());
    let client = BeaconClient::new(&env, &id);
    let publisher = Address::generate(&env);
    assert!(client.try_beat(&publisher, &1).is_err());
    assert_eq!(client.count(&publisher), 0);
}

#[test]
fn rejects_a_tone_off_the_wheel_without_using_a_number() {
    let (_env, client, publisher) = setup();
    assert_eq!(
        client.try_beat(&publisher, &TONES),
        Err(Ok(Error::ToneOutOfRange.into()))
    );
    assert_eq!(client.count(&publisher), 0);
}

#[test]
fn keeps_updates_alive_for_months() {
    let (env, client, publisher) = setup();
    client.beat(&publisher, &1);
    env.as_contract(&client.address, || {
        let ttl = env
            .storage()
            .persistent()
            .get_ttl(&DataKey::Update(publisher.clone(), 1));
        assert_eq!(ttl, TTL_EXTEND_TO);
    });
}
