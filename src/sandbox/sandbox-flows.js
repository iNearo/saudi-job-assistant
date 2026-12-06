// Simulator site styles: each run of the simulator copies the way a different kind of hiring site works
// (the flow, not anyone's name or logo), so the assistant practises on all of them — a multi-page
// wizard with custom drop-downs, an email + verification-code portal with pop-up editors, a long form in
// folded sections with a privacy page first, and an Arabic government-style portal. The classic modal
// form stays as one of the styles. The style moves on by one every time the simulator is opened.

const STYLES = ['classic', 'wizard', 'otp', 'longform', 'gov'];
const STYLE_NAMES = {
  classic: 'النموذج البسيط (نافذة وحدة)',
  wizard: 'نظام متعدد الصفحات — قوائم منسدلة خاصة و"Save and Continue" (مثل Workday)',
  otp: 'بوابة بالإيميل ورمز تحقق — نوافذ لإضافة الخبرة والتعليم (مثل Oracle)',
  longform: 'صفحة خصوصية أول، ثم نموذج طويل بأقسام مطوية وتحقق عند الإرسال (مثل Taleo / SuccessFactors)',
  gov: 'بوابة حكومية عربية — هوية وطنية وإقرار (مثل جدارات)',
};

const req = true;
const YES_NO = ['Yes', 'No'];
// Each style: steps of fields. Field: [type, name, label, options?, required?]
const FLOWS = {
  wizard: {
    brand: 'Careers', color: '#0b5cad',
    steps: [
      { title: 'Start Your Application', intro: 'How would you like to apply?', choice: ['Autofill with Resume', 'Apply Manually'] },
      { title: 'My Information', fields: [
        ['combo', 'source', 'How Did You Hear About Us?', ['LinkedIn', 'Company Website', 'Job Board', 'Referral'], req],
        ['text', 'first_name', 'Given Name(s)', null, req],
        ['text', 'last_name', 'Family Name', null, req],
        ['email', 'email', 'Email Address', null, req],
        ['combo', 'phone_type', 'Phone Device Type', ['Mobile', 'Landline'], req],
        ['tel', 'phone', 'Phone Number', null, req],
        ['select', 'country', 'Country', ['', 'Saudi Arabia', 'United Arab Emirates', 'Egypt'], req],
        ['text', 'city', 'City', null, req],
      ] },
      { title: 'My Experience', fields: [
        ['exp', 'experience', 'Work Experience', null, req],
        ['file', 'cv_file', 'Resume/CV', null, req],
        ['text', 'linkedin_url', 'LinkedIn Profile', null],
      ] },
      { title: 'Application Questions', fields: [
        ['combo', 'authorized', 'Are you legally authorized to work in Saudi Arabia?', YES_NO, req],
        ['combo', 'sponsorship', 'Will you now or in the future require visa sponsorship?', YES_NO, req],
        ['combo', 'relatives', 'Do you have relatives working for this company?', YES_NO, req],
        ['number', 'experience_years', 'Years of relevant experience', null, req],
      ] },
      { title: 'Voluntary Disclosures', fields: [
        ['checkbox', 'privacy', 'I have read and consent to the Privacy Statement', null, req],
        ['checkbox', 'marketing', 'Send me job alerts and marketing emails (optional)', null],
      ] },
    ],
    next: 'Save and Continue', submit: 'Submit',
  },
  otp: {
    brand: 'Candidate Experience', color: '#0f6e6e',
    steps: [
      { title: 'Apply — Email', fields: [
        ['email', 'email', 'Email Address', null, req],
        ['checkbox', 'terms', 'I agree with the terms and conditions', null, req],
      ], next: 'Next' },
      { title: 'Confirm your email', intro: 'We sent a 6-digit verification code to your email.', fields: [['pin', 'code', 'Verification Code (6 digits)', null, req]], next: 'Verify' },
      { title: 'Contact Information', fields: [
        ['text', 'first_name', 'First Name', null, req],
        ['text', 'last_name', 'Last Name', null, req],
        ['tel', 'phone', 'Phone Number', null, req],
        ['text', 'city', 'Town or City', null, req],
      ], next: 'Next' },
      { title: 'Experience and Education', fields: [
        ['exp', 'experience', 'Experience', null, req],
        ['edu', 'education', 'Education', null, req],
      ], next: 'Next' },
      { title: 'Supporting Documents and E-Signature', fields: [
        ['file', 'cv_file', 'Resume', null, req],
        ['text', 'signature', 'E-Signature — type your full name', null, req],
      ] },
    ],
    next: 'Next', submit: 'Submit',
  },
  longform: {
    brand: 'Talent Portal', color: '#6b2fa3',
    steps: [
      { title: 'Data Privacy Statement', intro: 'Before you apply, please read our data privacy statement. Your data is used only to process your application.', choice: ['Accept', 'Decline'], accept: 'Accept' },
      { title: 'Application', sections: [
        ['Personal Information', [
          ['text', 'full_name', 'Full name', null, req],
          ['email', 'email', 'E-mail', null, req],
          ['tel', 'phone', 'Mobile phone', null, req],
          ['text', 'birth_date', 'Date of birth (DD/MM/YYYY)', null],
          ['select', 'city', 'Location', ['', 'Riyadh', 'Jeddah', 'Dammam', 'Makkah', 'Madinah', 'Other'], req],
        ]],
        ['Education', [
          ['select', 'qualification', 'Highest degree', ['', 'High School', 'Diploma', "Bachelor's", "Master's", 'PhD'], req],
          ['text', 'major', 'Field of study', null, req],
        ]],
        ['Work Experience', [
          ['number', 'experience_years', 'Total years of experience', null, req],
          ['textarea', 'cover_letter', 'Summary of your experience', null],
        ]],
        ['Questions', [
          ['radio', 'notice', 'Notice period', ['Immediately', '1 month', '2 months+'], req],
          ['radio', 'relocate', 'Willing to relocate?', YES_NO, req],
        ]],
        ['Attachments', [['file', 'cv_file', 'CV', null, req]]],
      ] },
    ],
    submit: 'Submit',
  },
  gov: {
    brand: 'البوابة الوطنية للتوظيف', color: '#00703c', rtl: true,
    steps: [
      { title: 'البيانات الشخصية', fields: [
        ['text', 'full_name', 'الاسم الرباعي', null, req],
        ['text', 'national_id', 'رقم الهوية الوطنية', null, req],
        ['tel', 'phone', 'رقم الجوال', null, req],
        ['email', 'email', 'البريد الإلكتروني', null, req],
        ['select', 'city', 'المنطقة', ['', 'الرياض', 'مكة المكرمة', 'المنطقة الشرقية', 'المدينة المنورة', 'القصيم'], req],
      ], next: 'التالي' },
      { title: 'المؤهلات والخبرات', fields: [
        ['select', 'qualification', 'المؤهل العلمي', ['', 'ثانوي', 'دبلوم', 'بكالوريوس', 'ماجستير', 'دكتوراه'], req],
        ['text', 'major', 'التخصص', null, req],
        ['number', 'experience_years', 'سنوات الخبرة', null, req],
        ['radio', 'currently_employed', 'هل أنت على رأس العمل؟', ['نعم', 'لا'], req],
        ['file', 'cv_file', 'السيرة الذاتية (PDF)', null, req],
      ], next: 'التالي' },
      { title: 'الإقرار', fields: [
        ['checkbox', 'declaration_agree', 'أقر بصحة البيانات المدخلة وأتحمل مسؤوليتها', null, req],
      ] },
    ],
    next: 'التالي', submit: 'تقديم الطلب',
  },
};

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c);
  return e;
};

