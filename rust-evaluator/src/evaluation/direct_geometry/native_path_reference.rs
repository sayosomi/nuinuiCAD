//! Instance-local immutable paths. Transport tokens address existing native
//! results; they are not assertions about the ancestry of caller geometry.
use super::{PathEndpoint, Point};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::cell::RefCell;

// Fixed-size records only. Share the store nonce and monotonically unique
// generation space, but never charge an ordinary receipt to offset quotas.
const MAX_CERTIFICATES: usize = 4096;
#[derive(Default)]
struct Certificates {
    slots: Vec<Option<Certificate>>,
    free: Vec<usize>,
}
struct Certificate {
    generation: u64,
    digest: [u8; 32],
    origin: OrdinaryOrigin,
}
#[derive(PartialEq)]
pub(super) enum OrdinaryOrigin {
    Primitive([u8; 32]),
    Edge([u8; 32]),
    Corner([u8; 32]),
    Bezier {
        operation: [u8; 32],
        handles: super::bezier_operation::Handles,
    },
    Join {
        inputs: [u8; 32],
    },
    Derived {
        legacy: Option<[u8; 32]>,
        operation: [u8; 32],
        output: [u8; 32],
    },
    Endpoint {
        source_generation: u64,
        start: bool,
        target: [u64; 2],
    },
}
#[derive(serde::Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct OrdinaryToken {
    instance: String,
    ordinary_slot: String,
    pub(super) generation: String,
}
// Hash the entire decoded Value, including signed zeros. Both the native
// projection and the strict wire decoder produce sorted object keys and
// binary64 numbers. Do not validate by remeasuring or normalizing angles.
pub(super) fn digest(path: &Value) -> Result<[u8; 32], String> {
    let bytes = serde_json::to_vec(path).map_err(|e| e.to_string())?;
    Ok(Sha256::digest(bytes).into())
}
pub(super) fn ordinary_join_origin(inputs: &Value) -> Result<OrdinaryOrigin, String> {
    Ok(OrdinaryOrigin::Join {
        inputs: digest(inputs)?,
    })
}
pub(super) fn ordinary_stats(instance: &str) -> Result<Value, String> {
    STORE.with(|cell| {
        let store = cell.borrow();
        store.require(instance)?;
        Ok(json!({"entries":store.ordinary.slots.len()-store.ordinary.free.len()}))
    })
}
pub(super) fn certify(result: &mut Value, origin: OrdinaryOrigin) -> Result<(), String> {
    certify_batch([(result, origin)], false)
}

// All fallible work precedes slot allocation, including generation overflow.
pub(super) fn certify_batch<const N: usize>(
    results: [(&mut Value, OrdinaryOrigin); N],
    required: bool,
) -> Result<(), String> {
    publish(results.into(), required, &[]).map(|_| ())
}

