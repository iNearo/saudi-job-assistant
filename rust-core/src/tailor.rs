//! Select only indices into the existing CV. Fact checks and normalization stay in JS.
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

pub fn run(q: &Value) -> Option<Value> {
    let skills = q["skills"].as_array()?;
    let keys = q["keys"].as_array()?;
    let counts = q["counts"].as_array()?;
    if keys.len() != skills.len() || skills.len() > 60 || counts.len() > 12 {
        return None;
    }

    // Like JS Map, the last spelling wins a normalized collision. Only exact
    // copies of promoted skills are removed from the original-order tail.
    let mut by_key = HashMap::new();
    for (i, key) in keys.iter().enumerate() {
        by_key.insert(key.as_str()?, i);
    }
    let mut promoted = HashSet::new();
    let mut ranked = Vec::new();
    for key in q["first"].as_array()? {
        if let Some(&i) = by_key.get(key.as_str()?) {
            if promoted.insert(skills[i].as_str()?) {
                ranked.push(i);
            }
        }
    }
    let selection = if ranked.is_empty() {
        None
    } else {
        for (i, skill) in skills.iter().enumerate() {
            if !promoted.contains(skill.as_str()?) {
                ranked.push(i);
            }
        }
        Some(ranked)
    };

    let mut order = json!({});
    for row in q["orders"].as_array()? {
        let exp = match &row["exp"] {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            _ => return None,
        };
        let Ok(index) = exp.parse::<usize>() else { continue };
        if index.to_string() != exp || index >= counts.len() { continue; }
        let Some(items) = row["order"].as_array() else { continue };
        let count = counts[index].as_u64()?;
        if count > 12 { return None; }
        let mut chosen = Vec::new();
        for i in items.iter().filter_map(Value::as_u64) {
            if i < count && !chosen.contains(&i) {
                chosen.push(i);
            }
        }
        // Last nonempty proposal wins. Append omitted bullets in CV order.
        if !chosen.is_empty() {
            for i in 0..count {
                if !chosen.contains(&i) { chosen.push(i); }
            }
            order[exp] = json!(chosen);
        }
    }
    let gaps: Vec<_> = q["gaps"].as_array()?.iter().enumerate()
        .filter_map(|(i, gap)| gap.as_str().filter(|s| !s.is_empty()).map(|_| i))
        .take(6).collect();
    Some(json!({"skills": selection, "order": order, "gaps": gaps}))
}
