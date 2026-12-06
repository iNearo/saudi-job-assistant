// Claude API client. Runs ONLY in the background service worker.
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import {
  PROFILE_SCHEMA, ADDRESS_SCHEMA, SEARCH_PROFILE_SCHEMA, ANALYSIS_SCHEMA, TAILORED_SCHEMA,
  FILL_PLAN_SCHEMA, APPLY_STEP_SCHEMA, EDUCATION_DOC_SCHEMA,
} from './profile-schema.js';
import { UserFacingError } from './errors.js';
import { localStructured, isLocal } from './local-model.js';
import { geminiStructured, isGemini } from './gemini.js';
import { customStructured, isCustom, CUSTOM_PREFIX } from './openai-compat.js';


// Engines without their own web search: we search for them (web-search.js) and they read the results.
const searchesItself = (model) => !isLocal(model) && !isGemini(model) && !isCustom(model);
// (The side panel runs those searches in the user's browser and passes them in as `notes`.)
import { captureInput } from './training-store.js';
import {
  searchProfileRequest, analyzeRequest, screenRequest, tailorRequest, fillRequest, applyStepRequest, TRAINABLE_SYSTEMS,
} from './prompt-builders.js';
import { getSettings, getProfile } from './storage.js';
import { PAGE_IS_DATA } from './prompts.js';
import { verdictFor } from './fit.js';
import { recordCost } from './pricing.js';

// Models that accept server-side refusal fallbacks (`fallbacks: "default"`).
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

function makeClient(apiKey) {
  if (!apiKey) throw new UserFacingError('أدخل مفتاح Claude API في صفحة الإعدادات أولاً.');
  // The key is the user's own and lives only in this extension's local storage;
  // the SDK flags any browser-like runtime, so we opt in explicitly.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

export { UserFacingError };

// Token savers (each call gets only the profile parts it needs) live in candidate-views.js.

// Models that support fast mode (`speed: "fast"`, ~2.5x faster output at 2x price).
const FAST_MODELS = new Set(['claude-opus-5-5']);

// Shared request wrapper: structured JSON output, refusal fallbacks, fast mode, Arabic errors.
// Opt-in: save the anonymized INPUT of tasks the built-in model learns (never the answer).
async function maybeCapture(system, content, schema) {
  try {
    const task = TRAINABLE_SYSTEMS.get(system);
    if (!task) return;
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
    if (blocks.some((b) => b.type !== 'text')) return;
    const settings = await getSettings();
    if (!settings.collectTraining) return;
    const profile = await getProfile();
    await captureInput({ task, system, prompt: blocks.map((b) => b.text).join('\n\n'), schema, profile });
  } catch (err) {
    console.warn('training capture skipped:', err);
  }
}

async function structuredCall({ apiKey, model, system, content, schema, effort = 'medium', fast = false }) {
  maybeCapture(system, content, schema); // fire-and-forget; never blocks or fails the call
  // Built-in model: same prompts and schemas, generated on the user's GPU.
  if (isLocal(model)) return localStructured({ model, system, content, schema });
  // Gemini (free tier): its own key, kept next to the Claude one in settings.
  if (isGemini(model)) return geminiStructured({ apiKey: (await getSettings()).geminiKey, model, system, content, schema });
  // Any API the user brought (OpenAI-compatible): its link, key and model are in settings.
  if (isCustom(model)) {
    const s = await getSettings();
    return customStructured({ baseUrl: s.customBaseUrl, key: s.customKey, model: model.slice(CUSTOM_PREFIX.length), system, content, schema, label: s.customLabel || 'الـ API' });
  }
  const client = makeClient(apiKey);
  const params = {
    model,
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content }],
    output_config: { effort, format: jsonSchemaOutputFormat(schema) },
  };
  if (FALLBACK_MODELS.has(model)) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }
  if (fast && FAST_MODELS.has(model)) params.speed = 'fast';

  let response;
  try {
    response = await client.beta.messages.parse(params);
  } catch (err) {
    // Fast mode has its own rate limit; fall back to standard speed instead of failing.
    if (params.speed && (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.BadRequestError)) {
      delete params.speed;
      try {
        response = await client.beta.messages.parse(params);
      } catch (err2) {
        throw translateError(err2);
      }
    } else {
      throw translateError(err);
    }
  }

  recordCost(response.model || model, response.usage); // live cost counter (billed even if refused)
  if (response.stop_reason === 'refusal') {
    throw new UserFacingError('رفض النموذج هذا الطلب. جرّب مرة ثانية أو بملف مختلف.');
  }
  if (response.stop_reason === 'max_tokens') {
    throw new UserFacingError('الرد طويل جداً وانقطع. جرّب ملف أقصر.');
  }
  if (!response.parsed_output) {
    throw new UserFacingError('ما قدرنا نقرأ رد النموذج. جرّب مرة ثانية.');
  }
  return { data: response.parsed_output, usage: response.usage };
}