const CSS = `
#sja-flow { position: fixed; inset: 0; z-index: 60; background: #f3f4f6; overflow: auto; font-family: 'Segoe UI', Tahoma, sans-serif; color: #1f2937; }
#sja-flow .fl-top { color: #fff; padding: 14px 24px; font-weight: 700; display: flex; justify-content: space-between; align-items: center; }
#sja-flow .fl-top button { background: transparent; color: #fff; border: 1px solid rgba(255,255,255,.5); border-radius: 6px; padding: 4px 10px; cursor: pointer; }
#sja-flow .fl-wrap { max-width: 760px; margin: 24px auto; display: grid; grid-template-columns: 200px 1fr; gap: 20px; padding: 0 16px; }
#sja-flow .fl-steps { list-style: none; padding: 0; margin: 0; font-size: 13px; }
#sja-flow .fl-steps li { padding: 8px 10px; border-left: 3px solid #d1d5db; color: #6b7280; }
#sja-flow .fl-steps li.on { border-color: var(--c); color: #111827; font-weight: 700; }
#sja-flow .fl-steps li.done { color: #059669; }
#sja-flow .fl-card { background: #fff; border-radius: 8px; padding: 22px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
#sja-flow h2 { margin: 0 0 6px; font-size: 20px; }
#sja-flow .fl-job { color: #6b7280; font-size: 13px; margin-bottom: 14px; }
#sja-flow .fl-field { margin: 12px 0; display: flex; flex-direction: column; gap: 4px; }
#sja-flow .fl-field > label, #sja-flow .fl-lbl { font-size: 13px; font-weight: 600; }
#sja-flow .fl-field input[type=text], #sja-flow .fl-field input[type=email], #sja-flow .fl-field input[type=tel], #sja-flow .fl-field input[type=number], #sja-flow select, #sja-flow textarea { border: 1px solid #9ca3af; border-radius: 4px; padding: 7px 9px; font: inherit; }
#sja-flow .fl-req { color: #b91c1c; }
#sja-flow .fl-err { color: #b91c1c; font-size: 12px; }
#sja-flow .fl-banner { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 8px 12px; border-radius: 6px; font-size: 13px; margin-bottom: 10px; }
#sja-flow .fl-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 18px; }
#sja-flow .fl-btn { background: var(--c); color: #fff; border: 0; border-radius: 6px; padding: 9px 18px; font-weight: 700; cursor: pointer; }
#sja-flow .fl-btn.ghost { background: #fff; color: var(--c); border: 1px solid var(--c); }
#sja-flow .fl-ok { color: #15803d; font-size: 12px; margin-top: 3px; }
#sja-flow .fl-combo { position: relative; }
#sja-flow .fl-combo > button { width: 100%; text-align: start; background: #fff; border: 1px solid #9ca3af; border-radius: 4px; padding: 7px 9px; cursor: pointer; font: inherit; }
#sja-flow .fl-combo ul { position: absolute; z-index: 5; inset-inline: 0; top: 100%; background: #fff; border: 1px solid #9ca3af; list-style: none; margin: 2px 0 0; padding: 4px 0; box-shadow: 0 4px 12px rgba(0,0,0,.15); }
#sja-flow .fl-combo li { padding: 6px 10px; cursor: pointer; }
#sja-flow .fl-combo li:hover { background: #eef2ff; }
#sja-flow .fl-pin { display: flex; gap: 6px; direction: ltr; }
#sja-flow .fl-pin input { width: 38px; height: 42px; text-align: center; font-size: 20px; border: 1px solid #9ca3af; border-radius: 6px; }
#sja-flow .fl-items { font-size: 13px; color: #374151; }
#sja-flow details { border: 1px solid #e5e7eb; border-radius: 6px; margin: 10px 0; padding: 8px 12px; }
#sja-flow summary { font-weight: 700; cursor: pointer; }
#sja-flow .fl-dialog { position: fixed; inset: 0; background: rgba(0,0,0,.35); display: flex; align-items: center; justify-content: center; z-index: 70; }
#sja-flow .fl-dialog > div { background: #fff; border-radius: 8px; padding: 18px 20px; width: min(460px, 92vw); position: relative; }
#sja-flow .fl-x { position: absolute; top: 8px; inset-inline-end: 10px; border: 0; background: none; font-size: 20px; cursor: pointer; }
#sja-flow .fl-inbox { position: fixed; bottom: 16px; left: 16px; width: 260px; background: #fffbea; border: 1px solid #f5d77a; border-radius: 8px; padding: 10px 12px; font-size: 12px; z-index: 65; direction: ltr; }
#sja-flow .fl-style { background: #111827; color: #facc15; font-size: 12px; padding: 6px 24px; }
`;

