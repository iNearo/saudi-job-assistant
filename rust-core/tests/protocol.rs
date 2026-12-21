use serde_json::json;
use tawzeef_core::handle;
#[test]
fn safety(){let p=std::path::Path::new(".");assert_eq!(handle(&json!({"v":1,"op":"guard","dry":true,"final":true}),p)["allow"],false);assert_eq!(handle(&json!({"v":1,"op":"guard","final":true}),p)["ok"],false);assert_eq!(handle(&json!({"v":1,"op":"dedupe","previousAt":15,"now":20,"days":180}),p)["blocked"],true);}
#[test]
fn text(){let p=std::path::Path::new(".");let r=handle(&json!({"v":1,"op":"ats","text":"سيرة <script>"}),p);assert!(r["html"].as_str().unwrap().contains("&lt;script&gt;"));let r=handle(&json!({"v":1,"op":"analyze","kind":"certificate","text":"\n الجامعة  2021\n SQL "}),p);assert_eq!(r["years"],json!([2021]));assert_eq!(r["skills"],json!(["SQL"]));}
#[test]
fn store(){let dir=std::env::temp_dir().join(format!("tawzeef-test-{}",std::process::id()));std::fs::create_dir(&dir).unwrap();for n in 1..=2 {let data=json!({"apps":{"a":{"at":n}},"roles":{},"companySites":{}});assert_eq!(handle(&json!({"v":1,"op":"save","data":data}),&dir)["ok"],true);assert_eq!(handle(&json!({"v":1,"op":"load"}),&dir)["data"],data);}assert_eq!(handle(&json!({"v":1,"op":"save","data":{"apps":[]}}),&dir)["ok"],false);std::fs::remove_file(dir.join("history.json")).unwrap();std::fs::remove_dir(dir).unwrap();}
