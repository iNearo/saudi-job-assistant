#[cfg(target_arch="wasm32")]
mod embedded;
pub mod skills;
mod rules;
mod edu;
mod score;
mod tailor;
use serde_json::{json, Value};
use std::{fs,io::Write,path::Path};

fn store(dir:&Path,data:&Value)->std::io::Result<()> {
    let tmp=dir.join(format!("history-{}.tmp",std::process::id()));
    let mut file=fs::OpenOptions::new().create_new(true).write(true).open(&tmp)?;
    let result=(|| {
        serde_json::to_writer(&mut file,data)?;
        file.flush()?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp,dir.join("history.json"))
    })();
    if result.is_err(){let _=fs::remove_file(tmp);}
    result
}
fn valid(data:&Value)->bool {
    data.as_object().is_some_and(|o|o.len()==3) && ["apps","companySites","roles"].iter().all(|&k| data[k].as_object().is_some_and(|m|m.values().all(Value::is_object)))
}
fn dispatch(q:&Value,dir:&Path)->Option<Value> {
    if q["v"]!=1 {return None;}
    let mut out=match q["op"].as_str()? {
        "ping"=>json!({"version":env!("CARGO_PKG_VERSION")}),
        "guard"=>{let dry=q["dry"].as_bool()?;let final_action=q["final"].as_bool()?;json!({"allow":!(dry && final_action)})},
        "dedupe"=>{let now=q["now"].as_u64()?;let prev=q["previousAt"].as_u64()?;let days=q["days"].as_u64()?;json!({"blocked":prev==0 || prev>now || now.saturating_sub(prev)<days.saturating_mul(86_400_000)})},
        "save"=>{let data=&q["data"];if !valid(data)||serde_json::to_vec(data).ok()?.len()>950_000{return None;}store(dir,data).ok()?;json!({})},
        "load"=>{let p=dir.join("history.json");if p.metadata().ok()?.len()>950_000{return None;}let d:Value=serde_json::from_slice(&fs::read(p).ok()?).ok()?;if !valid(&d){return None;}json!({"data":d})},
        "analyze"|"ats"=>{
            let raw=q["text"].as_str()?;
            if raw.trim().is_empty() || raw.len()>300_000{return None;}
            let text=raw.lines().map(|s|s.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|s|!s.is_empty()).collect::<Vec<_>>().join("\n");
            if q["op"]=="ats" {
                let safe=text.replace('&',"&amp;").replace('<',"&lt;").replace('>',"&gt;");
                let html=format!("<!doctype html><html dir=auto><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; style-src 'unsafe-inline'\"><title>ATS CV</title><style>@page{{size:A4;margin:16mm}}body{{font:11pt/1.45 Arial,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext}}</style><body>{safe}</body></html>");
                json!({"html":html})
            } else {
                if !matches!(q["kind"].as_str()?,"cv"|"certificate"){return None;}
                let mut years:Vec<u16>=text.split(|c:char|!c.is_ascii_digit()).filter_map(|n|n.parse::<u16>().ok()).filter(|n|(1900..=2100).contains(n)).collect();years.sort_unstable();years.dedup();
                let upper=text.to_uppercase();let words:std::collections::HashSet<_>=upper.split(|c:char|!c.is_alphanumeric()).collect();
                let skills:Vec<_>=["SQL","EXCEL","PYTHON","JAVA","RUST","JAVASCRIPT","SAP","AUTOCAD","PMP","ERP","CRM"].into_iter().filter(|k|words.contains(k)).collect();
                json!({"text":text,"years":years,"skills":skills})
            }
        },
        "skills"=>skills::skills(q)?,
        "rules"=>rules::run(q)?,
        "readiness"=>rules::readiness(q)?,
        "profile"=>edu::run(q)?,
        "score"=>score::run(q)?,
        "tailor"=>tailor::run(q)?,
        _=>return None
    };
    out["ok"]=json!(true);out["v"]=json!(1);Some(out)
}
pub fn handle(q:&Value,dir:&Path)->Value { dispatch(q,dir).unwrap_or_else(||json!({"v":1,"ok":false,"error":"invalid request or unavailable storage"})) }