pub(super) fn publish(
    results: Vec<(&mut Value, OrdinaryOrigin)>,
    required: bool,
    retained: &[(&Value, &NativePathMeasurement, bool)],
) -> Result<Vec<Value>, String> {
    STORE.with(|cell| {
        let mut store = cell.borrow_mut();
        let store = &mut *store;
        let nonce = store.nonce.as_deref().ok_or_else(invalid)?;
        store.require(nonce)?;
        let pool = &store.ordinary;
        if pool.slots.len() - pool.free.len() + results.len() > MAX_CERTIFICATES {
            return if required {
                Err("Ordinary descendant certificate capacity exceeded".into())
            } else {
                Ok(Vec::new())
            };
        }
        store
            .next_generation
            .checked_add((results.len() + retained.len()) as u64)
            .ok_or_else(invalid)?;
        let mut digests = vec![[0; 32]; results.len()];
        for ((result, _), slot) in results.iter().zip(&mut digests) {
            *slot = digest(&result["path"])?;
        }
        // Reserve both quotas and the entire generation range before publishing.
        // insert_packet preflights retained bytes, primitives and slots. Once it
        // succeeds the ordinary tail has no fallible work left.
        let references = if retained.is_empty() {
            Vec::new()
        } else {
            let packet: Vec<_> = retained
                .iter()
                .map(|&(path, m, _)| (path, Some(m)))
                .collect();
            store
                .insert_packet(&packet, |i| retained[i].2, None)?
                .ok_or("Native path retention capacity exceeded")?
        };
        let nonce = &store.nonce;
        let pool = &mut store.ordinary;
        for ((result, origin), digest) in results.into_iter().zip(digests) {
            store.next_generation += 1;
            let generation = store.next_generation;
            let entry = Certificate {
                generation,
                digest,
                origin,
            };
            let slot = if let Some(slot) = pool.free.pop() {
                pool.slots[slot] = Some(entry);
                slot
            } else {
                pool.slots.push(Some(entry));
                pool.slots.len() - 1
            };
            result["certificate"] = json!({
                "instance":nonce,
                "ordinarySlot":slot.to_string(),
                "generation":generation.to_string()
            });
        }
        Ok(references)
    })
}
impl OrdinaryToken {
    fn locate<'a>(&self, store: &'a Store) -> Result<(usize, &'a Certificate), String> {
        store.require(&self.instance)?;
        let slot: usize = decimal(&self.ordinary_slot)?;
        let entry = store
            .ordinary
            .slots
            .get(slot)
            .and_then(Option::as_ref)
            .ok_or_else(invalid)?;
        if entry.generation != decimal::<u64>(&self.generation)? {
            return Err(invalid());
        }
        Ok((slot, entry))
    }
    // The exact operation digest already covers the original certificate
    // and its complete path. Only generation liveness needs a store lookup.
    pub(super) fn require_live(&self) -> Result<(), String> {
        STORE.with(|cell| self.locate(&cell.borrow()).map(|_| ()))
    }
    pub(super) fn bezier(
        &self,
        path: &Value,
        expected: Option<[u8; 32]>,
    ) -> Result<super::bezier_operation::Handles, String> {
        STORE.with(|cell| {
            let store = cell.borrow();
            let (_, entry) = self.locate(&store)?;
            match entry.origin {
                OrdinaryOrigin::Bezier { operation, handles }
                    if expected.map_or(true, |op| op == operation)
                        && entry.digest == digest(path)? =>
                {
                    Ok(handles)
                }
                _ => Err(invalid()),
            }
        })
    }
    pub(super) fn endpoint(
        &self,
        endpoint: &PathEndpoint,
        target: Point,
    ) -> Result<OrdinaryOrigin, String> {
        STORE.with(|cell| {
            Ok(OrdinaryOrigin::Endpoint {
                source_generation: self.locate(&cell.borrow())?.1.generation,
                start: matches!(endpoint, PathEndpoint::Start),
                target: [target.x.to_bits(), target.y.to_bits()],
            })
        })
    }
    // Only a proven legacy projection may feed another legacy replay.
    pub(super) fn verify_legacy(&self, path: &Value) -> Result<(), String> {
        STORE.with(|cell| {
            let store = cell.borrow();
            let (_, entry) = self.locate(&store)?;
            let expected = match &entry.origin {
                OrdinaryOrigin::Derived {
                    legacy: Some(raw), ..
                } => *raw,
                _ => entry.digest,
            };
            if expected != digest(path)? {
                return Err(invalid());
            }
            Ok(())
        })
    }
    pub(super) fn verify(
        &self,
        path: &Value,
        origin: Option<OrdinaryOrigin>,
    ) -> Result<(), String> {
        STORE.with(|cell| {
            let store = cell.borrow();
            let (_, entry) = self.locate(&store)?;
            if origin.is_some_and(|expected| expected != entry.origin)
                || entry.digest != digest(path)?
            {
                return Err(invalid());
            }
            Ok(())
        })
    }
    pub(super) fn release(&self) -> Result<Value, String> {
        STORE.with(|cell| {
            let mut store = cell.borrow_mut();
            let slot = self.locate(&store)?.0;
            store.ordinary.slots[slot] = None;
            store.ordinary.free.push(slot);
            Ok(json!({}))
        })
    }
}

