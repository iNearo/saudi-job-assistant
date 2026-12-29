//! Additional veto only. No employer, URL, or applicant identifiers cross the bridge.
use serde_json::{json, Value};

// Only eligibility for the quick shortcut, not permission to submit.
pub fn readiness(q: &Value) -> Option<Value> {
    let fields = q["requirements"].as_array()?;
    let mut ready = true;
    for f in fields {
        ready &= match f["kind"].as_str()? {
            "checkbox" | "radio" => f["checked"].as_bool()?,
            "input" | "password" | "select" | "textarea" | "file" => f["filled"].as_bool()?,
            _ => false,
        };
    }
    Some(json!({"ready": ready}))
}

pub fn run(q: &Value) -> Option<Value> {
    let now = q["now"].as_f64()?;
    let cool = q["cool"].as_f64()?;
    let entries = q["entries"].as_array()?;
    if cool < 0.0 || entries.len() > 4096 { return None; }
    let mut blocked = false;
    for row in entries {
        let at = row["at"].as_f64()?;
        let same = row["same"].as_bool()?;
        let posted = match &row["posted"] {
            Value::Null => None,
            n => Some(n.as_f64()?),
        };
        blocked |= at == 0.0 || now - at < cool || (same && !posted.is_some_and(|t| t > at));
    }
    Some(json!({"blocked": blocked}))
}
