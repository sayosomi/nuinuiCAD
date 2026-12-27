//! Explicit selected-consumer inspection. The evaluator's normal occurrence
//! materializer owns the index result; this collector never re-evaluates it.
use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::local_loop_inspection::bounded_json_bytes;
use super::types::{element_id, EvaluationState, GeometryInputTarget};

const MAX_BYTES: usize = 1_048_576;
const MAX_WORK: usize = 20_000;
const MAX_ADDRESSES: usize = 1_000;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Address {
    consumer_template_id: String,
    parameter_key: String,
    target_member_index: usize,
    target_template_id: String,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Selector {
    addresses: Vec<Address>,
}

pub(crate) struct GeneratedOccurrenceInputInspection {
    selector: Selector,
    addresses_by_slot: HashMap<(String, String, usize), usize>,
    selected: HashMap<(usize, String), Option<String>>,
    work: usize,
    overflow: bool,
}

impl GeneratedOccurrenceInputInspection {
    pub(super) fn parse(
        packet: &Value,
        inputs: &HashMap<String, HashMap<String, Vec<GeometryInputTarget>>>,
        elements: &[Value],
    ) -> Option<Self> {
        let packet = packet.as_object()?;
        if packet.len() != 2 || packet.get("mode")?.as_str()? != "generatedOccurrenceInputs" {
            return None;
        }
        let raw = packet.get("selector")?;
        bounded_json_bytes(raw, MAX_BYTES - 256)?;
        let selector = Selector::deserialize(raw).ok()?;
        if selector.addresses.is_empty()
            || selector.addresses.len() > MAX_ADDRESSES
            || elements.len() > MAX_WORK
        {
            return None;
        }
        let mut element_ids = HashSet::new();
        for element in elements {
            if let Some(id) = element_id(element) {
                if !element_ids.insert(id) {
                    return None;
                }
            }
        }
        let mut addresses_by_slot = HashMap::new();
        for (ordinal, address) in selector.addresses.iter().enumerate() {
            // Singleton direct carrier only. An aggregate needs its own
            // complete authored-member mapping before it can be admitted.
            if address.target_member_index != 0
                || address.consumer_template_id == address.target_template_id
                || address.parameter_key.is_empty()
                || !element_ids.contains(&address.consumer_template_id)
                || !element_ids.contains(&address.target_template_id)
            {
                return None;
            }
            let [target] = inputs
                .get(&address.consumer_template_id)?
                .get(&address.parameter_key)?
                .as_slice()
            else {
                return None;
            };
            if !matches!(target,GeometryInputTarget::ForGroupOccurrence{template_element_id,index:Some(_),..}
                if template_element_id==&address.target_template_id)
            {
                return None;
            }
            if addresses_by_slot
                .insert(
                    (
                        address.consumer_template_id.clone(),
                        address.parameter_key.clone(),
                        0,
                    ),
                    ordinal,
                )
                .is_some()
            {
                return None;
            }
        }
        Some(Self {
            selector,
            addresses_by_slot,
            selected: HashMap::new(),
            work: 0,
            overflow: false,
        })
    }

    pub(super) fn observe(
        &mut self,
        consumer_template_id: &str,
        runtime_consumer_id: &str,
        key: &str,
        member: usize,
        targets: &[GeometryInputTarget],
    ) {
        let Some(&ordinal) =
            self.addresses_by_slot
                .get(&(consumer_template_id.to_owned(), key.to_owned(), member))
        else {
            return;
        };
        if self.overflow {
            return;
        }
        self.work += 1;
        if self.work > MAX_WORK {
            self.overflow = true;
            self.selected.clear();
            return;
        }
        let chosen = match targets {
            [GeometryInputTarget::Drawable { element_id, .. }] => Some(element_id.clone()),
            _ => None,
        };
        self.selected
            .entry((ordinal, runtime_consumer_id.to_owned()))
            .and_modify(|old| *old = None)
            .or_insert(chosen);
    }

    pub(super) fn result(&self, state: &EvaluationState) -> Value {
        let unavailable = || json!({"selector":self.selector,"status":"unavailable","rows":[]});
        if self.overflow
            || state
                .for_group_generated_rows
                .len()
                .saturating_add(self.work)
                > MAX_WORK
        {
            return unavailable();
        }
        let consumers: HashSet<_> = self
            .selector
            .addresses
            .iter()
            .map(|a| a.consumer_template_id.as_str())
            .collect();
        let mut contexts: HashMap<&str, Vec<_>> = HashMap::new();
        let mut generated = HashMap::new();
        for row in &state.for_group_generated_rows {
            if generated
                .insert(row.generated_element_id.as_str(), row)
                .is_some()
            {
                return unavailable();
            }
            if consumers.contains(row.template_element_id.as_str()) {
                contexts
                    .entry(row.template_element_id.as_str())
                    .or_default()
                    .push(row);
            }
        }
        let mut rows = Vec::new();
        let mut resolved = 0;
        let base = unavailable();
        let Some(mut used_bytes) = bounded_json_bytes(&base, MAX_BYTES) else {
            return base;
        };
        let mut output_work = state
            .for_group_generated_rows
            .len()
            .saturating_add(self.work);
        for (ordinal, address) in self.selector.addresses.iter().enumerate() {
            let mut publish = |consumer: &str, path: Value| {
                if rows.len() >= MAX_WORK {
                    return false;
                }
                let target = self
                    .selected
                    .get(&(ordinal, consumer.to_owned()))
                    .and_then(|id| id.as_ref());
                let target_row = target
                    .and_then(|id| generated.get(id.as_str()))
                    .filter(|row| {
                        row.template_element_id == address.target_template_id
                            && state
                                .computed_geometry
                                .contains_key(&row.generated_element_id)
                    });
                let row = target_row.filter(|_| state.computed_geometry.contains_key(consumer));
                output_work = output_work
                    .saturating_add(1 + path.as_array().map_or(0, Vec::len))
                    .saturating_add(row.map_or(0, |target| target.occurrence_path.len()));
                if output_work > MAX_WORK {
                    return false;
                }
                let value = if let Some(target) = row {
                    resolved += 1;
                    json!({"addressIndex":ordinal,"runtimeConsumerId":consumer,"consumerOccurrencePath":path,
                        "status":"resolved","generatedElementId":target.generated_element_id,"targetOccurrencePath":target.occurrence_path})
                } else {
                    json!({"addressIndex":ordinal,"runtimeConsumerId":consumer,"consumerOccurrencePath":path,"status":"unavailable"})
                };
                let Some(bytes) =
                    bounded_json_bytes(&value, MAX_BYTES.saturating_sub(used_bytes + 1))
                else {
                    return false;
                };
                used_bytes += bytes + 1;
                rows.push(value);
                true
            };
            if let Some(calls) = contexts.get(address.consumer_template_id.as_str()) {
                for row in calls {
                    if !publish(&row.generated_element_id, json!(row.occurrence_path)) {
                        return unavailable();
                    }
                }
            } else if !publish(&address.consumer_template_id, json!([])) {
                return unavailable();
            }
        }
        let status = if resolved == 0 {
            "unavailable"
        } else if resolved == rows.len() {
            "complete"
        } else {
            "partial"
        };
        let result = json!({"selector":self.selector,"status":status,"rows":rows});
        if bounded_json_bytes(&result, MAX_BYTES).is_none() {
            unavailable()
        } else {
            result
        }
    }
}