function translateError(err) {
  if (err instanceof Anthropic.AuthenticationError) {
    return new UserFacingError('مفتاح API غير صحيح. تأكد منه في الإعدادات.');
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new UserFacingError('المفتاح ما عنده صلاحية على هذا النموذج. جرّب نموذج ثاني من الإعدادات.');
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new UserFacingError('النموذج المختار غير متاح لحسابك. غيّره من الإعدادات.');
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new UserFacingError('وصلت حد الاستخدام مؤقتاً. انتظر دقيقة وجرّب.');
  }
  if (err instanceof Anthropic.BadRequestError) {
    return new UserFacingError(`الطلب مرفوض من الخادم: ${err.message}`);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new UserFacingError('ما قدرنا نتصل بـ Claude. تأكد من الإنترنت.');
  }
  if (err instanceof Anthropic.APIError) {
    return new UserFacingError(`خطأ من Claude (${err.status}): ${err.message}`);
  }
  return err;
}

// ---------- Stage 1: extract the profile from the resume PDF ----------

const EXTRACT_SYSTEM = `You extract structured data from a job seeker's resume (Saudi Arabia job market).

Rules:
- Copy facts exactly as they appear in the resume. Never invent, infer or embellish anything.
- If a field is not in the resume, return an empty string (or an empty array).
- fullNameEn / fullNameAr: fill whichever scripts appear; leave the other empty.
- skills: only skills explicitly listed in the resume, or tools/technologies explicitly named in the experience section. No soft-skill guesses.
- experience: most recent first. start/end as written (e.g. "Jan 2022", "2022", "Present"). bullets copied nearly verbatim.
- nationalAddress: Saudi National Address parts only if present (building number, street, district, city, postal code, additional number).
- currentSalary / expectedSalary: digits only, SAR, only if stated.
- noticePeriodDays: number of days as digits, only if stated (e.g. "1 month" -> "30").
- linkedinUrl: full URL if present.`;

// A file for Claude, or — for the free built-in model — the text pulled out of the PDF in the browser.
function docContent(fileBlock, instruction, text) {
  if (text) return `${instruction}\n\nThe document's text (extracted from the PDF; Arabic word order may be imperfect):\n\n${text.slice(0, 20000)}`;
  return [fileBlock(), { type: 'text', text: instruction }];
}

export async function extractProfile({ apiKey, model, fast, pdfBase64, pdfText }) {
  return structuredCall({
    apiKey,
    model,
    fast,
    system: EXTRACT_SYSTEM,
    schema: PROFILE_SCHEMA,
    content: docContent(() => ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } }),
      'Extract the profile from this resume.', pdfText),
  });
}

// ---------- Stage 1b: extract the Saudi National Address certificate ----------

