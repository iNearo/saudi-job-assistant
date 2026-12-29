use serde_json::{json, Value};

fn first(items: &Value, limit: usize) -> Option<String> {
    let s = items.as_array()?.iter().filter_map(Value::as_str).find(|s| !s.is_empty()).unwrap_or("");
    Some(s.chars().take(limit).collect())
}

pub fn run(q: &Value) -> Option<Value> {
    let f = &q["data"];
    let result = match q["kind"].as_str()? {
        "education" => {
            let years = f["years"].as_array()?;
            let cutoff = f["cutoff"].as_u64()?;
            let year = if years.is_empty() {
                f["otherYears"].as_array()?.iter().filter_map(Value::as_u64).filter(|y| *y <= cutoff).max()
            } else { years.iter().filter_map(Value::as_u64).max() };
            let gpa = f["gpa"].as_array()?.iter().filter_map(Value::as_str)
                .map(|s| s.replace(',', ".")).collect::<Vec<_>>().join("/");
            json!({"level":first(&f["levels"], 32)?, "major":first(&f["majors"],60)?,
                   "uni":first(&f["schools"],80)?, "grad":year.map(|y|y.to_string()).unwrap_or_default(), "gpa":gpa})
        }
        "role" => {
            let mut title = "";
            let mut employer = "";
            for item in f.as_array()? {
                let s = item["text"].as_str()?;
                if s.encode_utf16().count() > 90 || s.chars().filter(|c| c.is_ascii_alphabetic() || ('\u{600}'..='\u{6ff}').contains(c)).count() < 3 { continue; }
                let parts = item["parts"].as_array()?;
                if parts.len() >= 2 { title = parts[0].as_str()?; employer = parts[1].as_str()?; } else { title = s; }
                break;
            }
            let clip = |s: &str| String::from_utf16(&s.encode_utf16().take(60).collect::<Vec<_>>()).ok();
            json!({"title":clip(title)?,"employer":clip(employer)?})
        }
        "languages" => {
            let mut out = Vec::new();
            for row in f.as_array()? {
                let name = row["name"].as_str()?;
                let level = first(&row["levels"], 32)?;
                out.push(if level.is_empty() { name.to_owned() } else { format!("{name} ({level})") });
            }
            json!(out.join(" | "))
        }
        _ => return None,
    };
    Some(json!({"result": result}))
}