let state = null; // the open application: { flow, job, step, values, items }

function fieldBox(f, values, errors) {
  const [type, name, label, options, required] = f;
  const id = `fl-${name}`;
  const lab = (forId) => el('label', { for: forId || null }, label, required ? el('span', { class: 'fl-req' }, ' *') : null);
  const err = errors?.[name] ? el('span', { class: 'fl-err', role: 'alert' }, errors[name]) : null;
  const set = (v) => { values[name] = v; };
  let control;
  if (type === 'select') {
    control = el('select', { id, name, onchange: (e) => set(e.target.value) }, options.map((o) => el('option', { value: o, selected: values[name] === o }, o || '— اختر —')));
  } else if (type === 'combo') {
    // A drop-down that isn't a <select>: a button that opens a list (Workday-style).
    const btn = el('button', { type: 'button', id, 'aria-haspopup': 'listbox', 'aria-label': label }, values[name] || 'Select One');
    const wrap = el('div', { class: 'fl-combo' }, btn);
    btn.addEventListener('click', () => {
      if (wrap.querySelector('ul')) { wrap.querySelector('ul').remove(); return; }
      wrap.append(el('ul', { role: 'listbox' }, options.map((o) => el('li', { role: 'option', onclick: () => { set(o); btn.textContent = o; wrap.querySelector('ul').remove(); } }, o))));
    });
    return el('div', { class: 'fl-field' }, el('span', { class: 'fl-lbl' }, label, required ? el('span', { class: 'fl-req' }, ' *') : null), wrap, err);
  } else if (type === 'radio') {
    return el('div', { class: 'fl-field', role: 'radiogroup', 'aria-label': label }, el('span', { class: 'fl-lbl' }, label, required ? el('span', { class: 'fl-req' }, ' *') : null),
      el('div', {}, options.map((o, k) => el('label', { style: 'margin-inline-end:14px' }, el('input', { type: 'radio', name, value: o, checked: values[name] === o, onchange: () => set(o), id: `${id}-${k}` }), ' ', o))), err);
  } else if (type === 'checkbox') {
    return el('div', { class: 'fl-field' }, el('label', {}, el('input', { type: 'checkbox', id, name, checked: !!values[name], onchange: (e) => set(e.target.checked) }), ' ', label, required ? el('span', { class: 'fl-req' }, ' *') : null), err);
  } else if (type === 'file') {
    // Like real sites: once a file is in, its name stays shown even after the page redraws.
    control = el('div', {}, el('input', { type: 'file', id, name, accept: '.pdf,.doc,.docx', onchange: (e) => set(e.target.files?.[0] || values[name] || null) }),
      values[name] ? el('div', { class: 'fl-ok' }, `✓ Uploaded: ${values[name].name || 'file'}`) : null);
  } else if (type === 'textarea') {
    control = el('textarea', { id, name, rows: 3, oninput: (e) => set(e.target.value) }, values[name] || '');
  } else if (type === 'pin') {
    // One box per digit; only typing counts (a value set by a script without typing is ignored).
    const boxes = Array.from({ length: 6 }, (_, k) => el('input', { type: 'text', inputmode: 'numeric', maxlength: 1, 'aria-label': `${label} digit ${k + 1}`, class: 'pin-box' }));
    boxes.forEach((b, k) => b.addEventListener('input', (e) => {
      if (!e.inputType) { b.value = ''; return; }
      b.value = b.value.replace(/\D/g, '').slice(-1);
      values[name] = boxes.map((x) => x.value).join('');
      if (b.value && boxes[k + 1]) boxes[k + 1].focus();
    }));
    return el('div', { class: 'fl-field' }, el('span', { class: 'fl-lbl' }, label, el('span', { class: 'fl-req' }, ' *')), el('div', { class: 'fl-pin' }, boxes), err);
  } else if (type === 'exp' || type === 'edu') {
    // A list filled through a pop-up editor with its own × (closing it without saving loses it).
    const items = (state.items[name] ||= []);
    const list = el('div', { class: 'fl-items' }, items.length ? items.map((x) => el('div', {}, '✓ ', x)) : el('em', {}, 'No entries yet'));
    const add = el('button', { type: 'button', class: 'fl-btn ghost', onclick: () => openEditor(type, name) }, type === 'exp' ? 'Add Experience' : 'Add Education');
    values[name] = items.length ? items.join(' | ') : '';
    return el('div', { class: 'fl-field' }, el('span', { class: 'fl-lbl' }, label, required ? el('span', { class: 'fl-req' }, ' *') : null), list, el('div', {}, add), err);
  } else {
    control = el('input', { type, id, name, value: values[name] || '', oninput: (e) => set(e.target.value), placeholder: /DD\/MM/.test(label) ? 'DD/MM/YYYY' : null });
  }
  return el('div', { class: 'fl-field' }, lab(id), control, err);
}