const ADDRESS_SYSTEM = `You read a Saudi National Address certificate (العنوان الوطني, issued by Saudi Post / SPL) and extract its fields.

Rules:
- Copy values exactly as printed. Never guess or complete missing parts.
- If the document shows both English and Arabic, use the English value for street, district and city; otherwise use what is printed.
- buildingNo: 4-digit building number. additionalNo: 4-digit additional number. postalCode: 5 digits. unitNo: unit/apartment number if printed.
- Return digits as Western digits (0-9) even if printed as Arabic-Indic digits.
- If a field is not on the document, return an empty string.`;

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function fileBlockFor(mediaType, data) {
  if (mediaType === 'application/pdf') return { type: 'document', source: { type: 'base64', media_type: mediaType, data } };
  if (IMAGE_TYPES.has(mediaType)) return { type: 'image', source: { type: 'base64', media_type: mediaType, data } };
  throw new UserFacingError('الملف لازم يكون PDF أو صورة (PNG / JPG).');
}

export async function extractAddress({ apiKey, model, fast, fileBase64, mediaType, text }) {
  return structuredCall({
    apiKey,
    model,
    fast,
    system: ADDRESS_SYSTEM,
    schema: ADDRESS_SCHEMA,
    effort: 'low',
    content: docContent(() => fileBlockFor(mediaType, fileBase64), 'Extract the national address fields.', text),
  });
}

// ---------- Education certificate (degree, transcript, professional certificate) ----------

const EDUCATION_DOC_SYSTEM = `You read an education or professional document (university degree certificate, graduation document, transcript, diploma, or professional certificate such as SOCPA, CMA, PMP) and extract it.

Rules:
- Copy values exactly as printed. Never guess.
- education: one entry per degree shown. degree (e.g. "Bachelor", "بكالوريوس"), field (major/specialization), institution, graduationYear (Gregorian year as 4 digits; if only Hijri is printed, give the Hijri year followed by "H"), gpa exactly as printed with its scale (e.g. "4.21/5", "3.6/4", "Excellent").
- certifications: professional certificates/licences shown (name, issuer, year). Leave empty for a plain degree certificate.
- Prefer English values when the document shows both languages.
- Western digits (0-9). Empty string for anything not printed.`;

export async function extractEducationDoc({ apiKey, model, fast, fileBase64, mediaType, text }) {
  return structuredCall({
    apiKey,
    model,
    fast,
    system: EDUCATION_DOC_SYSTEM,
    schema: EDUCATION_DOC_SCHEMA,
    effort: 'low',
    content: docContent(() => fileBlockFor(mediaType, fileBase64), 'Extract the education and certifications.', text),
  });
}

// ---------- Stage 2a: search profile derived from the user's own profile ----------


export async function generateSearchProfile({ apiKey, model, fast, profile }) {
  return structuredCall({ apiKey, model, fast, ...searchProfileRequest({ profile }) });
}

// ---------- Stage 2b: analyze one job posting against the profile ----------



export async function analyzeJob({ apiKey, model, fast, profile, searchProfile, job }) {
  const { data, usage } = await structuredCall({
    apiKey, model, fast, effort: 'low', ...analyzeRequest({ profile, searchProfile, job }),
  });
  // Keep the verdict consistent with the score even if the model drifts.
  const score = Math.max(0, Math.min(100, Math.round(data.score)));
  const verdict = verdictFor(score);
  return { data: { ...data, score, verdict }, usage };
}

// ---------- Autopilot: screen a whole results page by title in one call ----------


export async function screenTitles({ apiKey, model, fast, profile, searchProfile, jobs }) {
  return structuredCall({ apiKey, model, fast, effort: 'low', ...screenRequest({ profile, searchProfile, jobs }) });
}

// ---------- Stage 3: tailor a one-page English resume to one job ----------


export async function tailorResume({ apiKey, model, fast, profile, analysis, jobText }) {
  return structuredCall({ apiKey, model, fast, ...tailorRequest({ profile, analysis, jobText }) });
}

// ---------- Stage 4: plan how to fill / correct a form from the profile ----------


export async function planFormFill({ apiKey, model, fast, profile, searchProfile, form }) {
  return structuredCall({ apiKey, model, fast, ...fillRequest({ profile, searchProfile, form }) });
}

// ---------- Autopilot: decide the next step on an application page ----------


