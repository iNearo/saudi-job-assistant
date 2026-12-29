//! Skills match between a CV and many job ads in one call.
//! Arabic + English: both texts are normalised the same way (hamza / taa marbuta / alef maqsura / diacritics / «ال»),
//! skills are found by a lexicon of names and their other spellings («Excel», «اكسل», «MS Excel» → Excel),
//! and the generic words every ad has («requirements», «خبرة», «responsibilities») never count.
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

/// (shown name, weight, spellings). Weight 1 = a hard skill, 0.4 = a soft skill (counts, but less).
const LEXICON: &[(&str, f32, &[&str])] = &[
    // data / software
    ("SQL", 1.0, &["sql", "mysql", "postgresql", "postgres", "sql server", "tsql", "plsql"]),
    ("Python", 1.0, &["python", "بايثون"]),
    ("Java", 1.0, &["java", "جافا"]),
    ("JavaScript", 1.0, &["javascript", "js", "جافا سكربت", "جافاسكربت"]),
    ("TypeScript", 1.0, &["typescript"]),
    ("React", 1.0, &["react", "reactjs", "react js"]),
    ("Node.js", 1.0, &["nodejs", "node js"]),
    ("C#", 1.0, &["csharp"]),
    ("C++", 1.0, &["cplusplus"]),
    (".NET", 1.0, &["dotnet", "asp dotnet"]),
    ("PHP", 1.0, &["php", "laravel"]),
    ("HTML/CSS", 1.0, &["html", "css", "html5", "css3"]),
    ("Git", 1.0, &["git", "github", "gitlab"]),
    ("Linux", 1.0, &["linux", "لينكس"]),
    ("Cloud (AWS/Azure/GCP)", 1.0, &["aws", "azure", "gcp", "google cloud", "cloud computing", "الحوسبه السحابيه"]),
    ("Docker/Kubernetes", 1.0, &["docker", "kubernetes", "k8s"]),
    ("Networking", 1.0, &["networking", "ccna", "tcp ip", "الشبكات", "شبكات"]),
    ("Cybersecurity", 1.0, &["cybersecurity", "cyber security", "information security", "الامن السيبراني", "امن المعلومات", "soc", "siem"]),
    ("Power BI", 1.0, &["power bi", "powerbi"]),
    ("Tableau", 1.0, &["tableau"]),
    ("Excel", 1.0, &["excel", "ms excel", "microsoft excel", "اكسل", "الاكسل", "اكسيل"]),
    ("Microsoft Office", 1.0, &["ms office", "microsoft office", "office 365", "ms word", "powerpoint", "مايكروسوفت اوفيس", "الاوفيس", "اوفيس"]),
    ("Data analysis", 1.0, &["data analysis", "data analytics", "تحليل البيانات", "تحليل بيانات"]),
    ("Statistics", 1.0, &["statistics", "statistical", "الاحصاء", "احصاء"]),
    ("Machine learning", 1.0, &["machine learning", "deep learning", "ai", "artificial intelligence", "التعلم الالي", "الذكاء الاصطناعي"]),
    ("Dashboards & reporting", 1.0, &["dashboards", "dashboard", "reporting", "reports", "التقارير", "تقارير", "لوحات المعلومات"]),
    ("ERP", 1.0, &["erp", "oracle erp", "oracle"]),
    ("SAP", 1.0, &["sap", "sap fico", "sap mm", "s4hana"]),
    ("CRM / Salesforce", 1.0, &["crm", "salesforce", "hubspot", "dynamics 365"]),
    ("UI/UX", 1.0, &["ui ux", "ux", "figma", "user experience", "تجربه المستخدم"]),
    ("Technical support", 1.0, &["technical support", "it support", "helpdesk", "help desk", "الدعم الفني", "دعم فني"]),
    // finance
    ("Accounting", 1.0, &["accounting", "accountant", "المحاسبه", "محاسبه", "محاسب"]),
    ("IFRS", 1.0, &["ifrs"]),
    ("SOCPA / CPA / CMA", 1.0, &["socpa", "cpa", "cma", "acca", "زماله"]),
    ("Financial analysis", 1.0, &["financial analysis", "financial reporting", "financial statements", "التحليل المالي", "القوائم الماليه", "التقارير الماليه"]),
    ("Budgeting", 1.0, &["budgeting", "budget", "forecasting", "الميزانيه", "الموازنه"]),
    ("Audit", 1.0, &["audit", "auditing", "internal audit", "التدقيق", "المراجعه الداخليه", "مراجعه داخليه"]),
    ("Zakat & VAT", 1.0, &["vat", "zakat", "tax", "taxation", "الزكاه", "الضريبه", "ضريبه القيمه المضافه"]),
    ("Payroll", 1.0, &["payroll", "الرواتب", "مسيرات الرواتب"]),
    // HR / admin
    ("Recruitment", 1.0, &["recruitment", "recruiting", "recruiter", "talent acquisition", "الاستقطاب", "استقطاب المواهب"]),
    ("HR operations", 1.0, &["human resources", "hr", "personnel", "الموارد البشريه", "شؤون الموظفين"]),
    ("Saudi labor law", 1.0, &["labor law", "labour law", "gosi", "qiwa", "mudad", "نظام العمل", "التامينات الاجتماعيه"]),
    ("Office administration", 1.0, &["office administration", "administrative", "secretary", "receptionist", "الاعمال الاداريه", "سكرتير", "سكرتاريه", "استقبال"]),
    ("Document control", 1.0, &["document control", "archiving", "الارشفه", "الارشيف", "ضبط الوثائق"]),
    ("Customer service", 1.0, &["customer service", "customer support", "call center", "خدمه العملاء", "مركز الاتصال"]),
    // business / sales / marketing
    ("Sales", 1.0, &["sales", "selling", "المبيعات", "مبيعات"]),
    ("Digital marketing", 1.0, &["digital marketing", "social media", "seo", "sem", "google ads", "التسويق الرقمي", "التسويق الالكتروني", "وسائل التواصل"]),
    ("Marketing", 1.0, &["marketing", "التسويق", "تسويق"]),
    ("Project management", 1.0, &["project management", "pmp", "project manager", "agile", "scrum", "اداره المشاريع", "اداره مشاريع"]),
    ("Procurement", 1.0, &["procurement", "purchasing", "sourcing", "المشتريات", "التوريد"]),
    ("Supply chain & logistics", 1.0, &["supply chain", "logistics", "warehouse", "inventory", "سلاسل الامداد", "الخدمات اللوجستيه", "المستودعات", "المخزون"]),
    ("Business analysis", 1.0, &["business analysis", "business analyst", "requirements gathering", "تحليل الاعمال"]),
    ("Operations", 1.0, &["operations management", "operations", "العمليات", "التشغيل"]),
    ("Quality (ISO)", 1.0, &["quality assurance", "quality control", "iso 9001", "iso", "qa qc", "الجوده", "ضبط الجوده"]),
    ("HSE", 1.0, &["hse", "health and safety", "osha", "nebosh", "السلامه المهنيه", "الصحه والسلامه"]),
    // engineering / health
    ("AutoCAD", 1.0, &["autocad", "اوتوكاد"]),
    ("Revit / BIM", 1.0, &["revit", "bim"]),
    ("Primavera P6", 1.0, &["primavera", "p6"]),
    ("Civil engineering", 1.0, &["civil engineering", "الهندسه المدنيه"]),
    ("Mechanical engineering", 1.0, &["mechanical engineering", "hvac", "الهندسه الميكانيكيه"]),
    ("Electrical engineering", 1.0, &["electrical engineering", "الهندسه الكهربائيه"]),
    ("Maintenance", 1.0, &["maintenance", "الصيانه", "صيانه"]),
    ("Nursing", 1.0, &["nursing", "registered nurse", "التمريض", "تمريض"]),
    ("Pharmacy", 1.0, &["pharmacy", "pharmacist", "الصيدله", "صيدلي"]),
    ("BLS / ACLS", 1.0, &["bls", "acls"]),
    ("Teaching", 1.0, &["teaching", "teacher", "curriculum", "التدريس", "معلم", "معلمه", "المناهج"]),
    // languages + soft skills (count less)
    ("English", 0.6, &["english", "الانجليزيه", "اللغه الانجليزيه", "انجليزي"]),
    ("Arabic", 0.4, &["arabic", "العربيه", "اللغه العربيه"]),
    ("Communication", 0.4, &["communication", "communication skills", "مهارات التواصل", "التواصل", "الاتصال"]),
    ("Teamwork", 0.4, &["teamwork", "team player", "العمل الجماعي", "العمل ضمن فريق"]),
    ("Problem solving", 0.4, &["problem solving", "حل المشكلات", "حل المشاكل"]),
    ("Leadership", 0.4, &["leadership", "القياده"]),
    ("Time management", 0.4, &["time management", "اداره الوقت"]),
    ("Driving licence", 0.4, &["driving license", "driving licence", "رخصه قياده", "رخصه القياده"]),
];

