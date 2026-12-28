//! Host-neutral statement-for execution runner.
//!
//! The caller supplies opaque binding/version/statement identities and a body
//! callback. This module owns only frame lifetime and in-place outer carry;
//! it deliberately has no IPC, geometry, or evaluator dependency.

use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ForGroupExecutionPlan<Statement, Value> {
    pub(crate) loop_scope_id: String,
    pub(crate) iteration_binding_id: String,
    pub(crate) iteration_values: Vec<f64>,
    /// Optional typed values for the iteration binding. Numeric expansion
    /// values remain separate so generated occurrences keep their authored
    /// numeric indexes.
    pub(crate) iteration_value_overrides: Vec<Option<Value>>,
    pub(crate) generated_statements: Vec<Statement>,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum LoopRead<T> {
    Iteration(f64),
    TypedIteration(T),
    Slot(T),
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct ForGroupIterationContext<'a, Statement> {
    pub(crate) loop_scope_id: &'a str,
    pub(crate) iteration_binding_id: &'a str,
    pub(crate) iteration_index: usize,
    pub(crate) iteration_value: f64,
    pub(crate) statement: &'a Statement,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ForGroupExecutionError {
    NoActiveFrame,
    ReadOnlyIterationBinding(String),
    DuplicateLocalBinding(String),
    MissingRetainedBinding(String),
    InvalidRetainedOperation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ForGroupExecutionRunOutcome {
    Completed,
    Stopped,
}

#[derive(Debug)]
struct ActiveFrame<T> {
    loop_scope_id: String,
    iteration_binding_id: String,
    iteration_index: usize,
    iteration_value: f64,
    iteration_value_override: Option<T>,
    readonly_record_fields: HashMap<String, T>,
    locals: HashMap<String, T>,
}

/// A stack of Task 33-style lexical frames around one shared outer slot map.
/// Entering/leaving an iteration allocates/drops only the frame's locals.
#[derive(Debug)]
pub(crate) struct ForGroupExecutionEnvironment<T> {
    outer_slots: HashMap<String, T>,
    frames: Vec<ActiveFrame<T>>,
    retained_pending: Option<HashSet<String>>,
}

impl<T: Clone> ForGroupExecutionEnvironment<T> {
    pub(crate) fn new(initial_slots: HashMap<String, T>) -> Self {
        Self {
            outer_slots: initial_slots,
            frames: Vec::new(),
            retained_pending: None,
        }
    }

    /// Capture only compiler-selected slots plus the actual binder identities
    /// of the active frame chain. The detached owner can finish its selected
    /// local declarations, but cannot enter another loop or mutate carries.
    pub(crate) fn retain_frame(
        &self,
        required: &HashSet<String>,
        pending: &HashSet<String>,
    ) -> Result<Self, ForGroupExecutionError> {
        if self.frames.is_empty() || self.retained_pending.is_some() {
            return Err(ForGroupExecutionError::InvalidRetainedOperation);
        }
        for id in pending {
            if self.read(id).is_some() {
                return Err(ForGroupExecutionError::DuplicateLocalBinding(id.clone()));
            }
        }
        for id in required {
            if !pending.contains(id) && self.read(id).is_none() {
                return Err(ForGroupExecutionError::MissingRetainedBinding(id.clone()));
            }
        }
        let outer_slots = self
            .outer_slots
            .iter()
            .filter(|(id, _)| required.contains(*id))
            .map(|(id, value)| (id.clone(), value.clone()))
            .collect();
        let frames = self
            .frames
            .iter()
            .map(|frame| ActiveFrame {
                loop_scope_id: frame.loop_scope_id.clone(),
                iteration_binding_id: frame.iteration_binding_id.clone(),
                iteration_index: frame.iteration_index,
                iteration_value: frame.iteration_value,
                iteration_value_override: frame.iteration_value_override.clone(),
                readonly_record_fields: frame
                    .readonly_record_fields
                    .iter()
                    .filter(|(id, _)| required.contains(*id))
                    .map(|(id, value)| (id.clone(), value.clone()))
                    .collect(),
                locals: frame
                    .locals
                    .iter()
                    .filter(|(id, _)| required.contains(*id))
                    .map(|(id, value)| (id.clone(), value.clone()))
                    .collect(),
            })
            .collect();
        Ok(Self {
            outer_slots,
            frames,
            retained_pending: Some(pending.clone()),
        })
    }

    pub(crate) fn is_retained(&self) -> bool {
        self.retained_pending.is_some()
    }

    pub(crate) fn selected_frame_contexts(&self) -> Vec<(&str, &str, usize)> {
        self.frames
            .iter()
            .map(|frame| {
                (
                    frame.loop_scope_id.as_str(),
                    frame.iteration_binding_id.as_str(),
                    frame.iteration_index,
                )
            })
            .collect()
    }

    pub(crate) fn read(&self, binding_id: &str) -> Option<LoopRead<T>> {
        for frame in self.frames.iter().rev() {
            if binding_id == frame.iteration_binding_id {
                return Some(
                    frame
                        .iteration_value_override
                        .clone()
                        .map(LoopRead::TypedIteration)
                        .unwrap_or(LoopRead::Iteration(frame.iteration_value)),
                );
            }
            if let Some(value) = frame.readonly_record_fields.get(binding_id) {
                return Some(LoopRead::TypedIteration(value.clone()));
            }
            if let Some(value) = frame.locals.get(binding_id) {
                return Some(LoopRead::Slot(value.clone()));
            }
        }
        self.outer_slots
            .get(binding_id)
            .cloned()
            .map(LoopRead::Slot)
    }

    pub(crate) fn read_current_binder(&self, binding: &str) -> Option<LoopRead<&T>> {
        let frame = self
            .frames
            .last()
            .filter(|frame| frame.iteration_binding_id == binding)?;
        Some(
            frame
                .iteration_value_override
                .as_ref()
                .map(LoopRead::TypedIteration)
                .unwrap_or(LoopRead::Iteration(frame.iteration_value)),
        )
    }

    pub(crate) fn read_current_record_field(&self, binding_id: &str) -> Option<&T> {
        self.frames.last()?.readonly_record_fields.get(binding_id)
    }

    pub(crate) fn read_current_local(&self, binding_id: &str) -> Option<&T> {
        self.frames.last()?.locals.get(binding_id)
    }

    /// Snapshot the values visible through `read` without changing the frame
    /// stack. Later active frames overlay earlier frames and outer slots, so
    /// runtime adapters can preserve the same lexical precedence while
    /// resolving recursive expressions.
    pub(crate) fn visible_bindings(&self) -> HashMap<String, LoopRead<T>> {
        let mut bindings = self
            .outer_slots
            .iter()
            .map(|(binding_id, value)| (binding_id.clone(), LoopRead::Slot(value.clone())))
            .collect::<HashMap<_, _>>();
        for frame in &self.frames {
            bindings.insert(
                frame.iteration_binding_id.clone(),
                frame
                    .iteration_value_override
                    .clone()
                    .map(LoopRead::TypedIteration)
                    .unwrap_or(LoopRead::Iteration(frame.iteration_value)),
            );
            bindings.extend(
                frame
                    .readonly_record_fields
                    .iter()
                    .map(|(id, value)| (id.clone(), LoopRead::TypedIteration(value.clone()))),
            );
            bindings.extend(
                frame
                    .locals
                    .iter()
                    .map(|(binding_id, value)| (binding_id.clone(), LoopRead::Slot(value.clone()))),
            );
        }
        bindings
    }

    fn is_readonly_record_field(&self, binding_id: &str) -> bool {
        self.frames
            .iter()
            .any(|frame| frame.readonly_record_fields.contains_key(binding_id))
    }

    /// Install the compiler-authorized field values for this iteration, before its body runs.
    /// The scheduler can prepare these lazily when the iteration is actually entered.
    pub(crate) fn install_readonly_record_fields(
        &mut self,
        fields: HashMap<String, T>,
    ) -> Result<(), ForGroupExecutionError> {
        if self.is_retained() {
            return Err(ForGroupExecutionError::InvalidRetainedOperation);
        }
        if self.frames.is_empty() {
            return Err(ForGroupExecutionError::NoActiveFrame);
        }
        for id in fields.keys() {
            if self.read(id).is_some() {
                return Err(ForGroupExecutionError::ReadOnlyIterationBinding(id.clone()));
            }
        }
        self.frames
            .last_mut()
            .expect("active frame")
            .readonly_record_fields
            .extend(fields);
        Ok(())
    }

    pub(crate) fn declare_local(
        &mut self,
        binding_id: &str,
        value: T,
    ) -> Result<(), ForGroupExecutionError> {
        if self.is_readonly_record_field(binding_id) {
            return Err(ForGroupExecutionError::ReadOnlyIterationBinding(
                binding_id.to_owned(),
            ));
        }
        let Some(frame) = self.frames.last_mut() else {
            return Err(ForGroupExecutionError::NoActiveFrame);
        };
        if binding_id == frame.iteration_binding_id || frame.locals.contains_key(binding_id) {
            return Err(ForGroupExecutionError::DuplicateLocalBinding(
                binding_id.to_owned(),
            ));
        }
        if self
            .retained_pending
            .as_mut()
            .is_some_and(|pending| !pending.remove(binding_id))
        {
            return Err(ForGroupExecutionError::InvalidRetainedOperation);
        }
        frame.locals.insert(binding_id.to_owned(), value);
        Ok(())
    }

    pub(crate) fn seed(
        &mut self,
        binding_id: &str,
        value: T,
    ) -> Result<(), ForGroupExecutionError> {
        if self.is_retained() {
            return Err(ForGroupExecutionError::InvalidRetainedOperation);
        }
        if self.is_readonly_record_field(binding_id) {
            return Err(ForGroupExecutionError::ReadOnlyIterationBinding(
                binding_id.to_owned(),
            ));
        }
        self.outer_slots.insert(binding_id.to_owned(), value);
        Ok(())
    }

    pub(crate) fn commit(
        &mut self,
        binding_id: &str,
        value: T,
    ) -> Result<(), ForGroupExecutionError> {
        if self.is_retained() {
            return Err(ForGroupExecutionError::InvalidRetainedOperation);
        }
        let Some(frame) = self.frames.last() else {
            return Err(ForGroupExecutionError::NoActiveFrame);
        };
        if binding_id == frame.iteration_binding_id || self.is_readonly_record_field(binding_id) {
            return Err(ForGroupExecutionError::ReadOnlyIterationBinding(
                binding_id.to_owned(),
            ));
        }
        self.outer_slots.insert(binding_id.to_owned(), value);
        Ok(())
    }

    pub(crate) fn final_values(&self) -> HashMap<String, T> {
        self.outer_slots.clone()
    }

    pub(crate) fn run<Statement, F>(
        &mut self,
        plan: &ForGroupExecutionPlan<Statement, T>,
        mut execute_statement: F,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError>
    where
        F: FnMut(
            &mut Self,
            ForGroupIterationContext<'_, Statement>,
        ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError>,
    {
        if self.is_retained() {
            return Err(ForGroupExecutionError::InvalidRetainedOperation);
        }
        for (iteration_index, iteration_value) in plan.iteration_values.iter().copied().enumerate()
        {
            self.frames.push(ActiveFrame {
                loop_scope_id: plan.loop_scope_id.clone(),
                iteration_binding_id: plan.iteration_binding_id.clone(),
                iteration_index,
                iteration_value,
                iteration_value_override: plan
                    .iteration_value_overrides
                    .get(iteration_index)
                    .cloned()
                    .flatten(),
                readonly_record_fields: HashMap::new(),
                locals: HashMap::new(),
            });
            let outcome = (|| {
                for statement in &plan.generated_statements {
                    let frame = self
                        .frames
                        .last()
                        .expect("iteration frame must remain active");
                    let loop_scope_id = frame.loop_scope_id.clone();
                    let iteration_binding_id = frame.iteration_binding_id.clone();
                    let iteration_index = frame.iteration_index;
                    let iteration_value = frame.iteration_value;
                    let outcome = execute_statement(
                        self,
                        ForGroupIterationContext {
                            loop_scope_id: &loop_scope_id,
                            iteration_binding_id: &iteration_binding_id,
                            iteration_index,
                            iteration_value,
                            statement,
                        },
                    )?;
                    if outcome == ForGroupExecutionRunOutcome::Stopped {
                        return Ok(ForGroupExecutionRunOutcome::Stopped);
                    }
                }
                Ok(ForGroupExecutionRunOutcome::Completed)
            })();
            // Match Task 33's frame retirement even on callback failure.
            self.frames.pop();
            if outcome? == ForGroupExecutionRunOutcome::Stopped {
                return Ok(ForGroupExecutionRunOutcome::Stopped);
            }
        }
        Ok(ForGroupExecutionRunOutcome::Completed)
    }
}