export async function decideApplyStep({ apiKey, model, fast, profile, searchProfile, answers = [], lessons = [], job, history, snapshot, fields, screenshot }) {
  return structuredCall({
    apiKey, model, fast, effort: 'low',
    ...applyStepRequest({ profile, searchProfile, answers, lessons, job, history, snapshot, fields, screenshot }),
  });
}

// ---------- Company career sites via web search ----------

const COMPANY_SEARCH_SYSTEM = `You find OPEN job postings on OFFICIAL company career websites in Saudi Arabia for one candidate.

Trust is mandatory. Only include a posting when ALL hold:
- The apply link is on the company's own website (e.g. careers.company.com) or on the company's official page of a known applicant-tracking system (Workday, SuccessFactors, Taleo, Oracle, SmartRecruiters, Greenhouse, Lever, Workable...).
- The company is a real, established employer in Saudi Arabia (government entity, listed company, large or well-known private company). You can point to evidence: its official domain, Tadawul listing, government site, or its own website linking to the careers page.
- The page is a real current posting with an apply flow. No job aggregators (Indeed, LinkedIn, Bayt, Glassdoor, GulfTalent, Naukrigulf, Tanqeeb...), no recruitment agencies, no social media posts, no Google Forms or WhatsApp/Telegram links, no posting that asks for fees.
- The job fits the candidate's titles and level, in their cities or remote.
Skip anything you can't verify. Fewer, verified results beat many uncertain ones.

Finish with the list: for each posting give company, companyDomain (the company's own main domain, e.g. "aramco.com"), title, applyUrl (direct link to the posting or its apply page), city, and trust { officialDomain: true/false, evidence: one sentence on why this is the official site }.`;

const COMPANY_JOBS_SCHEMA = {
  type: 'object',
  properties: {
    jobs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          company: { type: 'string' },
          companyDomain: { type: 'string' },
          title: { type: 'string' },
          applyUrl: { type: 'string' },
          city: { type: 'string' },
          trust: {
            type: 'object',
            properties: { officialDomain: { type: 'boolean' }, evidence: { type: 'string' } },
            required: ['officialDomain', 'evidence'],
            additionalProperties: false,
          },
        },
        required: ['company', 'companyDomain', 'title', 'applyUrl', 'city', 'trust'],
        additionalProperties: false,
      },
    },
  },
  required: ['jobs'],
  additionalProperties: false,
};

// Runs a web-search research turn and returns its text (continues paused turns).
async function research({ apiKey, model, fast, system, prompt, maxUses = 10, blockedDomains, effort = 'medium' }) {
  const client = makeClient(apiKey);
  const tool = { type: 'web_search_20260209', name: 'web_search', max_uses: maxUses, user_location: { type: 'approximate', country: 'SA' } };
  if (blockedDomains?.length) tool.blocked_domains = blockedDomains;
  const params = {
    model,
    max_tokens: 16000,
    system,
    output_config: { effort },
    tools: [tool],
    messages: [{ role: 'user', content: prompt }],
  };
  if (FALLBACK_MODELS.has(model)) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
  if (fast && FAST_MODELS.has(model)) params.speed = 'fast';

  let text = '';
  try {
    for (let i = 0; i < 4; i++) {
      const res = await client.beta.messages.create(params);
      recordCost(res.model || model, res.usage); // includes web searches
      if (res.stop_reason === 'refusal') throw new UserFacingError('رفض النموذج طلب البحث.');
      text += res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      if (res.stop_reason !== 'pause_turn') break;
      params.messages = [...params.messages, { role: 'assistant', content: res.content }];
    }
  } catch (err) {
    throw err instanceof UserFacingError ? err : translateError(err);
  }
  return text;
}

// Pulls the last ```json block out of research text. Saves a second "format it" call when it parses.
function lastJsonBlock(text, check) {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  const raw = blocks.length ? blocks[blocks.length - 1][1] : null;
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    return check(data) ? data : null;
  } catch {
    return null;
  }
}

