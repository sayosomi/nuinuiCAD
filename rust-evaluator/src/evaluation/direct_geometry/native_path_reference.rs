//! Instance-local immutable paths. Transport tokens address existing native
//! results; they are not assertions about the ancestry of caller geometry.
use serde_json::{json, Value};
use std::cell::RefCell;

const MAX_ENTRIES: usize = 4096;
const MAX_BYTES: usize = 8 * 1024 * 1024;
const MAX_PRIMITIVES: usize = 32768;

#[derive(Default)]
struct Store {
    nonce: Option<String>,
    disposed: bool,
    next_generation: u64,
    slots: Vec<Option<Entry>>,
    free: Vec<usize>,
    bytes: usize,
    primitives: usize,
}
struct Entry {
    generation: u64,
    geometry: Value,
    bytes: usize,
    primitives: usize,
}
thread_local! {
    static STORE: RefCell<Store> = RefCell::new(Store::default());
}
fn invalid() -> String {
    "Invalid or retired native path reference".to_owned()
}
fn canonical_nonce(nonce: &str) -> bool {
    nonce.len() == 32
        && nonce
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn decimal<T: std::str::FromStr + ToString>(text: &str) -> Result<T, String> {
    let value: T = text.parse().map_err(|_| invalid())?;
    if value.to_string() != text {
        return Err(invalid());
    }
    Ok(value)
}
impl Store {
    fn initialize(&mut self, nonce: String) -> Result<Value, String> {
        if self.nonce.is_some() || self.disposed || !canonical_nonce(&nonce) {
            return Err(invalid());
        }
        self.nonce = Some(nonce);
        Ok(json!({}))
    }
    fn require(&self, nonce: &str) -> Result<(), String> {
        if self.disposed || self.nonce.as_deref() != Some(nonce) {
            return Err(invalid());
        }
        Ok(())
    }
    fn try_insert(&mut self, geometry: &Value) -> Result<Option<Value>, String> {
        let nonce = self.nonce.as_deref().ok_or_else(invalid)?;
        self.require(nonce)?;
        // Called exclusively with a native-produced canonical result.
        let bytes = serde_json::to_vec(geometry)
            .map_err(|e| e.to_string())?
            .len();
        let primitives = geometry["segments"].as_array().ok_or_else(invalid)?.len();
        let next_bytes = self.bytes.checked_add(bytes).ok_or_else(invalid)?;
        let next_primitives = self
            .primitives
            .checked_add(primitives)
            .ok_or_else(invalid)?;
        if (self.free.is_empty() && self.slots.len() >= MAX_ENTRIES)
            || next_bytes > MAX_BYTES
            || next_primitives > MAX_PRIMITIVES
        {
            return Ok(None);
        }
        let generation = self.next_generation.checked_add(1).ok_or_else(invalid)?;
        let slot = self.free.pop().unwrap_or(self.slots.len());
        let entry = Entry {
            generation,
            geometry: geometry.clone(),
            bytes,
            primitives,
        };
        if slot == self.slots.len() {
            self.slots.push(Some(entry));
        } else {
            self.slots[slot] = Some(entry);
        }
        self.bytes = next_bytes;
        self.primitives = next_primitives;
        self.next_generation = generation;
        Ok(Some(
            json!({"kind":"nativeRef","instance":nonce,"slot":slot.to_string(),"generation":generation.to_string()}),
        ))
    }
    #[cfg(test)]
    fn insert(&mut self, geometry: &Value) -> Result<Value, String> {
        self.try_insert(geometry)?
            .ok_or_else(|| "Native path retention capacity exceeded".into())
    }
    fn locate(&self, instance: &str, slot: &str, generation: &str) -> Result<usize, String> {
        self.require(instance)?;
        let slot: usize = decimal(slot)?;
        let generation: u64 = decimal(generation)?;
        let entry = self
            .slots
            .get(slot)
            .and_then(Option::as_ref)
            .ok_or_else(invalid)?;
        if entry.generation != generation {
            return Err(invalid());
        }
        Ok(slot)
    }
    fn read(&self, instance: &str, slot: &str, generation: &str) -> Result<Value, String> {
        let slot = self.locate(instance, slot, generation)?;
        Ok(self.slots[slot]
            .as_ref()
            .ok_or_else(invalid)?
            .geometry
            .clone())
    }
    fn release(&mut self, instance: &str, slot: &str, generation: &str) -> Result<Value, String> {
        let slot = self.locate(instance, slot, generation)?;
        let entry = self.slots[slot].take().ok_or_else(invalid)?;
        self.bytes -= entry.bytes;
        self.primitives -= entry.primitives;
        self.free.push(slot);
        Ok(json!({}))
    }
    fn stats(&self, nonce: &str) -> Result<Value, String> {
        self.require(nonce)?;
        Ok(
            json!({"entries":self.slots.len()-self.free.len(),"bytes":self.bytes,"primitives":self.primitives}),
        )
    }
    fn dispose(&mut self, nonce: &str) -> Result<Value, String> {
        self.require(nonce)?;
        self.slots = Vec::new();
        self.free = Vec::new();
        self.bytes = 0;
        self.primitives = 0;
        self.disposed = true;
        Ok(json!({}))
    }
}
pub(super) fn initialize(nonce: String) -> Result<Value, String> {
    STORE.with(|s| s.borrow_mut().initialize(nonce))
}
pub(super) fn try_insert(geometry: &Value) -> Result<Option<Value>, String> {
    STORE.with(|s| s.borrow_mut().try_insert(geometry))
}
pub(super) fn read(instance: &str, slot: &str, generation: &str) -> Result<Value, String> {
    STORE.with(|s| s.borrow().read(instance, slot, generation))
}
pub(super) fn release(instance: &str, slot: &str, generation: &str) -> Result<Value, String> {
    STORE.with(|s| s.borrow_mut().release(instance, slot, generation))
}
pub(super) fn stats(nonce: &str) -> Result<Value, String> {
    STORE.with(|s| s.borrow().stats(nonce))
}
pub(super) fn dispose(nonce: &str) -> Result<Value, String> {
    STORE.with(|s| s.borrow_mut().dispose(nonce))
}

#[cfg(test)]
mod tests {
    use super::*;
    const A: &str = "0123456789abcdef0123456789abcdef";
    const B: &str = "fedcba9876543210fedcba9876543210";

    fn fixture() -> Value {
        json!({"kind":"offsetLine","length":2,"segments":[{"kind":"line","length":2}]})
    }
    fn fields(token: &Value) -> (&str, &str, &str) {
        (
            token["instance"].as_str().unwrap(),
            token["slot"].as_str().unwrap(),
            token["generation"].as_str().unwrap(),
        )
    }
    #[test]
    fn native_reference_slot_reuse_never_revives_retired_or_cross_instance_value() {
        let mut a = Store::default();
        let mut b = Store::default();
        let geometry = fixture();
        assert!(a.insert(&geometry).is_err());
        assert!(a.initialize("bad".to_owned()).is_err());
        a.initialize(A.to_owned()).unwrap();
        b.initialize(B.to_owned()).unwrap();
        assert!(a.initialize(B.to_owned()).is_err());
        let token = a.insert(&geometry).unwrap();
        let (id, slot, generation) = fields(&token);
        assert_eq!(a.read(id, slot, generation).unwrap(), geometry);
        assert!(a.read(id, "00", generation).is_err());
        assert!(a.read(id, slot, "0").is_err());
        b.insert(&geometry).unwrap();
        assert!(b.read(id, slot, generation).is_err());
        a.release(id, slot, generation).unwrap();
        assert!(a.read(id, slot, generation).is_err());
        assert!(a.release(id, slot, generation).is_err());
        let token2 = a.insert(&geometry).unwrap();
        assert_eq!(token["slot"], token2["slot"]);
        assert_ne!(token["generation"], token2["generation"]);
        assert!(a.read(id, slot, generation).is_err());
        let (id2, slot2, generation2) = fields(&token2);
        assert_eq!(a.read(id2, slot2, generation2).unwrap(), geometry);
        a.dispose(A).unwrap();
        assert!(a.read(id2, slot2, generation2).is_err());
        assert!(a.initialize(A.to_owned()).is_err());
        assert!(a.insert(&geometry).is_err());
    }

    #[test]
    fn native_reference_capacity_failure_never_evicts_live_values() {
        let mut store = Store::default();
        store.initialize(A.to_owned()).unwrap();
        let geometry = fixture();
        let first = store.insert(&geometry).unwrap();
        for _ in 1..MAX_ENTRIES {
            store.insert(&geometry).unwrap();
        }
        assert_eq!(store.stats(A).unwrap()["entries"], MAX_ENTRIES);
        assert!(store.insert(&geometry).is_err());
        assert!(store.try_insert(&geometry).unwrap().is_none());
        let (nonce, slot, generation) = fields(&first);
        assert_eq!(store.read(nonce, slot, generation).unwrap(), geometry);
        store.release(nonce, slot, generation).unwrap();
        assert!(store.insert(&geometry).is_ok());
        let mut store = Store::default();
        store.initialize(A.to_owned()).unwrap();
        let huge = json!({"segments":[{"label":"x".repeat(MAX_BYTES)}]});
        assert!(store.insert(&huge).is_err());
        assert_eq!(store.stats(A).unwrap()["entries"], 0);
        let huge = json!({"segments":vec![json!({}); MAX_PRIMITIVES+1]});
        assert!(store.insert(&huge).is_err());
        assert_eq!(store.stats(A).unwrap()["primitives"], 0);
        store.next_generation = u64::MAX;
        assert!(store.insert(&geometry).is_err());
        assert_eq!(store.stats(A).unwrap()["entries"], 0);
    }
}