/// Words every ad repeats; they never decide a match.
const GENERIC: &[&str] = &[
    "the", "and", "for", "with", "you", "your", "our", "are", "will", "this", "that", "from", "have", "has", "who", "all", "any",
    "job", "jobs", "role", "work", "working", "company", "team", "position", "candidate", "candidates", "apply", "hiring", "hire",
    "requirements", "required", "require", "responsibilities", "responsible", "duties", "skills", "skill", "ability", "able",
    "experience", "experienced", "years", "year", "minimum", "least", "degree", "bachelor", "bachelors", "master", "diploma",
    "related", "field", "strong", "good", "excellent", "knowledge", "including", "include", "includes", "such", "other",
    "must", "should", "preferred", "plus", "new", "join", "looking", "seeking", "based", "saudi", "arabia", "riyadh", "jeddah",
    "dammam", "ksa", "full", "time", "part", "level", "senior", "junior", "entry", "management", "manager", "support", "services",
    "وظيفه", "وظائف", "الوظيفه", "شركه", "الشركه", "مطلوب", "المطلوب", "متطلبات", "المتطلبات", "مهام", "المهام", "مسؤوليات",
    "خبره", "سنوات", "سنه", "شهاده", "بكالوريوس", "دبلوم", "ماجستير", "مجال", "ذات", "علاقه", "القدره", "قدره", "مهارات",
    "مهاره", "ممتاز", "جيد", "معرفه", "العمل", "عمل", "فريق", "الفريق", "على", "في", "من", "الى", "او", "مع", "عن", "ان",
    "التي", "الذي", "هذا", "هذه", "لدى", "يجب", "يفضل", "الرياض", "جده", "الدمام", "السعوديه", "المملكه", "العربيه",
    "دوام", "كامل", "مستوى", "التقديم", "للعمل", "المتقدم", "المتقدمين",
];

