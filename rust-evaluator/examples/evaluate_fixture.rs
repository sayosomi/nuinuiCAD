use std::{
    env, fs,
    io::{self, Write},
    path::Path,
    time::Instant,
};

use nuinuicad_rust_evaluator::{evaluate_document, EvaluationInput};

// Test-only diagnostic sidecar. The parent gives this one process a reserved
// ID and directory. No input, output, file contents or environment dump is
// written, and IO here never determines the evaluation or its exit status.
const MAX_TRACE_BYTES: usize = 4096;

struct TimingTrace {
    output: fs::File,
    id: String,
    started: Instant,
    bytes: usize,
    incomplete: bool,
}

impl TimingTrace {
    fn from_env() -> Option<Self> {
        let directory = env::var_os("NUINUICAD_PARITY_CHILD_TRACE_DIR")?;
        let id = env::var("NUINUICAD_PARITY_CHILD_TRACE_ID").ok()?;
        let directory = Path::new(&directory);
        let (parent, ordinal) = id.strip_prefix("child-")?.split_once('-')?;
        let decimal =
            |s: &str| !s.is_empty() && s.len() <= 10 && s.bytes().all(|byte| byte.is_ascii_digit());
        if !directory.is_absolute() || !decimal(parent) || !decimal(ordinal) {
            return None;
        }
        let started = Instant::now();
        let output = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(directory.join(format!("extract-{id}.jsonl")))
            .ok()?;
        Some(Self {
            output,
            id,
            started,
            bytes: 0,
            incomplete: false,
        })
    }

    fn record(&mut self, phase: &'static str, state: &'static str) {
        if self.incomplete {
            return;
        }
        let line = format!(
            "{{\"version\":1,\"clock\":\"rust-monotonic-us\",\"us\":{},\"childId\":\"{}\",\"pid\":{},\"phase\":\"{}\",\"state\":\"{}\"}}\n",
            self.started.elapsed().as_micros(),
            self.id,
            std::process::id(),
            phase,
            state
        );
        if self.bytes + line.len() > MAX_TRACE_BYTES
            || self.output.write_all(line.as_bytes()).is_err()
        {
            self.incomplete = true;
        } else {
            self.bytes += line.len();
        }
    }
}

fn phase<T, E>(
    trace: &mut Option<TimingTrace>,
    name: &'static str,
    operation: impl FnOnce() -> Result<T, E>,
) -> Result<T, E> {
    if let Some(trace) = trace {
        trace.record(name, "start");
    }
    let result = operation();
    if let Some(trace) = trace {
        trace.record(name, if result.is_ok() { "end" } else { "throw" });
    }
    result
}

fn main() {
    let mut trace = TimingTrace::from_env();
    if let Some(trace) = &mut trace {
        trace.record("process", "start");
    }
    let result = run(&mut trace);
    if let Some(trace) = &mut trace {
        trace.record("process", if result.is_ok() { "end" } else { "throw" });
    }
    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn run(trace: &mut Option<TimingTrace>) -> Result<(), Box<dyn std::error::Error>> {
    let input_json = phase(trace, "read", || match env::args().nth(1) {
        Some(path) => fs::read_to_string(path),
        None => io::read_to_string(io::stdin()),
    })?;
    let input = phase(trace, "deserialize", || {
        serde_json::from_str::<EvaluationInput>(&input_json)
    })?;
    let payload = phase(trace, "evaluate", || evaluate_document(input))?;
    let output = phase(trace, "serialize", || serde_json::to_string(&payload))?;
    phase(trace, "stdout", || -> Result<(), io::Error> {
        println!("{output}");
        Ok(())
    })?;
    Ok(())
}