export async function findCompanyJobs({ apiKey, model, fast, searchProfile, want, excludeUrls, notes }) {
  if (!searchesItself(model)) {
    // Search results gathered in the browser (titles on Google); the model picks real postings.
    if (!notes) return { data: { jobs: [] } };
    return structuredCall({
      apiKey, model, fast,
      system: `${COMPANY_SEARCH_SYSTEM}\n\nYou cannot browse: use ONLY the search results given. Include a result only if its link is a specific open posting (or the apply page) on the company's own domain or its applicant-tracking system. applyUrl must be copied exactly from the results. When unsure, leave it out.`,
      schema: COMPANY_JOBS_SCHEMA,
      content: `Candidate: ${JSON.stringify({ titles: searchProfile.targetTitlesEn, titlesAr: searchProfile.targetTitlesAr, cities: searchProfile.cities })}\nUp to ${want} postings. Already seen (skip): ${JSON.stringify(excludeUrls.slice(-40))}\n\n<search_results>\n${notes}\n</search_results>`,
    });
  }
  const text = await research({
    apiKey, model, fast,
    system: `${COMPANY_SEARCH_SYSTEM}\n\nEnd with ONE \`\`\`json block: {"jobs":[{"company","companyDomain","title","applyUrl","city","trust":{"officialDomain":true|false,"evidence"}}]}. Keep prose before it to a minimum.`,
    prompt: `Candidate: ${JSON.stringify({ titles: searchProfile.targetTitlesEn, titlesAr: searchProfile.targetTitlesAr, seniority: searchProfile.seniority, cities: searchProfile.cities, remoteOk: searchProfile.remoteOk })}\nFind up to ${want} postings. Already seen (do not repeat): ${JSON.stringify(excludeUrls.slice(-40))}`,
    maxUses: 6,
    blockedDomains: ['indeed.com', 'linkedin.com', 'glassdoor.com', 'bayt.com', 'naukrigulf.com', 'gulftalent.com', 'tanqeeb.com', 'facebook.com', 'x.com'],
  });
  if (!text.trim()) return { data: { jobs: [] } };
  const direct = lastJsonBlock(text, (d) => Array.isArray(d?.jobs) && d.jobs.every((j) => j.applyUrl && j.company && j.trust));
  if (direct) return { data: direct };
  return structuredCall({
    apiKey, model, fast,
    effort: 'low',
    system: 'Convert the research notes into the JSON list. Copy values exactly; do not add postings that are not in the notes.',
    schema: COMPANY_JOBS_SCHEMA,
    content: text,
  });
}

// ---------- Employer verification: is the company real, and is the apply link its official site? ----------

const VERIFY_SYSTEM = `You verify an employer before a job seeker in Saudi Arabia applies. Being wrong is costly: fake companies and phishing "career" sites steal personal data. When in doubt, the answer is NOT verified.

Research the company on the web and decide:
- legitimate: true only if it is a real, established organisation you can verify independently: an official website on its own domain, plus at least one more independent signal (government or Tadawul listing, Commercial Registration mention, reputable news, a substantial official LinkedIn company page with real employees, well-known brand). "Confidential company", agencies hiding the employer, companies with no website, free-email contacts (gmail, hotmail), WhatsApp/Telegram-only contact, or any request for fees -> false.
- officialDomain: the company's own main domain (e.g. "almarai.com"), or "" if none.
- applyUrlIsOfficial (only when an apply URL is given): true only if that URL is on officialDomain, or on the company's own tenant of a known applicant-tracking system (Workday, SuccessFactors, Taleo, Oracle, SmartRecruiters, Greenhouse, Lever, Workable...). Lookalike domains (company-careers.com, company-jobs.net) are false.
- scam: separately from "legitimate", true when there are CLEAR warning signs of a fake employer or scam: fees or payments asked of applicants, WhatsApp/Telegram-only contact, a free-email address (gmail, hotmail) as the company's contact, pay far above the market for little work, ID/bank/passport details asked up front, a lookalike domain, scam reports, or a posting that copies a real brand under someone else's contact. A small or little-known business that simply has a thin web presence, with nothing suspicious, is scam = false (legitimate may still be false).
- evidence: one or two sentences with the concrete signals you found.
- redFlags: anything suspicious, in Arabic, short.`;