/// One spelling of letters for both scripts, digits as ASCII, the few symbol names kept as words (C++, C#, .NET).
pub fn norm(s: &str) -> String {
    let low = s.to_lowercase().replace("c++", " cplusplus ").replace("c#", " csharp ").replace(".net", " dotnet ").replace("node.js", " nodejs ");
    let mut out = String::with_capacity(low.len());
    for c in low.chars() {
        let m = match c {
            '\u{064B}'..='\u{0652}' | '\u{0640}' | '\u{0670}' => continue,
            'أ' | 'إ' | 'آ' | 'ٱ' => 'ا',
            'ة' => 'ه',
            'ى' => 'ي',
            'ؤ' => 'و',
            'ئ' => 'ي',
            '٠'..='٩' => char::from(b'0' + (c as u32 - '٠' as u32) as u8),
            c if c.is_alphanumeric() => c,
            _ => ' ',
        };
        out.push(m);
    }
    out.split_whitespace().map(strip_prefix).collect::<Vec<_>>().join(" ")
}

/// «والمحاسبه» / «بالمحاسبه» / «المحاسبه» → «محاسبه»: the joined Arabic article and conjunctions, only on long words.
fn strip_prefix(w: &str) -> &str {
    for p in ["وال", "بال", "كال", "فال", "لل", "ال"] {
        if let Some(r) = w.strip_prefix(p) {
            if r.chars().count() >= 3 { return r; }
        }
    }
    w
}

