//! A beacon that numbers its updates.
//!
//! A view built from events alone cannot tell "nothing happened" from "I missed
//! it". This contract gives every publisher an unbroken 1, 2, 3, ... sequence, so
//! a capture that holds #3 and #5 shows by itself that #4 is missing. It also
//! keeps the ledger of each update in contract storage, which outlives the few
//! days that RPC keeps events.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env,
};

/// Ledgers close about every five seconds, so this is roughly 30 days.
const TTL_THRESHOLD: u32 = 518_400;
/// Roughly 120 days.
const TTL_EXTEND_TO: u32 = 2_073_600;
/// Tones are hues on a colour wheel.
pub const TONES: u32 = 360;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    ToneOutOfRange = 1,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// Number of the publisher's latest update.
    Count(Address),
    /// One update, by publisher and number.
    Update(Address, u32),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Update {
    /// Ledger in which the update was made.
    pub ledger: u32,
    pub tone: u32,
}

#[contractevent(topics = ["beat"], data_format = "map")]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Beat {
    #[topic]
    pub publisher: Address,
    pub n: u32,
    pub tone: u32,
}

#[contract]
pub struct Beacon;

#[contractimpl]
impl Beacon {
    /// Publishes the publisher's next update and returns its number.
    pub fn beat(env: Env, publisher: Address, tone: u32) -> u32 {
        publisher.require_auth();
        if tone >= TONES {
            panic_with_error!(&env, Error::ToneOutOfRange);
        }

        let n = Self::count(env.clone(), publisher.clone()) + 1;
        let storage = env.storage().persistent();
        let count_key = DataKey::Count(publisher.clone());
        let update_key = DataKey::Update(publisher.clone(), n);
        let update = Update {
            ledger: env.ledger().sequence(),
            tone,
        };

        storage.set(&count_key, &n);
        storage.set(&update_key, &update);
        storage.extend_ttl(&count_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        storage.extend_ttl(&update_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);

        Beat { publisher, n, tone }.publish(&env);
        n
    }

    /// Number of the publisher's latest update, or 0 if it has none.
    pub fn count(env: Env, publisher: Address) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::Count(publisher))
            .unwrap_or(0)
    }

    /// Update number `n` of the publisher, if it exists.
    pub fn update(env: Env, publisher: Address, n: u32) -> Option<Update> {
        env.storage()
            .persistent()
            .get(&DataKey::Update(publisher, n))
    }
}

mod test;
