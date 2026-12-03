// Requests for the tasks the built-in model learns: { system, schema, content }.
// Pure (no SDK, no chrome APIs) so the extension and the training scripts build IDENTICAL prompts.
import {
  SEARCH_PROFILE_SCHEMA, ANALYSIS_SCHEMA, TAILORED_SCHEMA, FILL_PLAN_SCHEMA, APPLY_STEP_SCHEMA,
} from './profile-schema.js';
import { compactCandidate, formProfile, screenBrief } from './candidate-views.js';
import {
  MAX_JOB_CHARS, SEARCH_PROFILE_SYSTEM, ANALYZE_SYSTEM, SCREEN_SYSTEM, TAILOR_SYSTEM, FILL_SYSTEM, APPLY_STEP_SYSTEM,
} from './prompts.js';

export const SCREEN_SCHEMA = {
  type: 'object',
  properties: { keep: { type: 'array', items: { type: 'string' } } },
  required: ['keep'],
  additionalProperties: false,
};

export const searchProfileRequest = ({ profile }) => ({
  system: SEARCH_PROFILE_SYSTEM,
  schema: SEARCH_PROFILE_SCHEMA,
  content: `Profile (JSON):\n${JSON.stringify(profile)}`,
});

export const analyzeRequest = ({ profile, searchProfile, job }) => ({
  system: ANALYZE_SYSTEM,
  schema: ANALYSIS_SCHEMA,
  content: [
    // Same candidate block on every job -> cached prefix (faster, cheaper repeats).
    { type: 'text', text: `<candidate>\n${JSON.stringify(compactCandidate(profile, searchProfile))}\n</candidate>`, cache_control: { type: 'ephemeral' } },
    {
      type: 'text',
      text: `<job_page url="${job.url}">\n${job.title ? `Page title: ${job.title}\n\n` : ''}${job.text.slice(0, MAX_JOB_CHARS)}\n</job_page>`,
    },
  ],
});

export const screenRequest = ({ profile, searchProfile, jobs }) => ({
  system: SCREEN_SYSTEM,
  schema: SCREEN_SCHEMA,
  content: `<candidate>${JSON.stringify(screenBrief(profile, searchProfile))}</candidate>\n<jobs>${JSON.stringify(jobs.map(({ id, title, company }) => ({ id, title, company })))}</jobs>`,
});

export const tailorRequest = ({ profile, analysis, jobText }) => ({
  system: TAILOR_SYSTEM,
  schema: TAILORED_SCHEMA,
  content: [
    { type: 'text', text: `<profile>\n${JSON.stringify(profile)}\n</profile>` },
    {
      type: 'text',
      text: `<job title="${analysis.job?.title || ''}" company="${analysis.job?.company || ''}">\nKeywords: ${(analysis.keywords || []).join(', ')}\n\n${(jobText || '').slice(0, MAX_JOB_CHARS)}\n</job>`,
    },
  ],
});

export const fillRequest = ({ profile, searchProfile, form }) => ({
  system: FILL_SYSTEM,
  schema: FILL_PLAN_SCHEMA,
  content: [
    { type: 'text', text: `<candidate>\n${JSON.stringify(formProfile(profile, searchProfile))}\n</candidate>` },
    { type: 'text', text: `<form url="${form.url}" title="${form.title}">\n${JSON.stringify(form.fields, null, 1)}\n</form>` },
  ],
});

const lessonsText = (lessons = []) => (lessons.length ? `<lessons_learned>${JSON.stringify(lessons.slice(0, 15).map(({ problem, fix, site }) => ({ problem, fix, site })))}</lessons_learned>\n` : '');

export const applyStepRequest = ({ profile, searchProfile, answers = [], lessons = [], job, history, snapshot, fields, screenshot }) => ({
  system: APPLY_STEP_SYSTEM,
  schema: APPLY_STEP_SCHEMA,
  content: [
    { type: 'text', text: `<candidate>\n${JSON.stringify(formProfile(profile, searchProfile))}\n</candidate>`, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: `${lessonsText(lessons)}<user_answers>${JSON.stringify(answers.map(({ question, answer }) => ({ question, answer })))}</user_answers>\n<job>${JSON.stringify(job)}</job>\n<previous_steps>${JSON.stringify(history)}</previous_steps>` },
    {
      type: 'text',
      text: `<page url="${snapshot.url}" title="${snapshot.title}" page_flags="sign_up=${!!snapshot.isSignup} passwords_filled_by_system=${!!snapshot.passwordsFilled} has_captcha=${snapshot.hasCaptcha}">\n<text>${snapshot.text}</text>\n<fields>${JSON.stringify(fields)}</fields>\n<buttons>${JSON.stringify(snapshot.buttons)}</buttons>\n<file_inputs>${JSON.stringify(snapshot.fileInputs)}</file_inputs>\n</page>`,
    },
    // "Eyes": what the page looks like, buttons labelled with their ids (Gemini / Claude only).
    ...(screenshot ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: screenshot } }] : []),
  ],
});

// Task name -> system prompt, for recognising trainable requests.
export const TRAINABLE_SYSTEMS = new Map([
  [ANALYZE_SYSTEM, 'analyzeJob'], [SCREEN_SYSTEM, 'screenTitles'], [TAILOR_SYSTEM, 'tailorResume'],
  [FILL_SYSTEM, 'planFormFill'], [APPLY_STEP_SYSTEM, 'applyStep'], [SEARCH_PROFILE_SYSTEM, 'generateSearchProfile'],
]);

/** Content blocks -> the single text the built-in model sees (and is trained on). */
export const flattenText = (content) => (typeof content === 'string' ? content : content.map((b) => b.text).join('\n\n'));