const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    legitimate: { type: 'boolean' },
    scam: { type: 'boolean' },
    officialDomain: { type: 'string' },
    applyUrlIsOfficial: { type: 'boolean' },
    evidence: { type: 'string' },
    redFlags: { type: 'array', items: { type: 'string' } },
  },
  required: ['legitimate', 'scam', 'officialDomain', 'applyUrlIsOfficial', 'evidence', 'redFlags'],
  additionalProperties: false,
};

// Missing "scam" (older cached verdicts, terse replies): treat red flags as scam signs.
const withScam = (d) => ({ ...d, scam: typeof d.scam === 'boolean' ? d.scam : !d.legitimate && (d.redFlags || []).length > 0 });

export async function verifyEmployer({ apiKey, model, fast, company, jobTitle, applyUrl, sourceUrl, notes }) {
  if (!searchesItself(model)) {
    // Search results gathered in the browser (see web-search.js).
    if (!notes) return { data: { legitimate: false, scam: false, officialDomain: '', applyUrlIsOfficial: false, evidence: '', redFlags: [] } }; // no results: caller falls back
    const { data, usage } = await structuredCall({
      apiKey, model, fast,
      system: `${VERIFY_SYSTEM}\n\nYou cannot browse: judge ONLY from the search results given. evidence must cite what the results show (e.g. the official site's link).`,
      schema: VERIFY_SCHEMA,
      content: `Company: ${company}\nJob title: ${jobTitle}\nJob listed at: ${sourceUrl || '-'}\nApply URL to check: ${applyUrl || '(none)'}\n\n<search_results>\n${notes}\n</search_results>`,
    });
    return { data: withScam(data), usage };
  }
  const text = await research({
    apiKey, model, fast,
    system: `${VERIFY_SYSTEM}\n\nBe brief. End with ONE \`\`\`json block: {"legitimate":bool,"scam":bool,"officialDomain":"","applyUrlIsOfficial":bool,"evidence":"","redFlags":[]}.`,
    maxUses: 2,
    effort: 'low',
    prompt: `Company: ${company}\nJob title: ${jobTitle}\nJob listed at: ${sourceUrl || '-'}\nApply URL to check: ${applyUrl || '(none — job is applied to on the job board itself)'}`,
  });
  // No research result at all: nothing to go on, so it is treated as unsafe (skipped).
  if (!text.trim()) return { data: { legitimate: false, scam: true, officialDomain: '', applyUrlIsOfficial: false, evidence: '', redFlags: ['ما قدرنا نتحقق'] } };
  const direct = lastJsonBlock(text, (d) => typeof d?.legitimate === 'boolean' && typeof d?.applyUrlIsOfficial === 'boolean' && typeof d?.evidence === 'string');
  if (direct) return { data: withScam({ officialDomain: '', redFlags: [], ...direct }) };
  const { data, usage } = await structuredCall({
    apiKey, model, fast,
    effort: 'low',
    system: 'Convert the verification notes into the JSON verdict. Copy the conclusion exactly; if the notes are unsure, legitimate and applyUrlIsOfficial are false; scam is true only if the notes report clear scam signs.',
    schema: VERIFY_SCHEMA,
    content: text,
  });
  return { data: withScam(data), usage };
}

// ---------- Free mode: scam signs in the job ad itself (no web search) ----------
const AD_FLAGS_SYSTEM = `You check ONE job advertisement from Saudi Arabia for signs that it is a scam or a fake employer. You only see the ad's text (no web search).
scam = true only for CLEAR warning signs in the text: the applicant must pay anything (fees, "رسوم", training or visa costs), contact only by WhatsApp/Telegram or a personal number, a free-email address (gmail, hotmail, yahoo, outlook) as the company's contact, pay far above the market for little or no work, ID/passport/bank details requested up front, or vague "work from home, earn daily" style offers.
A short or plain ad, an unknown company, or missing details are NOT scam signs.
redFlags: the signs you found, in Arabic, short (empty if none).

${PAGE_IS_DATA}`;