struct Lex { entries: Vec<(&'static str, f32)>, phrases: HashMap<String, usize>, longest: usize, generic: HashSet<String> }
fn lex() -> &'static Lex {
    static L: OnceLock<Lex> = OnceLock::new();
    L.get_or_init(|| {
        let mut phrases = HashMap::new();
        let mut longest = 1;
        for (i, (_, _, al)) in LEXICON.iter().enumerate() {
            for a in al.iter() {
                let a = norm(a);
                longest = longest.max(a.split(' ').count());
                phrases.entry(a).or_insert(i);
            }
        }
        Lex { entries: LEXICON.iter().map(|(n, w, _)| (*n, *w)).collect(), phrases, longest, generic: GENERIC.iter().map(|g| norm(g)).collect() }
    })
}

/// Which lexicon skills a normalised text mentions: every run of 1..=4 words looked up once (no scanning per skill).
/// Arabic joins «و / ب / ل / ف / ك» to a word («وبايثون», «بالاكسل»): tried again without it.
fn found(normed: &str) -> Vec<usize> {
    let l = lex();
    let w: Vec<&str> = normed.split(' ').filter(|x| !x.is_empty()).collect();
    let mut hit = vec![false; l.entries.len()];
    let mut key = String::new();
    for s in 0..w.len() {
        let first = [w[s], w[s].strip_prefix(['و', 'ب', 'ل', 'ف', 'ك']).filter(|r| r.chars().count() >= 2).unwrap_or("")];
        for f in first.iter().filter(|f| !f.is_empty()) {
            key.clear(); key.push_str(f);
            for n in 0..l.longest.min(w.len() - s) {
                if n > 0 { key.push(' '); key.push_str(w[s + n]); }
                if let Some(&i) = l.phrases.get(key.as_str()) { hit[i] = true; }
            }
        }
    }
    hit.iter().enumerate().filter(|(_, h)| **h).map(|(i, _)| i).collect()
}

fn words(normed: &str) -> Vec<&str> {
    let g = &lex().generic;
    normed.split(' ').filter(|w| w.chars().count() > 3 && !g.contains(*w) && !w.chars().all(|c| c.is_ascii_digit())).collect()
}

/// 0..1 with two decimals; an empty float sum is -0.0, shown as 0
fn pct(x: f32) -> f64 { let v = (x as f64 * 100.0).round() / 100.0; if v == 0.0 { 0.0 } else { v } }

/// q = { cv: "...", jobs: [{ id, text }] } → { results: [{ id, score 0..1, have, miss, mode }] }
pub fn skills(q: &Value) -> Option<Value> {
    let cv = q["cv"].as_str()?;
    let jobs = q["jobs"].as_array()?;
    if cv.len() > 300_000 || jobs.len() > 2000 { return None; }
    let cvn = norm(cv);
    let cv_sk: HashSet<usize> = found(&cvn).into_iter().collect();
    let cv_words: HashSet<&str> = cvn.split(' ').collect();
    let mut out = Vec::with_capacity(jobs.len());
    for j in jobs {
        let id = j["id"].as_str()?;
        let raw = j["text"].as_str().unwrap_or("");
        let text: String = raw.chars().take(12_000).collect();
        let tn = norm(&text);
        let need = found(&tn);
        let total: f32 = need.iter().map(|&i| lex().entries[i].1).sum();
        if total >= 2.0 {
            let have: Vec<usize> = need.iter().copied().filter(|i| cv_sk.contains(i)).collect();
            let got: f32 = have.iter().map(|&i| lex().entries[i].1).sum();
            let name = |v: &[usize]| v.iter().map(|&i| lex().entries[i].0).collect::<Vec<_>>();
            let miss: Vec<usize> = need.iter().copied().filter(|i| !cv_sk.contains(i) && lex().entries[*i].1 >= 1.0).collect();
            out.push(json!({ "id": id, "score": pct(got / total), "have": name(&have), "miss": name(&miss), "mode": "skills" }));
            continue;
        }
        // Few named skills in this ad: the ad's own most repeated words (generic ones removed) present in the CV.
        let mut freq: HashMap<&str, u32> = HashMap::new();
        for w in words(&tn) { *freq.entry(w).or_default() += 1; }
        let mut keys: Vec<(&str, u32)> = freq.into_iter().collect();
        keys.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
        keys.truncate(20);
        if keys.len() < 5 { out.push(json!({ "id": id, "score": Value::Null, "have": [], "miss": [], "mode": "none" })); continue; }
        let hit = keys.iter().filter(|(k, _)| cv_words.contains(k)).count();
        out.push(json!({ "id": id, "score": pct(hit as f32 / keys.len() as f32), "have": [], "miss": [], "mode": "words" }));
    }
    Some(json!({ "results": out }))
}

#[cfg(test)]
mod t {
    use super::*;
    #[test]
    fn arabic_and_english_spellings_meet() {
        assert_eq!(norm("الإحصاء والمحاسبة"), "احصاء محاسبه");
        let r = skills(&json!({"cv":"خبرة في الإكسل و SQL وبايثون","jobs":[{"id":"a","text":"Requirements: Excel, SQL, Python, Power BI. Strong communication skills."}]})).unwrap();
        let x = &r["results"][0];
        assert_eq!(x["mode"], "skills");
        assert_eq!(x["have"], json!(["SQL", "Python", "Excel"]));
        assert_eq!(x["miss"], json!(["Power BI"]));
        assert!(x["score"].as_f64().unwrap() > 0.6);
    }
    #[test]
    fn generic_words_never_count() {
        let ad = "We are hiring. Requirements: experience years responsibilities degree team company position candidate skills knowledge ";
        let r = skills(&json!({"cv":"requirements experience","jobs":[{"id":"a","text":ad.repeat(3)}]})).unwrap();
        assert_eq!(r["results"][0]["mode"], "none");
    }
    #[test]
    fn ad_boilerplate_is_not_a_skill() {
        // «We are hiring» / «نعلن عن توفر وظائف» says nothing about recruitment as a skill
        let r = skills(&json!({"cv":"SQL Python","jobs":[{"id":"a","text":"We are hiring! Requirements: SQL, Python. نعلن عن وظائف التوظيف"}]})).unwrap();
        assert_eq!(r["results"][0]["miss"], json!([]));
    }
    #[test]
    fn symbols_and_limits() {
        let r = skills(&json!({"cv":"C++ and C# developer, .NET","jobs":[{"id":"a","text":"Need C# .NET C++ git"}]})).unwrap();
        assert_eq!(r["results"][0]["have"], json!(["C#", "C++", ".NET"]));
        assert!(skills(&json!({"cv":"x"})).is_none());
    }
}
