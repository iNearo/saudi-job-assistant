//! Rank extracted features only. Title and location gates remain authoritative in JS.
use serde_json::{json, Value};

// Mirrors HA.trackFit, including its strict fresh/entry split and year cutoffs.
fn fit(track: &str, level: &str, min: Option<u64>) -> f64 {
    if level == "unknown" {
        return 0.4;
    }
    let max = match track {
        "intern" => 0,
        "fresh" => 1,
        "entry" => 2,
        "mid" => 5,
        "senior" => 10,
        "lead" => u64::MAX,
        _ => return 0.0,
    };
    if min.is_some_and(|n| n >= max.saturating_add(2)) && track != "lead" {
        return 0.0;
    }
    match (track, level) {
        ("fresh", "entry") => match min {
            None => 0.5,
            Some(0..=1) => 0.2,
            _ => 0.0,
        },
        ("mid", "mid") if min.is_some_and(|n| !(2..=6).contains(&n)) => 0.5,
        (a, b) if a == b => 1.0,
        ("intern" | "entry", "fresh") | ("senior", "lead") => 0.35,
        ("fresh", "intern") => 0.3,
        ("entry", "mid") | ("lead", "senior") => 0.4,
        ("mid", "entry" | "senior") | ("senior", "mid") => 0.45,
        _ => 0.0,
    }
}

// Decimal strings preserve JS doubles at half-point rounding boundaries.
fn fraction(v: &Value) -> Option<f64> {
    let n = v.as_str()?.parse().ok()?;
    (0.0..=1.0).contains(&n).then_some(n)
}

pub fn run(q: &Value) -> Option<Value> {
    let tracks = q["tracks"].as_array()?;
    let mut track_id = tracks.first()?.as_str()?;
    let inferred = q["level"].as_str()?;
    let min = match q.get("min")? {
        Value::Null => None,
        n => Some(n.as_u64()?),
    };
    let mut level = 0.0;
    for track in tracks {
        let id = track.as_str()?;
        let f = fit(id, inferred, min);
        if f > level {
            level = f;
            track_id = id;
        }
    }
    let all = q["all"].as_bool()?;
    let title = match q.get("goalOk")? {
        Value::Bool(true) if !all => 1.0,
        Value::Bool(false) if !all && q["hasTitles"].as_bool()? => fraction(&q["overlap"])?,
        Value::Null | Value::Bool(_) => 0.5,
        _ => return None,
    };
    let mut location = match q.get("locOk")? {
        Value::Bool(true) => 1.0,
        Value::Null => 0.5,
        Value::Bool(false) => 0.1,
        _ => return None,
    };
    if q["remote"].as_bool()? {
        location = 1.0;
    }
    let skills = fraction(&q["skills"])?;
    let raw = 10.0 * (0.4 * title + 0.3 * level + 0.2 * skills + 0.1 * location);
    let cap = if q["excluded"].as_bool()? {
        1.0
    } else if level == 0.0 || q["goalOk"] == false || q["locOk"] == false {
        3.0
    } else if title < 0.2 {
        4.0
    } else {
        10.0
    };
    let score = raw.round().clamp(1.0, cap) as u8;
    let verdict = match score {
        7.. => "good",
        5.. => "maybe",
        _ => "weak",
    };
    Some(json!({"score": score, "trackId": track_id, "verdict": verdict,
        "parts": {"title": title, "level": level, "skills": skills, "location": location}}))
}