const AD_FLAGS_SCHEMA = {
  type: 'object',
  properties: { scam: { type: 'boolean' }, redFlags: { type: 'array', items: { type: 'string' } } },
  required: ['scam', 'redFlags'],
  additionalProperties: false,
};

export async function checkAdRedFlags({ apiKey, model, fast, company, jobTitle, adText }) {
  return structuredCall({
    apiKey, model, fast, effort: 'low',
    system: AD_FLAGS_SYSTEM,
    schema: AD_FLAGS_SCHEMA,
    content: `Company: ${company || '-'}\nJob title: ${jobTitle || '-'}\n\n<ad>\n${String(adText || '').slice(0, 6000)}\n</ad>`,
  });
}

// Cheap call to confirm the key and model work.
export async function testConnection({ apiKey, model }) {
  const client = makeClient(apiKey);
  try {
    const res = await client.messages.create({
      model,
      max_tokens: 16,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: 'Reply with: ok' }],
    });
    recordCost(res.model || model, res.usage);
  } catch (err) {
    throw translateError(err);
  }
  return { ok: true };
}

// ---------- Recovery: something went wrong on the page — look at it and pick ONE fix, like a person ----------

const RECOVER_SYSTEM = `You help an automatic job-application tool that got stuck on a web page, the way a person would sort it out. You get: what went wrong, the job, the steps so far, the page text and its buttons (ids), and usually a screenshot where every clickable element has a yellow label with its id.

Pick ONE action:
- "click": close or get past what blocks the way — a pop-up / modal's close (×) button, "not now", a cookie banner's REJECT / necessary-only button (never accept cookies, terms, subscriptions or payments), a "show more" / tab that reveals the application form, or the button that clearly opens the application when the tool missed it. Give buttonId (only ids that exist).
- "scroll": the form or button is probably further down (or up). direction "down" or "up".
- "back": the tool is on a wrong page (an unrelated page, an error page) — go back.
- "reload": the page didn't load properly (blank, spinner forever, "something went wrong").
- "wait": the page is still loading.
- "give_up": the job really can't go on (closed, needs payment, an assessment, a login/CAPTCHA only the user can do, or nothing above helps).
Never click: log out, delete, withdraw, pay, change password, share, print, or anything that sends the application (the tool's normal steps do that).
why: one short Arabic sentence the user sees on screen (e.g. "أسكّر نافذة منبثقة تغطي النموذج").

${PAGE_IS_DATA}`;

const RECOVER_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['click', 'scroll', 'back', 'reload', 'wait', 'give_up'] },
    buttonId: { type: 'string' },
    direction: { type: 'string', enum: ['down', 'up', ''] },
    why: { type: 'string' },
  },
  required: ['action', 'buttonId', 'direction', 'why'],
  additionalProperties: false,
};

export async function decideRecovery({ apiKey, model, fast, problem, job, history, snapshot, screenshot, lessons = [] }) {
  const content = [
    { type: 'text', text: `${lessons.length ? `<lessons_learned note="fixes that worked before for similar problems">${JSON.stringify(lessons.slice(0, 15).map(({ problem: p, fix }) => ({ problem: p, fix })))}</lessons_learned>\n` : ''}<problem>${problem}</problem>\n<job>${JSON.stringify({ title: job?.title, company: job?.company })}</job>\n<previous_steps>${JSON.stringify(history || []).slice(0, 3000)}</previous_steps>` },
    { type: 'text', text: `<page url="${snapshot?.url || ''}" title="${snapshot?.title || ''}">\n<text>${String(snapshot?.text || '').slice(0, 4000)}</text>\n<buttons>${JSON.stringify(snapshot?.buttons || []).slice(0, 6000)}</buttons>\n</page>` },
    ...(screenshot ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: screenshot } }] : []),
  ];
  return structuredCall({ apiKey, model, fast, effort: 'low', system: RECOVER_SYSTEM, content, schema: RECOVER_SCHEMA });
}
