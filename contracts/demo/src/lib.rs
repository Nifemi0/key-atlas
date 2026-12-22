#![no_std]

use soroban_sdk::{contract, contractevent, contractimpl, contracttype, symbol_short, Address, Env, Symbol};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    Config,
    DormantPolicy,
    Balance(Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum StorageDurability {
    Persistent,
    Temporary,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StorageKeyV1 {
    #[topic]
    pub version: u32,
    #[topic]
    pub action: Symbol,
    pub durability: StorageDurability,
    pub key: DataKey,
}

#[contract]
pub struct StorageKeyDemo;

fn emit_persistent(env: &Env, action: Symbol, key: DataKey) {
    StorageKeyV1 {
        version: 1,
        action,
        durability: StorageDurability::Persistent,
        key,
    }
    .publish(env);
}

#[contractimpl]
impl StorageKeyDemo {
    pub fn initialize(env: Env, admin: Address, config: Symbol) {
        admin.require_auth();
        let admin_key = DataKey::Admin;
        let config_key = DataKey::Config;
        env.storage().persistent().set(&admin_key, &admin);
        emit_persistent(&env, symbol_short!("upsert"), admin_key);
        env.storage().persistent().set(&config_key, &config);
        emit_persistent(&env, symbol_short!("upsert"), config_key);
    }

    pub fn set_balance(env: Env, admin: Address, owner: Address, amount: i128) {
        admin.require_auth();
        let stored_admin: Address = env
            .storage()
            .persistent()
            .get(&DataKey::Admin)
            .expect("not initialized");
        if stored_admin != admin {
            panic!("not admin");
        }
        let key = DataKey::Balance(owner);
        env.storage().persistent().set(&key, &amount);
        emit_persistent(&env, symbol_short!("upsert"), key);
    }

    pub fn remove_balance(env: Env, admin: Address, owner: Address) {
        admin.require_auth();
        let stored_admin: Address = env
            .storage()
            .persistent()
            .get(&DataKey::Admin)
            .expect("not initialized");
        if stored_admin != admin {
            panic!("not admin");
        }
        let key = DataKey::Balance(owner);
        env.storage().persistent().remove(&key);
        emit_persistent(&env, symbol_short!("delete"), key);
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events};

    #[test]
    fn writes_emit_compatible_events() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(StorageKeyDemo, ());
        let client = StorageKeyDemoClient::new(&env, &contract_id);
        let admin = Address::generate(&env);
        let owner = Address::generate(&env);

        client.initialize(&admin, &Symbol::new(&env, "demo"));
        client.set_balance(&admin, &owner, &42);

        // The test environment exposes events from the latest top-level call.
        assert_eq!(env.events().all().events().len(), 1);
        env.as_contract(&contract_id, || {
            assert!(env.storage().persistent().has(&DataKey::Balance(owner)));
        });
    }
}
