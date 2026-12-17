/* How each applicant-tracking system that Saudi companies host their careers pages on works — given to the smart agent on those pages
   so it doesn't relearn Workday on every company. (from the earlier saudi-job-assistant; Workday notes draw on workday-autofill, MIT,
   github.com/HarshadLambate/workday-autofill — its page flow and the hidden «beecatcher» box only bots fill) */
(function (g) {
  const HA = (g.HA = g.HA || {});
  const ATS = [
    {
      id: 'workday',
      name: 'Workday',
      host: /(^|\.)(myworkdayjobs|myworkdaysite|workday)\.com$/,
      hints: [
        'Workday: the posting\'s "Apply" opens a choice — pick "Use My Last Application" only when ACCOUNT says the candidate has an account here, otherwise "Apply Manually" (not "Autofill with Resume": it fills fields with misread text).',
        'Workday needs an account per company: "Sign In" / "Create Account" pages are handled by the system (passwords are never yours to fill).',
        'Pages come in order (My Information, My Experience, Application Questions, Voluntary Disclosures, Self Identify, Review). Each page ends with "Save and Continue", which only saves a draft. The application is sent only by "Submit" on the Review page.',
        'Dropdowns are buttons (a button that opens a list): give the exact option text a person would pick. "How Did You Hear About Us?" is a picker: give the job site this job came from (e.g. "LinkedIn") or "Job Board" / "Company Website".',
        'Dates are split into parts (labels end in "— Month", "— Day", "— Year"): fill each part on its own as digits (Month "03", Year "2021").',
        'My Experience: for each job and each degree in the candidate data, press "Add" under Work Experience / Education and fill that numbered block ("Work Experience 2 — Job Title"). Attach the CV in the Resume/CV upload when it is empty.',
        'Voluntary Disclosures / Self Identify (gender, ethnicity, veteran, disability) are optional: choose "I do not wish to answer" / "I don\'t wish to answer" where such an option exists.',
        'A red error banner at the top of the page ("Errors Found") lists required fields still empty: fill those before pressing "Save and Continue" again.',
      ],
    },
    {
      id: 'successfactors',
      name: 'SAP SuccessFactors',
      host: /(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu))$/,
      hints: [
        'SuccessFactors: "Apply Now" may ask to sign in or "Create an account" first (handled by the system). A data privacy statement may open first — the consent rules apply.',
        'The application is usually ONE long page with sections (profile, experience, education, questions, attachments). Scroll through every section; fill all of it before the final "Apply" / "Submit" at the bottom.',
        'Repeating sections (Work Experience, Education) have an "Add" link per entry. Date pickers often want dd/MM/yyyy.',
      ],
    },
    {
      id: 'taleo',
      name: 'Oracle Taleo',
      host: /(^|\.)taleo\.net$/,
      hints: [
        'Taleo: multi-page. The first page is often a privacy agreement (consent rules apply), then pages with "Save and Continue". The application is sent only by "Submit" on the last page.',
      ],
    },
    {
      id: 'oracle',
      name: 'Oracle Recruiting Cloud',
      host: /(^|\.)oraclecloud\.com$/,
      hints: [
        'Oracle Recruiting: the first step asks for an email and then a verification code sent to it — that code is need_user. After it, the form is one page of sections ending with "Submit".',
      ],
    },
    {
      id: 'smartrecruiters',
      name: 'SmartRecruiters',
      host: /(^|\.)smartrecruiters\.com$/,
      hints: [
        'SmartRecruiters: "I\'m interested" opens the form. Attach the CV first (the page may then fill some fields from it — check them). The application is sent by the final "Submit" / "Send".',
      ],
    },
    {
      id: 'greenhouse',
      name: 'Greenhouse',
      host: /(^|\.)greenhouse\.io$/,
      hints: [
        'Greenhouse: one page. Resume/CV "Attach" first, then contact fields and the company\'s questions. The voluntary EEOC section is optional. "Submit Application" sends it.',
      ],
    },
    {
      id: 'lever',
      name: 'Lever',
      host: /(^|\.)lever\.co$/,
      hints: [
        'Lever: one page. "Resume/CV" upload first, then a single "Full name" field and the company\'s questions. "Submit application" sends it.',
      ],
    },
    {
      id: 'workable',
      name: 'Workable',
      host: /(^|\.)workable\.com$/,
      hints: [
        'Workable: "Apply for this job" opens the form (sometimes a few short steps). "Submit application" sends it.',
      ],
    },
    {
      id: 'icims',
      name: 'iCIMS',
      host: /(^|\.)icims\.com$/,
      hints: [
        'iCIMS: an email page first, then account / profile pages and the questions, often inside a frame. The application is sent by the last "Submit".',
      ],
    },
    {
      id: 'ashby',
      name: 'Ashby',
      host: /(^|\.)ashbyhq\.com$/,
      hints: ['Ashby: one page; "Submit Application" sends it.'],
    },
  ];

  /* { id, name, hints } for the page's tracking system, or null */
  HA.atsFor = (url) => {
    let host; try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
    const a = ATS.find((x) => x.host.test(host));
    return a ? { id: a.id, name: a.name, hints: a.hints } : null;
  };
})(globalThis);