function openEditor(type, name) {
  const v = {};
  const fields = type === 'exp'
    ? [['text', 'x_title', 'Job Title', null, req], ['text', 'x_company', 'Company', null, req], ['text', 'x_from', 'Start Date (MM/YYYY)', null, req], ['checkbox', 'x_current', 'I currently work here'], ['text', 'x_to', 'End Date (MM/YYYY)']]
    : [['text', 'x_school', 'School / University', null, req], ['select', 'x_degree', 'Degree', ['', 'High School', 'Diploma', "Bachelor's", "Master's"], req], ['text', 'x_major', 'Field of Study', null, req]];
  const box = el('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': type === 'exp' ? 'Add Experience' : 'Add Education' });
  const draw = (errors) => {
    box.replaceChildren(
      el('button', { type: 'button', class: 'fl-x', 'aria-label': 'Close', onclick: () => dlg.remove() }, '×'),
      el('h3', {}, type === 'exp' ? 'Add Experience' : 'Add Education'),
      ...fields.map((f) => fieldBox(f, v, errors)),
      el('div', { class: 'fl-actions' }, el('button', { type: 'button', class: 'fl-btn ghost', onclick: () => dlg.remove() }, 'Cancel'),
        el('button', { type: 'button', class: 'fl-btn', onclick: save }, type === 'exp' ? 'Add Experience' : 'Add Education')),
    );
  };
  const save = () => {
    const errors = {};
    for (const [, n, , , r] of fields) if (r && !v[n]) errors[n] = 'This field is required.';
    if (type === 'exp' && !v.x_current && !v.x_to) errors.x_to = 'Enter an end date or tick "I currently work here".';
    if (Object.keys(errors).length) return draw(errors);
    state.items[name].push(type === 'exp' ? `${v.x_title} — ${v.x_company} (${v.x_from} – ${v.x_current ? 'Present' : v.x_to})` : `${v.x_degree}, ${v.x_major} — ${v.x_school}`);
    dlg.remove();
    render();
  };
  const dlg = el('div', { class: 'fl-dialog' }, box);
  draw();
  document.getElementById('sja-flow').append(dlg);
}