const MAX_ENTRIES: usize = 4096;
const MAX_BYTES: usize = 8 * 1024 * 1024;
const MAX_PRIMITIVES: usize = 32768;

#[derive(Default)]
struct Store {
    nonce: Option<String>,
    disposed: bool,
    ordinary: Certificates,
    next_generation: u64,
    slots: Vec<Option<Entry>>,
    free: Vec<usize>,
    bytes: usize,
    primitives: usize,
}
struct Entry {
    // Operation digest and first generation of this atomic publication.
    exact_origin: Option<([u8; 32], u64)>,
    generation: u64,
    geometry: Value,
    measurement: Option<NativePathMeasurement>,
    offset_joined: bool,
    bytes: usize,
    primitives: usize,
}
// Receipt verification only. JSON numeric equality collapses signed zeros.
fn exact_value(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => {
            a.as_f64().map(f64::to_bits) == b.as_f64().map(f64::to_bits)
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| exact_value(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(k, v)| b.get(k).is_some_and(|w| exact_value(v, w)))
        }
        (Value::Null, Value::Null) => true,
        (Value::Bool(a), Value::Bool(b)) => a == b,
        (Value::String(a), Value::String(b)) => a == b,
        _ => false,
    }
}

impl PartialEq for NativePathProof {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Corner(a), Self::Corner(b)) => a == b,
            (Self::Extraction(a), Self::Extraction(b))
            | (Self::Endpoint(a), Self::Endpoint(b))
            | (Self::Edge(a), Self::Edge(b)) => exact_value(a, b),
            _ => false,
        }
    }
}
impl PartialEq for NativePathMeasurement {
    fn eq(&self, other: &Self) -> bool {
        self.reverse_sum == other.reverse_sum
            && self.proof == other.proof
            && self
                .contributions
                .iter()
                .map(|v| v.to_bits())
                .eq(other.contributions.iter().map(|v| v.to_bits()))
    }
}

