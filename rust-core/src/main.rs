use serde_json::{Value,json};
use std::io::{self,Read,Write};
fn main()->io::Result<()> {
    let exe=std::env::current_exe()?;
    let dir=exe.parent().ok_or(io::ErrorKind::NotFound)?;
    let origin=std::env::args().nth(1).unwrap_or_default();
    let config:Value=serde_json::from_slice(&std::fs::read(dir.join("com.inearo.tawzeef.json"))?)?;
    let id=origin.strip_prefix("chrome-extension://").and_then(|x|x.strip_suffix('/')).unwrap_or_default();
    if id.len()!=32 || !id.bytes().all(|c| (b'a'..=b'p').contains(&c)) || config["name"]!="com.inearo.tawzeef" || config["allowed_origins"]!=json!([origin]) {return Err(io::ErrorKind::PermissionDenied.into());}
    let mut input=io::stdin().lock();let mut output=io::stdout().lock();
    let mut header=[0;4];
    // sendNativeMessage starts one process per request. No sockets or inherited browser access.
    input.read_exact(&mut header)?;
    let len=u32::from_le_bytes(header) as usize;
    if !(1..=2_097_152).contains(&len) {return Err(io::ErrorKind::InvalidData.into());}
    let mut raw=vec![0;len];input.read_exact(&mut raw)?;
    let q=serde_json::from_slice(&raw).unwrap_or(Value::Null);
    let mut buf=serde_json::to_vec(&tawzeef_core::handle(&q,dir))?;
    if buf.len()>=1_048_576 {buf=serde_json::to_vec(&json!({"v":1,"ok":false,"error":"result too large"}))?;}
    output.write_all(&(buf.len() as u32).to_le_bytes())?;output.write_all(&buf)?;output.flush()
}