function validate(fields) {
  const errors = {};
  const ar = !!state.flow.rtl;
  for (const [type, name, , , required] of fields) {
    const v = state.values[name];
    if (required && (v == null || v === '' || v === false)) errors[name] = type === 'checkbox' ? (ar ? 'لازم توافق عشان تكمل.' : 'You must tick this to continue.') : (ar ? 'هذا الحقل مطلوب.' : 'This field is required.');
  }
  if (fields.some((f) => f[0] === 'pin') && state.values.code && state.values.code !== state.code) errors.code = 'The code is wrong. Check your email and try again.';
  if (state.values.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(state.values.email)) errors.email = ar ? 'اكتب بريد إلكتروني صحيح.' : 'Enter a valid email address.';
  return errors;
}

function render(errors = null) {
  const { flow, job } = state;
  const step = flow.steps[state.step];
  const root = document.getElementById('sja-flow');
  const last = state.step === flow.steps.length - 1;
  const allFields = step.fields || (step.sections || []).flatMap((s) => s[1]);
  const body = [];
  if (errors && Object.keys(errors).length) body.push(el('div', { class: 'fl-banner', role: 'alert' }, flow.rtl ? `فيه ${Object.keys(errors).length} أخطاء — صلّحها عشان تكمل.` : `Please fix ${Object.keys(errors).length} error(s) before continuing.`));
  if (step.intro) body.push(el('p', {}, step.intro));
  if (step.choice) {
    body.push(el('div', { class: 'fl-actions', style: 'justify-content:flex-start' }, step.choice.map((c, k) => el('button', { type: 'button', class: `fl-btn${k ? ' ghost' : ''}`, onclick: () => {
      if (step.accept && c !== step.accept) { close(); return; }
      state.step++; render();
    } }, c))));
  }
  if (step.fields) body.push(...step.fields.map((f) => fieldBox(f, state.values, errors)));
  if (step.sections) body.push(...step.sections.map(([title, fs], k) => el('details', { open: errors && fs.some((f) => errors[f[1]]) ? true : (k === 0 ? true : null) }, el('summary', {}, title), fs.map((f) => fieldBox(f, state.values, errors)))));
  if (!step.choice) {
    body.push(el('div', { class: 'fl-actions' },
      state.step > 0 && !flow.steps[state.step - 1].choice ? el('button', { type: 'button', class: 'fl-btn ghost', onclick: () => { state.step--; render(); } }, flow.rtl ? 'السابق' : 'Back') : null,
      el('button', { type: 'button', class: 'fl-btn', onclick: () => {
        const errs = validate(allFields);
        if (Object.keys(errs).length) return render(errs);
        if (last) return submit();
        state.step++;
        render();
      } }, last ? flow.submit : (step.next || flow.next || 'Next'))));
  }
  root.querySelector('.fl-card').replaceChildren(el('h2', {}, step.title), el('div', { class: 'fl-job' }, `${job.title} — ${job.company}`), ...body);
  root.querySelector('.fl-steps').replaceChildren(...flow.steps.map((s, k) => el('li', { class: k === state.step ? 'on' : k < state.step ? 'done' : '' }, s.title)));
  // The verification code lands in the simulator's "inbox" once the email step is done.
  const inbox = root.querySelector('.fl-inbox');
  if (inbox) inbox.hidden = !(step.fields || []).some((f) => f[0] === 'pin');
  window.scrollTo(0, 0);
  root.scrollTop = 0;
}

