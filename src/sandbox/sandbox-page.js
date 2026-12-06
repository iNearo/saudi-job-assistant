// The simulator's own behaviour (from the user's test page), moved out of an inline <script>.
// ==========================================
        // 1. بيانات الوظائف الافتراضية (تحاكي السوق السعودي)
        // ==========================================
        const MOCK_JOBS = [
            {
                id: "JOB-101",
                title: "مشرف عمليات ومرافق",
                company: "شركة تطوير الخدمات اللوجستية",
                city: "جدة",
                sector: "القطاع الخاص - دعم توطين",
                salary: "8,500 - 11,000 ريال",
                type: "دوام كامل",
                postedAt: "منذ ساعتين",
                description: "الإشراف على سير العمليات اليومية في المرافق، متابعة عقود الصيانة والنظافة، ورفع تقارير الأداء للإدارة."
            },
            {
                id: "JOB-102",
                title: "أخصائي مراقبة جودة",
                company: "مصنع الأغذية الوطنية المتقدمة",
                city: "الرياض",
                sector: "الصناعة والإنتاج",
                salary: "9,000 - 12,500 ريال",
                type: "دوام كامل",
                postedAt: "منذ 4 ساعات",
                description: "تطبيق معايير الجودة وسلامة الغذاء (HACCP / ISO)، فحص خطوط الإنتاج، والتأكد من مطابقة المواصفات القياسية."
            },
            {
                id: "JOB-103",
                title: "مدير مناوب (Shift Manager)",
                company: "مجموعة الضيافة والتموين الحديثة",
                city: "جدة",
                sector: "التشغيل والإدارة",
                salary: "10,000 - 13,000 ريال",
                type: "دوام كامل (نظام ورديات)",
                postedAt: "منذ يوم واحد",
                description: "إدارة فريق العمل خلال الوردية، توزيع المهام، حل المشكلات التشغيلية الفورية، وضمان تحقيق مستهدفات الخدمة."
            },
            {
                id: "JOB-104",
                title: "مهندس شبكات وأمن معلومات",
                company: "شركة الحلول السحابية الرقمية",
                city: "الدمام",
                sector: "تقنية المعلومات",
                salary: "12,000 - 16,000 ريال",
                type: "دوام كامل",
                postedAt: "منذ يومين",
                description: "إدارة وصيانة البنية التحتية للشبكات، مراقبة جدران الحماية، والاستجابة لحوادث الأمن السيبراني."
            },
            {
                id: "JOB-105",
                title: "أخصائي مختبر وتحاليل كيميائية",
                company: "مختبرات الجودة والمعايرة",
                city: "مكة المكرمة",
                sector: "العلوم والمختبرات",
                salary: "7,500 - 9,500 ريال",
                type: "دوام كامل",
                postedAt: "منذ 3 أيام",
                description: "إجراء الفحوصات المخبرية للعينات، معايرة الأجهزة الدقيقة، وتوثيق النتائج وفق المعايير المعتمدة."
            }
        ];

        // ==========================================
        // 2. حالة التطبيق (State Management)
        // ==========================================
        let appliedJobIds = new Set();
        let submissionsHistory = [];
        let pendingSubmissionPayload = null;
        let eventCount = 0;

        // ==========================================
        // 3. دوال التتبع وتسجيل الأحداث (Live Bot Inspector)
        // ==========================================
        function getTimestamp() {
            const now = new Date();
            return now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0');
        }

        function logBotEvent(actionType, details, colorClass = "text-emerald-400") {
            eventCount++;
            document.getElementById('tabEventCount').textContent = eventCount;

            const container = document.getElementById('eventLogContainer');
            const entry = document.createElement('div');
            entry.className = "border-b border-slate-800/70 pb-1 break-all";
            entry.innerHTML = `<span class="text-slate-500">[${getTimestamp()}]</span> <span class="${colorClass} font-semibold">${actionType}:</span> <span class="text-slate-200">${escapeHtml(details)}</span>`;
            
            container.appendChild(entry);
            container.scrollTop = container.scrollHeight;
        }

        function escapeHtml(str) {
            if (str === null || str === undefined) return '';
            return String(str)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;");
        }

        function showToast(message, isError = false) {
            const toast = document.getElementById('toastNotification');
            const msgEl = document.getElementById('toastMessage');
            const iconEl = document.getElementById('toastIcon');

            msgEl.textContent = message;
            iconEl.className = `w-2.5 h-2.5 rounded-full ${isError ? 'bg-rose-500' : 'bg-emerald-400'}`;

            toast.classList.remove('hidden');
            requestAnimationFrame(() => {
                toast.classList.remove('translate-y-4', 'opacity-0');
            });

            setTimeout(() => {
                toast.classList.add('translate-y-4', 'opacity-0');
                setTimeout(() => toast.classList.add('hidden'), 300);
            }, 3500);
        }

        // ==========================================
        // 4. عرض الوظائف وتصفيتها
        // ==========================================
        function renderJobs(jobsToRender = MOCK_JOBS) {
            const container = document.getElementById('jobsListContainer');
            const badge = document.getElementById('jobsCountBadge');
            badge.textContent = `${jobsToRender.length} وظائف متاحة`;

            if (jobsToRender.length === 0) {
                container.innerHTML = `
                    <div class="bg-white rounded-2xl p-8 text-center border border-slate-200">
                        <p class="text-slate-600 font-bold">لا توجد وظائف مطابقة لمعايير البحث الحالية.</p>
                    </div>
                `;
                return;
            }

            container.innerHTML = jobsToRender.map(job => {
                const isApplied = appliedJobIds.has(job.id);
                return `
                    <article class="job-card bg-white rounded-2xl p-5 shadow-sm border ${isApplied ? 'border-emerald-300 bg-emerald-50/20' : 'border-slate-200 hover:border-emerald-400'} transition" data-job-id="${job.id}">
                        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                            <div class="space-y-2">
                                <div class="flex flex-wrap items-center gap-2">
                                    <span class="text-xs font-mono font-bold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">${job.id}</span>
                                    <span class="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700">${job.sector}</span>
                                    <span class="text-xs text-slate-400">${job.postedAt}</span>
                                </div>
                                <h3 class="text-lg font-extrabold text-slate-900">${job.title}</h3>
                                <p class="text-sm font-semibold text-slate-600">${job.company}</p>
                                <p class="text-xs text-slate-500 leading-relaxed max-w-2xl">${job.description}</p>
                                
                                <div class="flex flex-wrap items-center gap-4 pt-2 text-xs font-bold text-slate-600">
                                    <span class="flex items-center gap-1">
                                        <svg class="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                                        ${job.city}
                                    </span>
                                    <span class="flex items-center gap-1">
                                        <svg class="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                                        ${job.salary}
                                    </span>
                                    <span class="flex items-center gap-1">
                                        <svg class="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                                        ${job.type}
                                    </span>
                                </div>
                            </div>

                            <div class="sm:self-center shrink-0">
                                ${isApplied ? `
                                    <button type="button" disabled class="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-sm flex items-center justify-center gap-1.5 cursor-default">
                                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"></path></svg>
                                        تم التقديم
                                    </button>
                                ` : `
                                    <button type="button" 
                                        id="apply-btn-${job.id}" 
                                        name="apply_job_${job.id}"
                                        data-job-id="${job.id}" 
                                        data-job-title="${job.title}"
                                        aria-label="التقديم على وظيفة ${job.title}"
                                        class="btn-apply w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm shadow-sm transition cursor-pointer">
                                        التقديم على الوظيفة
                                    </button>
                                `}
                            </div>
                        </div>
                    </article>
                `;
            }).join('');
        }

        // ==========================================
        // 5. إدارة نافذة التقديم والنموذج
        // ==========================================
        function openApplicationModal(jobId) {
            const job = MOCK_JOBS.find(j => j.id === jobId);
            if (!job) return;

            logBotEvent("CLICK_APPLY", `Opened application form for ${job.id} (${job.title})`, "text-sky-400");

            // إعادة تعيين النموذج وإخفاء رسائل الخطأ
            const form = document.getElementById('jobApplicationForm');
            form.reset();
            document.getElementById('formErrorBanner').classList.add('hidden');

            // تعبئة بيانات الوظيفة في النافذة
            document.getElementById('modalJobCode').textContent = job.id;
            document.getElementById('modalJobTitle').textContent = `التقديم على: ${job.title}`;
            document.getElementById('modalJobCompany').textContent = `${job.company} • ${job.city}`;
            document.getElementById('formJobId').value = job.id;
            document.getElementById('formJobTitle').value = job.title;

            document.getElementById('applicationModal').classList.remove('hidden');
        }

        function closeApplicationModal() {
            document.getElementById('applicationModal').classList.add('hidden');
        }

        // جمع البيانات من النموذج بدقة (بما في ذلك اسم الملف المرفق)
        function extractFormData() {
            const form = document.getElementById('jobApplicationForm');
            const formData = new FormData(form);
            const cvInput = document.getElementById('cv_file');
            const fileName = cvInput.files && cvInput.files.length > 0 ? cvInput.files[0].name : "لم يتم إرفاق ملف";
            // Keep the attached CV itself so it can be opened from the inspector.
            const cvUrl = cvInput.files && cvInput.files.length > 0 ? URL.createObjectURL(cvInput.files[0]) : "";

            return {
                submission_id: "SUB-" + Math.floor(100000 + Math.random() * 900000),
                timestamp: new Date().toLocaleString('ar-SA'),
                iso_timestamp: new Date().toISOString(),
                job_id: formData.get('job_id'),
                job_title: formData.get('job_title'),
                cv_url: cvUrl,
                fields: {
                    full_name: formData.get('full_name') || "",
                    national_id: formData.get('national_id') || "",
                    email: formData.get('email') || "",
                    phone: formData.get('phone') || "",
                    city: formData.get('city') || "",
                    qualification: formData.get('qualification') || "",
                    major: formData.get('major') || "",
                    experience_years: formData.get('experience_years') || "0",
                    expected_salary: formData.get('expected_salary') || "",
                    linkedin_url: formData.get('linkedin_url') || "",
                    cv_file_name: fileName,
                    has_license: formData.get('has_license') || "غير محدد",
                    currently_employed: formData.get('currently_employed') || "غير محدد",
                    cover_letter: formData.get('cover_letter') || "",
                    declaration_agree: document.getElementById('declaration_agree').checked
                }
            };
        }

        function finalizeSubmission(payload) {
            submissionsHistory.unshift(payload);
            appliedJobIds.add(payload.job_id);

            logBotEvent("FORM_SUBMITTED", `Application ${payload.submission_id} completed for ${payload.job_id}`, "text-emerald-400");

            closeApplicationModal();
            document.getElementById('confirmationDialog').classList.add('hidden');
            
            renderJobs(getFilteredJobs());
            renderSubmissionsInspector();
            showToast(`تم تسجيل التقديم على (${payload.job_title}) بنجاح!`);
        }

        // ==========================================
        // 6. عرض المخرجات في لوحة مراقبة البوت
        // ==========================================
        function renderSubmissionsInspector() {
            const listEl = document.getElementById('submissionsList');
            const emptyEl = document.getElementById('emptySubmissionsState');
            const count = submissionsHistory.length;

            document.getElementById('tabSubCount').textContent = count;
            document.getElementById('mobileSubCount').textContent = count;

            if (count === 0) {
                emptyEl.classList.remove('hidden');
                listEl.innerHTML = '';
                return;
            }

            emptyEl.classList.add('hidden');

            const fieldLabels = {
                full_name: "الاسم الكامل",
                national_id: "رقم الهوية",
                email: "البريد الإلكتروني",
                phone: "رقم الجوال",
                city: "المدينة",
                qualification: "المؤهل العلمي",
                major: "التخصص",
                experience_years: "سنوات الخبرة",
                expected_salary: "الراتب المتوقع",
                linkedin_url: "رابط LinkedIn",
                cv_file_name: "ملف السيرة الذاتية",
                has_license: "رخصة قيادة",
                currently_employed: "على رأس العمل",
                cover_letter: "النبذة التعريفية",
                declaration_agree: "الإقرار"
            };

            listEl.innerHTML = submissionsHistory.map((sub, idx) => {
                const rowsHtml = Object.entries(sub.fields).map(([key, val]) => {
                    let displayVal = typeof val === 'boolean' ? (val ? 'نعم (موافق)' : 'لا') : (val ? escapeHtml(val) : '<span class="text-slate-500 italic">فارغ</span>');
                    if (key === 'cv_file_name' && sub.cv_url) displayVal += ` — <a href="${sub.cv_url}" target="_blank" class="cv-open">افتح السيرة 📄</a>`;
                    return `
                        <tr class="border-b border-slate-800/80 last:border-0">
                            <td class="py-1.5 px-2 text-slate-400 font-semibold w-1/3">${fieldLabels[key] || key}</td>
                            <td class="py-1.5 px-2 text-slate-100 font-mono text-[11px] break-all">${displayVal}</td>
                        </tr>
                    `;
                }).join('');

                return `
                    <div class="bg-slate-950 rounded-xl border border-slate-800 overflow-hidden">
                        <div class="bg-slate-800/80 px-3.5 py-2.5 flex items-center justify-between">
                            <div>
                                <span class="text-[11px] font-mono text-emerald-400 font-bold">${sub.submission_id}</span>
                                <h4 class="text-xs font-extrabold text-white">${sub.job_title} (${sub.job_id})</h4>
                            </div>
                            <span class="text-[10px] text-slate-400">${sub.timestamp}</span>
                        </div>
                        
                        <div class="p-2">
                            <table class="w-full text-right text-xs">
                                <tbody>${rowsHtml}</tbody>
                            </table>
                        </div>

                        <details class="border-t border-slate-800 bg-slate-900/40">
                            <summary class="px-3.5 py-2 text-[11px] font-mono text-sky-400 cursor-pointer hover:text-sky-300 select-none">
                                عرض المخرجات الخام (Raw JSON Output)
                            </summary>
                            <pre dir="ltr" class="p-3 text-[11px] font-mono text-emerald-300 bg-slate-950 overflow-x-auto text-left">${escapeHtml(JSON.stringify(sub, null, 2))}</pre>
                        </details>
                    </div>
                `;
            }).join('');
        }

        // ==========================================
        // 7. مستمعات الأحداث والتفاعلات (DOM Listeners)
        // ==========================================
        function getFilteredJobs() {
            const kw = document.getElementById('searchKeyword').value.trim().toLowerCase();
            const city = document.getElementById('filterCity').value;

            return MOCK_JOBS.filter(job => {
                const matchKw = !kw || job.title.toLowerCase().includes(kw) || job.description.toLowerCase().includes(kw) || job.company.toLowerCase().includes(kw);
                const matchCity = !city || job.city === city;
                return matchKw && matchCity;
            });
        }

        // Extension pages allow no inline handlers: one listener for every card's apply button.
        document.getElementById('jobsListContainer').addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-apply');
            if (btn) openApplicationModal(btn.dataset.jobId);
        });

        {
            renderJobs();

            // البحث والتصفية
            document.getElementById('btnSearchJobs').addEventListener('click', () => {
                const kw = document.getElementById('searchKeyword').value;
                const city = document.getElementById('filterCity').value;
                logBotEvent("SEARCH_JOBS", `keyword="${kw}", city="${city}"`, "text-amber-400");
                renderJobs(getFilteredJobs());
            });

            document.getElementById('searchKeyword').addEventListener('input', () => renderJobs(getFilteredJobs()));
            document.getElementById('filterCity').addEventListener('change', () => renderJobs(getFilteredJobs()));

            // تتبع جميع حقول النموذج لحظياً أثناء تعبئتها من الأداة أو المستخدم
            const trackedInputs = document.querySelectorAll('.bot-track');
            trackedInputs.forEach(el => {
                const eventName = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio' || el.type === 'file') ? 'change' : 'input';
                el.addEventListener(eventName, (e) => {
                    let val = e.target.value;
                    if (e.target.type === 'checkbox') val = e.target.checked;
                    if (e.target.type === 'file') val = e.target.files[0] ? e.target.files[0].name : 'none';
                    logBotEvent("FIELD_UPDATED", `${e.target.name || e.target.id} = "${val}"`, "text-purple-300");
                });
            });

            // إرسال النموذج
            document.getElementById('jobApplicationForm').addEventListener('submit', (e) => {
                e.preventDefault();
                const form = e.target;
                const errorBanner = document.getElementById('formErrorBanner');

                if (!form.checkValidity()) {
                    errorBanner.classList.remove('hidden');
                    logBotEvent("VALIDATION_FAILED", "Missing required fields or declaration checkbox", "text-rose-400");
                    form.reportValidity();
                    return;
                }

                errorBanner.classList.add('hidden');
                const payload = extractFormData();
                const requireConfirmation = document.getElementById('toggleConfirmStep').checked;

                if (requireConfirmation) {
                    pendingSubmissionPayload = payload;
                    document.getElementById('confirmJobNameText').textContent = `${payload.job_title} (${payload.job_id})`;
                    document.getElementById('confirmationDialog').classList.remove('hidden');
                    logBotEvent("CONFIRM_DIALOG_SHOWN", `Waiting for final confirmation click on ${payload.job_id}`, "text-amber-400");
                } else {
                    finalizeSubmission(payload);
                }
            });

            // أزرار نافذة التأكيد
            document.getElementById('btnFinalConfirm').addEventListener('click', () => {
                if (pendingSubmissionPayload) {
                    finalizeSubmission(pendingSubmissionPayload);
                    pendingSubmissionPayload = null;
                }
            });

            document.getElementById('btnCancelConfirm').addEventListener('click', () => {
                document.getElementById('confirmationDialog').classList.add('hidden');
                logBotEvent("CONFIRM_CANCELLED", "Returned to form review", "text-slate-400");
            });

            // إغلاق نافذة التقديم
            document.getElementById('btnCloseModal').addEventListener('click', closeApplicationModal);
            document.getElementById('btnCancelForm').addEventListener('click', closeApplicationModal);

            // تبديل وضع نافذة التأكيد
            document.getElementById('toggleConfirmStep').addEventListener('change', (e) => {
                const label = document.getElementById('confirmModeLabel');
                if (e.target.checked) {
                    label.textContent = "مفعّل (خطوتين مثل جدارات)";
                    label.className = "font-bold text-emerald-400";
                } else {
                    label.textContent = "معطّل (إرسال مباشر)";
                    label.className = "font-bold text-amber-400";
                }
            });

            // تبويبات لوحة المراقبة
            document.querySelectorAll('.inspector-tab').forEach(tab => {
                tab.addEventListener('click', () => {
                    document.querySelectorAll('.inspector-tab').forEach(t => {
                        t.classList.remove('border-emerald-500', 'text-emerald-400', 'bg-slate-900/50');
                        t.classList.add('border-transparent', 'text-slate-400');
                    });
                    tab.classList.add('border-emerald-500', 'text-emerald-400', 'bg-slate-900/50');
                    tab.classList.remove('border-transparent', 'text-slate-400');

                    const target = tab.getAttribute('data-tab');
                    document.getElementById('tab-submissions').classList.toggle('hidden', target !== 'submissions');
                    document.getElementById('tab-live-events').classList.toggle('hidden', target !== 'live-events');
                });
            });

            // نسخ JSON
            document.getElementById('btnCopyJson').addEventListener('click', () => {
                if (submissionsHistory.length === 0) {
                    showToast("لا توجد بيانات لنسخها حالياً", true);
                    return;
                }
                const jsonStr = JSON.stringify(submissionsHistory, null, 2);
                const tempTextarea = document.createElement('textarea');
                tempTextarea.value = jsonStr;
                document.body.appendChild(tempTextarea);
                tempTextarea.select();
                document.execCommand('copy');
                document.body.removeChild(tempTextarea);
                showToast("تم نسخ مخرجات JSON إلى الحافظة");
            });

            // تصفير الكل
            document.getElementById('btnResetAll').addEventListener('click', () => {
                appliedJobIds.clear();
                submissionsHistory = [];
                pendingSubmissionPayload = null;
                eventCount = 0;
                document.getElementById('tabEventCount').textContent = "0";
                document.getElementById('eventLogContainer').innerHTML = '<div class="text-slate-500">// Log cleared. Ready for new test run...</div>';
                renderJobs(getFilteredJobs());
                renderSubmissionsInspector();
                showToast("تمت إعادة تعيين جميع الوظائف والسجلات");
            });

            // مسح سجل الأحداث فقط
            document.getElementById('btnClearEvents').addEventListener('click', () => {
                eventCount = 0;
                document.getElementById('tabEventCount').textContent = "0";
                document.getElementById('eventLogContainer').innerHTML = '<div class="text-slate-500">// Event log cleared...</div>';
            });

            // زر الجوال لإظهار/إخفاء لوحة المراقبة
            document.getElementById('toggleInspectorMobile').addEventListener('click', () => {
                const panel = document.getElementById('inspectorPanel');
                panel.classList.toggle('hidden');
                if (!panel.classList.contains('hidden')) {
                    panel.scrollIntoView({ behavior: 'smooth' });
                }
            });
        }

// For the site styles (sandbox-flows.js): record a finished application the same way, and log to the inspector.
window.sjaSandbox = { finalizeSubmission, logBotEvent, showToast, MOCK_JOBS };