/// Evidence of the originating native operation, never serialized to the SDK.
#[derive(Clone, Serialize)]
pub(super) enum NativePathProof {
    Extraction(Value),
    Endpoint(Value),
    Edge(Value),
    Corner([u8; 32]),
}
/// Exact native-origin public sum, independent of stored primitive lengths.
/// The order bit preserves the original binary64 sum through reversal.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NativePathMeasurement {
    pub contributions: Vec<f64>,
    pub reverse_sum: bool,
    // Receipt only. A new operation must not inherit its predecessor’s proof.
    #[serde(skip)]
    pub proof: Option<NativePathProof>,
}
impl NativePathMeasurement {
    fn valid_for(&self, geometry: &Value) -> bool {
        let Some(segments) = geometry["segments"].as_array() else {
            return false;
        };
        if self.contributions.len() != segments.len()
            || self.contributions.is_empty()
            || self
                .contributions
                .iter()
                .any(|n| !n.is_finite() || *n < 0.0)
        {
            return false;
        }
        let sum = if self.reverse_sum {
            self.contributions.iter().rev().sum::<f64>()
        } else {
            self.contributions.iter().sum::<f64>()
        };
        sum.is_finite() && geometry["length"].as_f64().map(f64::to_bits) == Some(sum.to_bits())
    }
    pub(super) fn reversed(&self) -> Self {
        Self {
            contributions: self.contributions.iter().rev().copied().collect(),
            reverse_sum: !self.reverse_sum,
            proof: None,
        }
    }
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
        Ok(self
            .try_insert_many(&[(geometry, None)])?
            .and_then(|mut values| values.pop()))
    }
    // Allocate the whole native result packet, or leave the store unchanged.
    // All validation and capacity/generation checks precede every slot write.
    fn try_insert_many(
        &mut self,
        items: &[(&Value, Option<&NativePathMeasurement>)],
    ) -> Result<Option<Vec<Value>>, String> {
        self.try_insert_many_with_origin(items, false)
    }
    fn try_insert_many_with_origin(
        &mut self,
        items: &[(&Value, Option<&NativePathMeasurement>)],
        offset_joined: bool,
    ) -> Result<Option<Vec<Value>>, String> {
        self.insert_packet(items, |_| offset_joined, None)
    }
    fn insert_packet(
        &mut self,
        items: &[(&Value, Option<&NativePathMeasurement>)],
        joined: impl Fn(usize) -> bool,
        origin: Option<[u8; 32]>,
    ) -> Result<Option<Vec<Value>>, String> {
        let nonce = self.nonce.as_deref().ok_or_else(invalid)?;
        self.require(nonce)?;
        if items.is_empty() || items.len() > MAX_ENTRIES {
            return Err(invalid());
        }
        let count = self.slots.len() - self.free.len();
        if count + items.len() > MAX_ENTRIES {
            return Ok(None);
        }
        let last_generation = self
            .next_generation
            .checked_add(items.len() as u64)
            .ok_or_else(invalid)?;
        let mut next_bytes = self.bytes;
        let mut next_primitives = self.primitives;
        let mut sizes = Vec::with_capacity(items.len());
        for (index, (geometry, measurement)) in items.iter().enumerate() {
            let offset_joined = joined(index);
            if offset_joined && geometry["kind"] != "joinedPath" {
                return Err(invalid());
            }
            let bytes = serde_json::to_vec(geometry)
                .map_err(|e| e.to_string())?
                .len();
            let primitives = geometry["segments"].as_array().ok_or_else(invalid)?.len();
            let bytes = if let Some(measurement) = measurement {
                if (!offset_joined && geometry["kind"] != "offsetLine")
                    || !measurement.valid_for(geometry)
                {
                    return Err(invalid());
                }
                let proof_bytes = measurement
                    .proof
                    .as_ref()
                    .map(serde_json::to_vec)
                    .transpose()
                    .map_err(|e| e.to_string())?
                    .map_or(0, |bytes| bytes.len());
                bytes
                    .checked_add(proof_bytes)
                    .ok_or_else(invalid)?
                    .checked_add(
                        serde_json::to_vec(measurement)
                            .map_err(|e| e.to_string())?
                            .len(),
                    )
                    .ok_or_else(invalid)?
            } else {
                bytes
            };
            let bytes = bytes
                .checked_add(
                    usize::from(offset_joined)
                        + origin.map_or(0, |_| std::mem::size_of::<([u8; 32], u64)>()),
                )
                .ok_or_else(invalid)?;
            next_bytes = next_bytes.checked_add(bytes).ok_or_else(invalid)?;
            next_primitives = next_primitives
                .checked_add(primitives)
                .ok_or_else(invalid)?;
            if next_bytes > MAX_BYTES || next_primitives > MAX_PRIMITIVES {
                return Ok(None);
            }
            sizes.push((bytes, primitives, offset_joined));
        }
        let mut tokens = Vec::with_capacity(items.len());
        for (index, ((geometry, measurement), (bytes, primitives, offset_joined))) in
            items.iter().zip(sizes).enumerate()
        {
            let generation = self.next_generation + index as u64 + 1;
            let slot = self.free.pop().unwrap_or(self.slots.len());
            let entry = Entry {
                exact_origin: origin.map(|digest| (digest, self.next_generation + 1)),
                generation,
                geometry: (*geometry).clone(),
                measurement: measurement.map(Clone::clone),
                offset_joined,
                bytes,
                primitives,
            };
            if slot == self.slots.len() {
                self.slots.push(Some(entry));
            } else {
                self.slots[slot] = Some(entry);
            }
            tokens.push(json!({"kind":"nativeRef","instance":nonce,"slot":slot.to_string(),"generation":generation.to_string()}));
        }
        self.bytes = next_bytes;
        self.primitives = next_primitives;
        self.next_generation = last_generation;
        Ok(Some(tokens))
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
    fn read_record(
        &self,
        instance: &str,
        slot: &str,
        generation: &str,
    ) -> Result<(Value, Option<NativePathMeasurement>), String> {
        let slot = self.locate(instance, slot, generation)?;
        let entry = self.slots[slot].as_ref().ok_or_else(invalid)?;
        Ok((entry.geometry.clone(), entry.measurement.clone()))
    }
    fn read(&self, instance: &str, slot: &str, generation: &str) -> Result<Value, String> {
        let slot = self.locate(instance, slot, generation)?;
        Ok(self.slots[slot]
            .as_ref()
            .ok_or_else(invalid)?
            .geometry
            .clone())
    }
    fn offset_joined(&self, instance: &str, slot: &str, generation: &str) -> Result<bool, String> {
        let slot = self.locate(instance, slot, generation)?;
        Ok(self.slots[slot].as_ref().ok_or_else(invalid)?.offset_joined)
    }
    fn verify_offset_joined(
        &self,
        instance: &str,
        slot: &str,
        generation: &str,
        receipt: &Value,
        measurement: Option<&NativePathMeasurement>,
    ) -> Result<Value, String> {
        let slot = self.locate(instance, slot, generation)?;
        let entry = self.slots[slot].as_ref().ok_or_else(invalid)?;
        if !entry.offset_joined
            || !exact_value(&entry.geometry, receipt)
            || entry.measurement.as_ref() != measurement
        {
            return Err("Native offset join receipt inconsistent with retained geometry".into());
        }
        Ok(json!({}))
    }
    fn verify_endpoint(
        &self,
        instance: &str,
        slot: &str,
        generation: &str,
        receipt: &Value,
        measurement: &NativePathMeasurement,
        offset_joined: bool,
    ) -> Result<Value, String> {
        let slot = self.locate(instance, slot, generation)?;
        let entry = self.slots[slot].as_ref().ok_or_else(invalid)?;
        if entry.offset_joined != offset_joined
            || !exact_value(&entry.geometry, receipt)
            || entry.measurement.as_ref() != Some(measurement)
        {
            return Err("Native endpoint receipt inconsistent with retained geometry".into());
        }
        Ok(json!({}))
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
        self.ordinary = Certificates::default();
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
pub(super) fn read_record(
    instance: &str,
    slot: &str,
    generation: &str,
) -> Result<(Value, Option<NativePathMeasurement>), String> {
    STORE.with(|s| s.borrow().read_record(instance, slot, generation))
}
pub(super) fn retain_packet(
    items: &[(&Value, Option<&NativePathMeasurement>)],
    joined: bool,
    origin: Option<[u8; 32]>,
) -> Result<Vec<Value>, String> {
    STORE
        .with(|s| s.borrow_mut().insert_packet(items, |_| joined, origin))?
        .ok_or_else(|| "Native path retention capacity exceeded".into())
}

pub(super) fn verify_exact(
    origin: [u8; 32],
    outputs: Vec<super::Object<super::exact_receipt::Output>>,
) -> Result<Value, String> {
    STORE.with(|cell| {
        let store = cell.borrow();
        let mut first = None;
        for (index, super::Object(output)) in outputs.into_iter().enumerate() {
            let super::WirePath::NativeRef {
                instance,
                slot,
                generation,
            } = output.reference.0
            else {
                return Err(invalid());
            };
            let slot = store.locate(&instance, &slot, &generation)?;
            let entry = store.slots[slot].as_ref().ok_or_else(invalid)?;
            let start = *first.get_or_insert(entry.generation);
            if entry.exact_origin != Some((origin, start))
                || Some(entry.generation) != start.checked_add(index as u64)
                || !exact_value(&entry.geometry, &json!(output.path))
                || entry.measurement != output.measurement.map(|m| m.0.native())
            {
                return Err(invalid());
            }
        }
        Ok(json!({}))
    })
}

pub(super) fn retain_derived<const N: usize>(
    items: [(&Value, &NativePathMeasurement); N],
    offset_joined: bool,
) -> Result<Vec<Value>, String> {
    let items = items.map(|(geometry, measurement)| (geometry, Some(measurement)));
    retain_packet(&items, offset_joined, None)
}
pub(super) fn offset_joined(instance: &str, slot: &str, generation: &str) -> Result<bool, String> {
    STORE.with(|s| s.borrow().offset_joined(instance, slot, generation))
}
pub(super) fn verify_offset_joined(
    instance: &str,
    slot: &str,
    generation: &str,
    receipt: &Value,
    measurement: Option<&NativePathMeasurement>,
) -> Result<Value, String> {
    STORE.with(|s| {
        s.borrow()
            .verify_offset_joined(instance, slot, generation, receipt, measurement)
    })
}
pub(super) fn verify_endpoint(
    instance: &str,
    slot: &str,
    generation: &str,
    receipt: &Value,
    measurement: &NativePathMeasurement,
    offset_joined: bool,
) -> Result<Value, String> {
    STORE.with(|s| {
        s.borrow().verify_endpoint(
            instance,
            slot,
            generation,
            receipt,
            measurement,
            offset_joined,
        )
    })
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

    #[test]
    fn measurement_checks_signed_contributions_and_nested_proofs() {
        let mut expected = NativePathMeasurement {
            contributions: vec![0.0, 1.0],
            reverse_sum: false,
            proof: Some(NativePathProof::Extraction(json!({"stations":[0.0,1.0]}))),
        };
        let mut changed = expected.clone();
        assert!(changed == expected);
        changed.contributions[0] = -0.0;
        assert!(changed != expected);
        expected.contributions[0] = -0.0;
        changed.proof = Some(NativePathProof::Extraction(json!({"stations":[-0.0,1.0]})));
        assert!(changed != expected);
        let geometry = json!({"segments":[{}],"length":0.0});
        let zero = NativePathMeasurement {
            contributions: vec![0.0],
            reverse_sum: false,
            proof: None,
        };
        assert!(zero.valid_for(&geometry));
        assert!(!zero.valid_for(&json!({"segments":[{}],"length":-0.0})));
    }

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
    fn offset_join_origin_is_store_owned_and_revalidated_on_slot_reuse() {
        let mut store = Store::default();
        store.initialize(A.to_owned()).unwrap();
        let offset = fixture();
        assert!(store
            .try_insert_many_with_origin(&[(&offset, None)], true)
            .is_err());
        assert_eq!(store.stats(A).unwrap()["entries"], 0);
        let mut joined = offset.clone();
        joined["kind"] = json!("joinedPath");
        let token = store
            .try_insert_many_with_origin(&[(&joined, None)], true)
            .unwrap()
            .unwrap()
            .pop()
            .unwrap();
        let (instance, slot, generation) = fields(&token);
        assert!(store.offset_joined(instance, slot, generation).unwrap());
        store.release(instance, slot, generation).unwrap();
        let replacement = store.insert(&offset).unwrap();
        let (instance2, slot2, generation2) = fields(&replacement);
        assert_eq!(slot, slot2);
        assert!(!store.offset_joined(instance2, slot2, generation2).unwrap());
        assert!(store.offset_joined(instance, slot, generation).is_err());
    }

    #[test]
    fn offset_joined_split_admits_both_measurements_and_origins_or_neither() {
        let mut store = Store::default();
        store.initialize(A.to_owned()).unwrap();
        let joined =
            json!({"kind":"joinedPath","length":3,"segments":[{"kind":"bezier","length":2}]});
        let measurement = NativePathMeasurement {
            contributions: vec![3.],
            reverse_sum: false,
            proof: None,
        };
        let invalid = NativePathMeasurement {
            contributions: vec![2.],
            reverse_sum: false,
            proof: None,
        };
        let item = (&joined, Some(&measurement));
        let pair = [item, item];
        assert!(store.try_insert_many(&pair).is_err());
        assert!(store
            .try_insert_many_with_origin(&[item, (&joined, Some(&invalid))], true)
            .is_err());
        store.next_generation = u64::MAX - 1;
        assert!(store.try_insert_many_with_origin(&pair, true).is_err());
        store.next_generation = 0;
        store.primitives = MAX_PRIMITIVES - 1;
        assert!(store
            .try_insert_many_with_origin(&pair, true)
            .unwrap()
            .is_none());
        assert_eq!(store.primitives, MAX_PRIMITIVES - 1);
        store.primitives = 0;
        let size = serde_json::to_vec(&joined).unwrap().len()
            + serde_json::to_vec(&measurement).unwrap().len()
            + 1;
        store.bytes = MAX_BYTES - 2 * size + 1;
        assert!(store
            .try_insert_many_with_origin(&pair, true)
            .unwrap()
            .is_none());
        assert_eq!(store.bytes, MAX_BYTES - 2 * size + 1);
        assert!(store.slots.is_empty());
        assert_eq!(store.next_generation, 0);
        store.bytes = 0;
        let tokens = store
            .try_insert_many_with_origin(&pair, true)
            .unwrap()
            .unwrap();
        assert_eq!(store.bytes, 2 * size);
        assert_ne!(tokens[0], tokens[1]);
        for token in &tokens {
            let (id, slot, generation) = fields(token);
            assert!(store.offset_joined(id, slot, generation).unwrap());
            let (path, stored) = store.read_record(id, slot, generation).unwrap();
            assert_eq!(path, joined);
            assert_eq!(stored.unwrap().contributions, measurement.contributions);
            assert!(store
                .verify_offset_joined(id, slot, generation, &joined, Some(&measurement))
                .is_ok());
            assert!(store
                .verify_offset_joined(id, slot, generation, &joined, Some(&invalid))
                .is_err());
            assert!(store
                .verify_offset_joined(id, slot, generation, &joined, None)
                .is_err());
            store.release(id, slot, generation).unwrap();
            assert!(store.read_record(id, slot, generation).is_err());
        }
        assert_eq!(store.bytes, 0);
    }

    #[test]
    fn native_reference_packet_rejects_invalid_measurement_and_generation_before_any_insert() {
        let mut store = Store::default();
        store.initialize(A.to_owned()).unwrap();
        let geometry = fixture();
        let correct = NativePathMeasurement {
            contributions: vec![2.],
            reverse_sum: false,
            proof: None,
        };
        let invalid = NativePathMeasurement {
            contributions: vec![1.],
            reverse_sum: false,
            proof: None,
        };
        assert!(store
            .try_insert_many(&[(&geometry, Some(&correct)), (&geometry, Some(&invalid))])
            .is_err());
        assert_eq!(store.stats(A).unwrap()["entries"], 0);
        store.next_generation = u64::MAX - 1;
        assert!(store
            .try_insert_many(&[(&geometry, Some(&correct)), (&geometry, Some(&correct))])
            .is_err());
        assert_eq!(store.stats(A).unwrap()["entries"], 0);
        let one = store
            .try_insert_many(&[(&geometry, Some(&correct))])
            .unwrap()
            .unwrap();
        assert_eq!(one.len(), 1);
        let (instance, slot, generation) = fields(&one[0]);
        let (actual, measurement) = store.read_record(instance, slot, generation).unwrap();
        assert_eq!(actual, geometry);
        assert_eq!(measurement.unwrap().contributions, correct.contributions);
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

    #[test]
    fn ordinary_generation_and_full_decoded_receipt_are_required() {
        use super::super::{construct, Geometry};
        let call = |request: Value| construct(serde_json::from_value::<Geometry>(request).unwrap());
        initialize(A.into()).unwrap();
        let join = json!({"op":"join","certificate":"ordinary","closed":false,"paths":[
            {"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10,"startAngleDeg":0,"endAngleDeg":0}
        ]});
        let a = call(join.clone()).unwrap();
        let b = call(join).unwrap();
        let moved = call(json!({"op":"ordinaryExtendTrim","certificate":a["certificate"],"path":a["path"],"endpoint":"start","target":[2,0]})).unwrap();
        assert_eq!(moved["path"]["length"], 8.);
        let mut verify = json!({"op":"ordinaryVerifyEndpoint","certificate":moved["certificate"],"path":moved["path"],"source":a["certificate"],"endpoint":"start","target":[2,0]});
        call(verify.clone()).unwrap();
        verify["source"] = b["certificate"].clone();
        assert!(call(verify.clone()).is_err());
        verify["source"] = a["certificate"].clone();
        verify["path"]["segments"][0]["length"] = json!(8.000000000000002);
        assert!(call(verify).is_err());
    }

    #[test]
    fn corner_generation_overflow_leaves_both_pools_unchanged() {
        use super::super::test_request;
        let run = |g| {
            let r = test_request(g);
            assert_eq!(r["ok"], true, "{r}");
            r["geometry"].clone()
        };
        initialize(A.into()).unwrap();
        let a = run(
            json!({"op":"certifiedPrimitive","construction":{"op":"polyline",
            "points":[[0,0],[100,0]],"closed":false}}),
        );
        let b = run(
            json!({"op":"certifiedPrimitive","construction":{"op":"segment",
            "start":[100,0],"end":[100,100]}}),
        );
        let corner = json!({"op":"retainedCorner","operation":{"sources":[a,b],
            "endpoints":["end","start"],"radius":10,"intersectionIndex":0}});
        STORE.with(|cell| cell.borrow_mut().next_generation = u64::MAX - 2);
        assert_eq!(test_request(corner.clone())["ok"], false);
        assert_eq!(stats(A).unwrap()["entries"], 0);
        assert_eq!(ordinary_stats(A).unwrap()["entries"], 2);
        STORE.with(|cell| {
            let mut store = cell.borrow_mut();
            assert_eq!(store.next_generation, u64::MAX - 2);
            store.next_generation = u64::MAX - 3;
        });
        assert_eq!(
            run(corner)["outputs"][2]["certificate"]["generation"],
            u64::MAX.to_string()
        );
        dispose(A).unwrap();
    }

    #[test]
    fn ordinary_split_reserves_both_slots_before_consuming_a_generation() {
        use super::super::construct;
        let call = |request: Value| construct(serde_json::from_value(request).unwrap());
        initialize(A.into()).unwrap();
        let join = json!({"op":"join","certificate":"ordinary","closed":false,"paths":[
            {"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10,"startAngleDeg":0,"endAngleDeg":0}
        ]});
        let source = call(join.clone()).unwrap();
        let split =
            json!({"op":"ordinaryDerive","operation":{"kind":"split","source":source,"at":[4,0]}});
        for _ in 1..MAX_CERTIFICATES - 1 {
            assert!(call(join.clone()).unwrap()["certificate"].is_object());
        }
        let generation = STORE.with(|cell| cell.borrow().next_generation);
        assert!(call(split).unwrap_err().contains("capacity"));
        assert_eq!(ordinary_stats(A).unwrap()["entries"], MAX_CERTIFICATES - 1);
        assert_eq!(
            call(join).unwrap()["certificate"]["generation"],
            (generation + 1).to_string()
        );
    }
}