function close() {
  document.getElementById('sja-flow')?.remove();
  document.querySelectorAll('main[data-under-flow]').forEach((m) => { m.hidden = false; m.removeAttribute('data-under-flow'); });
  state = null;
}

function submit() {
  const v = state.values;
  const file = v.cv_file;
  const fields = {
    full_name: v.full_name || [v.first_name, v.last_name].filter(Boolean).join(' '),
    email: v.email || '', phone: v.phone || '', city: v.city || '',
    qualification: v.qualification || '', major: v.major || '', experience_years: v.experience_years || '',
    linkedin_url: v.linkedin_url || '', cv_file_name: file?.name || 'لم يتم إرفاق ملف',
    ...(v.national_id ? { national_id: v.national_id } : {}),
    ...(state.items.experience?.length ? { experience: state.items.experience.join(' | ') } : {}),
    ...(state.items.education?.length ? { education: state.items.education.join(' | ') } : {}),
    ...Object.fromEntries(['source', 'phone_type', 'country', 'authorized', 'sponsorship', 'relatives', 'notice', 'relocate', 'birth_date', 'currently_employed', 'signature', 'cover_letter'].filter((k) => v[k]).map((k) => [k, v[k]])),
    ...(v.privacy != null ? { privacy_consent: !!v.privacy } : {}), ...(v.terms != null ? { terms: !!v.terms } : {}),
    ...(v.marketing ? { marketing_opt_in: true } : {}),
    ...(v.declaration_agree != null ? { declaration_agree: !!v.declaration_agree } : {}),
  };
  const payload = {
    submission_id: `SUB-${Math.floor(100000 + Math.random() * 900000)}`,
    timestamp: new Date().toLocaleString('ar-SA'), iso_timestamp: new Date().toISOString(),
    job_id: state.job.id, job_title: `${state.job.title} [${state.style}]`, cv_url: file ? URL.createObjectURL(file) : '', fields,
  };
  close();
  window.sjaSandbox?.finalizeSubmission(payload);
}

