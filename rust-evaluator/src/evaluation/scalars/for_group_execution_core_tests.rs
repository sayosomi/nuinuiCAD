use std::collections::HashMap;

use super::for_group_execution_core::{
    ForGroupExecutionEnvironment, ForGroupExecutionPlan, ForGroupExecutionRunOutcome, LoopRead,
};

#[test]
fn commits_multiple_carries_from_one_iteration_snapshot() {
    let mut environment = ForGroupExecutionEnvironment::new(HashMap::from([
        ("a".to_owned(), 1.0),
        ("b".to_owned(), 2.0),
    ]));
    let plan = ForGroupExecutionPlan {
        loop_scope_id: "scope:loop".to_owned(),
        iteration_binding_id: "binding:iteration:i".to_owned(),
        iteration_values: vec![0.0],
        iteration_value_overrides: vec![],
        generated_statements: vec![()],
    };
    environment
        .run(&plan, |environment, context| {
            assert_eq!(
                environment.read(context.iteration_binding_id),
                Some(LoopRead::Iteration(0.0))
            );
            let value_a = match environment.read("b") {
                Some(LoopRead::Slot(value)) => value,
                _ => panic!("missing b snapshot"),
            };
            let value_b = match environment.read("a") {
                Some(LoopRead::Slot(value)) => value,
                _ => panic!("missing a snapshot"),
            };
            environment.commit("a", value_a)?;
            environment.commit("b", value_b)?;
            Ok(ForGroupExecutionRunOutcome::Completed)
        })
        .unwrap();
    assert_eq!(environment.final_values().get("a"), Some(&2.0));
    assert_eq!(environment.final_values().get("b"), Some(&1.0));
}

#[test]
fn empty_execution_preserves_seeded_initial_value() {
    let mut environment = ForGroupExecutionEnvironment::new(HashMap::new());
    environment.seed("carry", 7.0).unwrap();
    let plan = ForGroupExecutionPlan {
        loop_scope_id: "scope:empty".to_owned(),
        iteration_binding_id: "binding:iteration:i".to_owned(),
        iteration_values: vec![],
        iteration_value_overrides: vec![],
        generated_statements: vec![()],
    };
    environment
        .run(&plan, |_environment, _| {
            Ok(ForGroupExecutionRunOutcome::Completed)
        })
        .unwrap();
    assert_eq!(environment.final_values().get("carry"), Some(&7.0));
}

#[test]
fn iteration_binding_reads_exact_typed_override_and_remains_read_only() {
    use super::ForGroupExecutionError;
    use crate::evaluation::scalars::{ScalarEvaluation, ScalarType, ScalarValue};

    let expected = ScalarEvaluation::Ok {
        r#type: ScalarType::String,
        value: ScalarValue::String("a".to_owned()),
    };
    let mut environment = ForGroupExecutionEnvironment::new(HashMap::new());
    let plan = ForGroupExecutionPlan {
        loop_scope_id: "scope:collection".to_owned(),
        iteration_binding_id: "binding:iteration:item".to_owned(),
        iteration_values: vec![0.0],
        iteration_value_overrides: vec![Some(expected.clone())],
        generated_statements: vec![()],
    };

    environment
        .run(&plan, |environment, context| {
            assert_eq!(context.iteration_value, 0.0);
            assert_eq!(
                environment.read(context.iteration_binding_id),
                Some(LoopRead::TypedIteration(expected.clone()))
            );
            assert_eq!(
                environment.commit(context.iteration_binding_id, expected.clone()),
                Err(ForGroupExecutionError::ReadOnlyIterationBinding(
                    "binding:iteration:item".to_owned()
                ))
            );
            Ok(ForGroupExecutionRunOutcome::Completed)
        })
        .unwrap();
}

#[test]
fn visible_binding_snapshot_matches_current_iteration_carries_and_body_locals() {
    use crate::evaluation::scalars::{ScalarEvaluation, ScalarType, ScalarValue};

    let iteration_binding_id = "module:instance:iteration:i";
    let carry_binding_id = "module:instance:carry:total";
    let local_binding_id = "module:instance:local:selected";
    let mut environment = ForGroupExecutionEnvironment::new(HashMap::from([
        (
            iteration_binding_id.to_owned(),
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(99.0),
            },
        ),
        (
            carry_binding_id.to_owned(),
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(5.0),
            },
        ),
    ]));
    let plan = ForGroupExecutionPlan {
        loop_scope_id: "scope:module:instance:loop".to_owned(),
        iteration_binding_id: iteration_binding_id.to_owned(),
        iteration_values: vec![2.0],
        iteration_value_overrides: vec![],
        generated_statements: vec![()],
    };

    environment
        .run(&plan, |environment, _| {
            let local = ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(11.0),
            };
            environment.declare_local(local_binding_id, local.clone())?;
            let snapshot = environment.visible_bindings();

            assert_eq!(
                snapshot.get(iteration_binding_id),
                Some(&LoopRead::Iteration(2.0))
            );
            assert_eq!(
                snapshot.get(carry_binding_id),
                Some(&LoopRead::Slot(ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(5.0),
                }))
            );
            assert_eq!(snapshot.get(local_binding_id), Some(&LoopRead::Slot(local)));
            for binding_id in [iteration_binding_id, carry_binding_id, local_binding_id] {
                assert_eq!(
                    snapshot.get(binding_id).cloned(),
                    environment.read(binding_id)
                );
            }
            Ok(ForGroupExecutionRunOutcome::Completed)
        })
        .unwrap();
}

