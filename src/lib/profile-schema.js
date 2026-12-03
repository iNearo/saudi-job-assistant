// Shape of the user's profile. The JSON schema is used for Claude structured
// output (extraction from the resume PDF); emptyProfile() seeds the form.
// All leaf values are strings ("" = unknown) to keep the schema strict and simple.

const str = { type: 'string' };
const strList = { type: 'array', items: str };

function obj(properties) {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

export const EXPERIENCE_FIELDS = ['title', 'company', 'location', 'start', 'end'];
export const EDUCATION_FIELDS = ['degree', 'field', 'institution', 'graduationYear', 'gpa'];
export const CERTIFICATION_FIELDS = ['name', 'issuer', 'year'];
export const ADDRESS_FIELDS = ['buildingNo', 'street', 'district', 'city', 'postalCode', 'additionalNo', 'unitNo'];

export const PROFILE_SCHEMA = obj({
  fullNameEn: str,
  fullNameAr: str,
  email: str,
  phone: str,
  linkedinUrl: str,
  nationality: str,
  nationalAddress: obj(Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, str]))),
  headline: str,
  summary: str,
  experience: {
    type: 'array',
    items: obj({ ...Object.fromEntries(EXPERIENCE_FIELDS.map((f) => [f, str])), bullets: strList }),
  },
  education: {
    type: 'array',
    items: obj(Object.fromEntries(EDUCATION_FIELDS.map((f) => [f, str]))),
  },
  certifications: {
    type: 'array',
    items: obj(Object.fromEntries(CERTIFICATION_FIELDS.map((f) => [f, str]))),
  },
  skills: strList,
  languages: strList,
  currentSalary: str,
  expectedSalary: str,
  noticePeriodDays: str,
});

// ---------- Search profile: derived from each user's resume, user-approved ----------

export const SENIORITY_LEVELS = ['fresh_graduate', '1-3', '3-5', '5-10', '10+'];

export const SEARCH_PROFILE_SCHEMA = obj({
  targetTitlesAr: strList,
  targetTitlesEn: strList,
  seniority: { type: 'string', enum: SENIORITY_LEVELS },
  keywords: strList,
  cities: strList,
  remoteOk: { type: 'boolean' },
  excludeTerms: strList,
});

export const DEFAULT_DAILY_LIMIT = 15;

export function emptySearchProfile() {
  return {
    targetTitlesAr: [], targetTitlesEn: [], seniority: '1-3', keywords: [],
    cities: [], remoteOk: true, excludeTerms: [], dailyLimit: DEFAULT_DAILY_LIMIT,
  };
}

// ---------- Job analysis result ----------

export const VERDICTS = ['apply', 'maybe', 'skip'];

export const ANALYSIS_SCHEMA = obj({
  job: obj({ title: str, company: str, location: str }),
  score: { type: 'integer' },
  verdict: { type: 'string', enum: VERDICTS },
  summary: str,
  reasons_for: strList,
  reasons_against: strList,
  missing_requirements: strList,
  keywords: strList,
});

// ---------- Tailored resume (English, ATS) ----------
// Experience entries point back to the profile by sourceIndex; titles, companies
// and dates are then copied from the profile in code, never from the model.

export const TAILORED_SCHEMA = obj({
  nameEn: str,
  headline: str,
  summary: str,
  skills: strList,
  experience: {
    type: 'array',
    items: obj({ sourceIndex: { type: 'integer' }, titleEn: str, companyEn: str, locationEn: str, bullets: strList }),
  },
  education: {
    type: 'array',
    items: obj({ sourceIndex: { type: 'integer' }, degreeEn: str, fieldEn: str, institutionEn: str }),
  },
  certifications: {
    type: 'array',
    items: obj({ sourceIndex: { type: 'integer' }, nameEn: str, issuerEn: str }),
  },
  languagesEn: strList,
  cityEn: str,
});

// ---------- Form fill plan ----------

export const FILL_PLAN_SCHEMA = obj({
  changes: {
    type: 'array',
    items: obj({ id: str, value: str, source: str }),
  },
  needsUser: {
    type: 'array',
    items: obj({ id: str, why: str }),
  },
});

// ---------- Autopilot: one step on an application page ----------

export const APPLY_STATUSES = ['continue', 'done', 'needs_user', 'already_applied', 'cannot_apply'];

export const APPLY_STEP_SCHEMA = obj({
  status: { type: 'string', enum: APPLY_STATUSES },
  fills: { type: 'array', items: obj({ id: str, value: str }) },
  uploadCvTo: str,
  clickButton: str,
  returnToJob: { type: 'boolean' }, // after this step, go back to the job posting (e.g. profile completed)
  missing: { type: 'array', items: str }, // required fields whose fact isn't in the data (asked once, then remembered)
  message: str,
});

// Degree certificate / transcript / professional certificate -> education + certifications.
export const EDUCATION_DOC_SCHEMA = obj({
  education: PROFILE_SCHEMA.properties.education,
  certifications: PROFILE_SCHEMA.properties.certifications,
});

// Used alone when extracting from a National Address certificate (SPL / سبل).
export const ADDRESS_SCHEMA = PROFILE_SCHEMA.properties.nationalAddress;

export function emptyProfile() {
  return {
    fullNameEn: '', fullNameAr: '', email: '', phone: '', linkedinUrl: '', nationality: '',
    nationalAddress: Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, ''])),
    headline: '', summary: '',
    experience: [], education: [], certifications: [],
    skills: [], languages: [],
    currentSalary: '', expectedSalary: '', noticePeriodDays: '',
  };
}

export function emptyExperience() {
  return { ...Object.fromEntries(EXPERIENCE_FIELDS.map((f) => [f, ''])), bullets: [] };
}
export function emptyEducation() {
  return Object.fromEntries(EDUCATION_FIELDS.map((f) => [f, '']));
}
export function emptyCertification() {
  return Object.fromEntries(CERTIFICATION_FIELDS.map((f) => [f, '']));
}