function openFlow(style, job) {
  if (state) close(); // the last job's form, if it was left open
  const flow = FLOWS[style];
  state = { style, flow, job, step: 0, values: {}, items: {}, code: String(Math.floor(100000 + Math.random() * 900000)) };
  const root = el('div', { id: 'sja-flow', dir: flow.rtl ? 'rtl' : 'ltr', style: `--c:${flow.color}` },
    el('div', { class: 'fl-style' }, `المحاكي يقلّد: ${STYLE_NAMES[style]}`),
    el('div', { class: 'fl-top', style: `background:${flow.color}` }, el('span', {}, flow.brand), el('button', { type: 'button', onclick: close }, flow.rtl ? 'خروج' : 'Exit')),
    el('div', { class: 'fl-wrap' }, el('ol', { class: 'fl-steps', 'aria-label': 'Steps' }), el('main', { class: 'fl-card' })),
    style === 'otp' ? el('aside', { class: 'fl-inbox', 'aria-label': 'Simulator inbox', hidden: true }, el('b', {}, '📧 Simulator inbox'), el('div', {}, `From: no-reply@careers.example — Your verification code is ${state.code}`)) : null,
  );
  // Like a real site moving to its application pages: the job list underneath is gone while applying.
  document.querySelectorAll('main').forEach((m) => { m.hidden = true; m.setAttribute('data-under-flow', ''); });
  document.body.append(root);
  render();
}

// Which style this visit uses: ?style=… to pick one, else the next in turn (saved between visits).
async function pickStyle() {
  const forced = new URLSearchParams(location.search).get('style');
  if (STYLES.includes(forced)) return forced;
  const { sandboxStyle = -1 } = await chrome.storage.local.get('sandboxStyle').catch(() => ({}));
  const next = (sandboxStyle + 1) % STYLES.length;
  chrome.storage.local.set({ sandboxStyle: next }).catch(() => {});
  return STYLES[next];
}

export async function startFlows() {
  document.head.append(el('style', {}, CSS));
  const style = await pickStyle();
  window.sjaStyle = style;
  // Shown at the top of the simulator, so it's clear which kind of site this run copies.
  const note = el('div', { style: 'background:#111827;color:#facc15;font:600 13px/1.6 Cairo,system-ui;padding:6px 16px;text-align:center' }, `المحاكي هالمرة يقلّد: ${STYLE_NAMES[style]} — كل تشغيل ينتقل لأسلوب ثاني`);
  document.body.prepend(note);
  window.sjaSandbox?.logBotEvent?.('STYLE', `Simulator style: ${style}`, 'text-amber-400');
  if (style === 'classic') return;
  // A new job (the run moves to #JOB-…) starts on the job list again, not inside the last job's form.
  window.addEventListener('hashchange', () => { if (state) close(); });
  // Other styles: "Apply" opens that style's flow instead of the classic pop-up form.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.btn-apply');
    if (!btn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const job = window.sjaSandbox?.MOCK_JOBS?.find((j) => j.id === btn.dataset.jobId) || { id: btn.dataset.jobId, title: '', company: '' };
    window.sjaSandbox?.logBotEvent?.('CLICK_APPLY', `Opened ${style} application for ${job.id}`, 'text-sky-400');
    openFlow(style, job);
  }, true);
}
