// Diversity lists shared by profiles.mjs and synth.mjs.

// Field = [English, Arabic] — spread across sectors that hire on Jadarat, Bayt and LinkedIn.
export const FIELDS = [
  ['Electrical Engineering', 'هندسة كهربائية'], ['Mechanical Engineering', 'هندسة ميكانيكية'], ['Civil Engineering', 'هندسة مدنية'],
  ['Chemical / Process Engineering', 'هندسة كيميائية'], ['Industrial Engineering', 'هندسة صناعية'], ['HSE / Safety', 'السلامة والصحة المهنية'],
  ['Software Development', 'تطوير البرمجيات'], ['Data Analysis', 'تحليل البيانات'], ['IT Support & Networks', 'الدعم الفني والشبكات'],
  ['Cybersecurity', 'الأمن السيبراني'], ['Accounting', 'المحاسبة'], ['Finance & Banking', 'المالية والبنوك'],
  ['Human Resources', 'الموارد البشرية'], ['Sales', 'المبيعات'], ['Marketing & Social Media', 'التسويق'],
  ['Customer Service', 'خدمة العملاء'], ['Procurement & Supply Chain', 'المشتريات وسلاسل الإمداد'], ['Logistics & Warehousing', 'اللوجستيات والمستودعات'],
  ['Nursing', 'التمريض'], ['Pharmacy', 'الصيدلة'], ['Medical Laboratory', 'المختبرات الطبية'], ['Radiology', 'الأشعة'],
  ['Teaching', 'التعليم'], ['Administration & Secretarial', 'الإدارة والسكرتارية'], ['Legal', 'القانون'],
  ['Hospitality & Hotels', 'الضيافة والفنادق'], ['Retail Store Operations', 'إدارة متاجر التجزئة'], ['Graphic Design', 'التصميم الجرافيكي'],
  ['Project Management', 'إدارة المشاريع'], ['Maintenance Technician', 'فني صيانة'], ['Welding & Fabrication', 'اللحام والتصنيع'],
  ['Aviation & Airport Operations', 'الطيران وعمليات المطارات'], ['Real Estate', 'العقار'], ['Translation', 'الترجمة'],
  ['Islamic Finance', 'المالية الإسلامية'], ['Islamic Studies Teaching', 'تدريس الدراسات الإسلامية'],
];
export const CITIES = ['Riyadh', 'Jeddah', 'Dammam', 'Khobar', 'Makkah', 'Madinah', 'Abha', 'Tabuk', 'Buraidah', 'Jazan', 'Hail', 'Najran', 'Al-Ahsa', 'Yanbu', 'Jubail', 'Taif'];
export const NATIONALITY = [['Saudi', 70], ['Egyptian', 6], ['Indian', 5], ['Pakistani', 4], ['Jordanian', 3], ['Filipino', 3], ['Sudanese', 3], ['Yemeni', 2], ['Syrian', 2], ['Bangladeshi', 2]];
export const EDUCATION = [['High school', 10], ['Diploma', 20], ['Bachelor', 50], ['Master', 15], ['PhD', 3], ['Vocational certificate', 2]];
export const CV_LANG = [['English CV', 60], ['Arabic CV (fields may be in Arabic)', 25], ['Mixed Arabic/English CV', 15]];
export const QUIRKS = [
  ['none', 50], ['a 1–2 year career gap', 8], ['changed field once (transferable skills)', 10], ['many short contracts', 6],
  ['only internships / co-op training', 8], ['strong professional certifications', 10], ['few skills listed, long bullets', 8],
];
export const EMPLOYER_TYPES = [['government entity', 15], ['semi-government / giga-project', 10], ['large listed company', 20], ['mid-size private company', 25], ['small business', 10], ['hospital / clinic', 8], ['university / school', 7], ['recruitment for a client (company named)', 5]];
export const AD_LANG = [['English', 50], ['Arabic', 35], ['Arabic and English', 15]];
// How the ad relates to the field it was seeded with — gives the model clear skips and borderline cases.
export const AD_KIND = [
  ['a normal posting in this field', 55],
  ['a posting in this field that asks for MORE years than usual (overstated)', 10],
  ['a senior / managerial posting in this field', 8],
  ['a posting in a DIFFERENT profession whose title shares a word or letters with this field (a look-alike that is not a fit)', 12],
  ['a posting in this field restricted to Saudi nationals only', 8],
  ['a posting in this field that requires a mandatory professional licence', 7],
];