#[test]
fn readonly_record_fields_are_visible_to_nested_frames_but_retire_on_error() {
    use super::for_group_execution_core::ForGroupExecutionError;

    let plan = |name: &str| ForGroupExecutionPlan {
        loop_scope_id: format!("for:{name}"),
        iteration_binding_id: format!("binding:iteration:{name}"),
        iteration_values: vec![0.0],
        iteration_value_overrides: vec![],
        generated_statements: vec![()],
    };
    let mut environment =
        ForGroupExecutionEnvironment::new(HashMap::from([("carry".to_owned(), 1)]));
    let result = environment.run(&plan("outer"), |environment, _| {
        environment
            .install_readonly_record_fields(HashMap::from([("outer.leaf".to_owned(), 7)]))?;
        assert_eq!(
            environment.read("outer.leaf"),
            Some(LoopRead::TypedIteration(7))
        );
        let inner = environment.run(&plan("inner"), |environment, _| {
            environment
                .install_readonly_record_fields(HashMap::from([("inner.leaf".to_owned(), 23)]))?;
            let visible = environment.visible_bindings();
            assert_eq!(
                visible.get("outer.leaf"),
                Some(&LoopRead::TypedIteration(7))
            );
            assert_eq!(
                visible.get("inner.leaf"),
                Some(&LoopRead::TypedIteration(23))
            );
            assert!(matches!(
                environment.declare_local("outer.leaf", 0),
                Err(ForGroupExecutionError::ReadOnlyIterationBinding(_))
            ));
            assert!(matches!(
                environment.seed("inner.leaf", 0),
                Err(ForGroupExecutionError::ReadOnlyIterationBinding(_))
            ));
            environment.commit("outer.leaf", 0)?;
            Ok(ForGroupExecutionRunOutcome::Completed)
        });
        assert_eq!(
            inner,
            Err(ForGroupExecutionError::ReadOnlyIterationBinding(
                "outer.leaf".to_owned()
            ))
        );
        assert_eq!(environment.read("inner.leaf"), None);
        assert_eq!(
            environment.read("outer.leaf"),
            Some(LoopRead::TypedIteration(7))
        );
        environment.install_readonly_record_fields(HashMap::from([("carry".to_owned(), 0)]))?;
        Ok(ForGroupExecutionRunOutcome::Completed)
    });
    assert_eq!(
        result,
        Err(ForGroupExecutionError::ReadOnlyIterationBinding(
            "carry".to_owned()
        ))
    );
    assert_eq!(environment.read("outer.leaf"), None);
    assert_eq!(environment.read("inner.leaf"), None);
    assert_eq!(
        environment.final_values(),
        HashMap::from([("carry".to_owned(), 1)])
    );
}

#[test]
fn retained_frame_reads_exact_original_slots_and_can_only_declare_admitted_locals() {
    use std::collections::{HashMap, HashSet};
    let mut environment = ForGroupExecutionEnvironment::new(HashMap::from([
        ("carry".into(), 7),
        ("unneeded".into(), 99),
    ]));
    let plan = ForGroupExecutionPlan {
        loop_scope_id: "loop".into(),
        iteration_binding_id: "i".into(),
        iteration_values: vec![1.0, 2.0],
        iteration_value_overrides: vec![],
        generated_statements: vec!["body"],
    };
    let mut retained = Vec::new();
    environment
        .run(&plan, |environment, context| {
            environment.declare_local("local", context.iteration_value as i32 * 10)?;
            retained.push(environment.retain_frame(
                &HashSet::from(["local".into(), "carry".into()]),
                &HashSet::from(["deferred".into()]),
            )?);
            if context.iteration_index == 1 {
                assert_eq!(retained[0].read("i"), Some(LoopRead::Iteration(1.0)));
                assert_eq!(retained[0].read("local"), Some(LoopRead::Slot(10)));
                assert_eq!(retained[0].read("carry"), Some(LoopRead::Slot(7)));
                assert_eq!(retained[0].read("unneeded"), None);
                assert_eq!(retained[0].read("deferred"), None);
                retained[0].declare_local("deferred", 42)?;
                assert_eq!(retained[0].read("deferred"), Some(LoopRead::Slot(42)));
                assert!(retained[0].declare_local("deferred", 43).is_err());
                assert!(retained[0].commit("carry", 99).is_err());
                assert!(retained[0].seed("carry", 99).is_err());
                assert!(retained[0]
                    .run(&plan, |_, _| Ok(ForGroupExecutionRunOutcome::Completed))
                    .is_err());
                assert_eq!(retained[1].read("deferred"), None);
                assert_eq!(environment.read("deferred"), None);
            }
            environment.commit("carry", context.iteration_value as i32 + 10)?;
            Ok(ForGroupExecutionRunOutcome::Completed)
        })
        .unwrap();
    assert_eq!(environment.final_values().get("carry"), Some(&12));
    assert!(environment
        .retain_frame(&HashSet::new(), &HashSet::new())
        .is_err());
}
