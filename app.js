(function () {
  const CATALOG = window.VSTEP_CATALOG || { DEFAULT_CLASSES: [], EXCLUDED_CLASSES: [], SKILLS: {}, SUBSKILLS: [], ITEMS: [] };
  const EXCLUDED_SET = new Set((CATALOG.EXCLUDED_CLASSES || []).map(c => String(c).toUpperCase()));
  const ADMIN_EMAIL = "mtung0208@gmail.com";
  const LS_SESSIONS_KEY = "vstep_cm_sessions_v1";
  const LS_META_KEY = "vstep_cm_meta_v1";

  const TAB_TITLES = {
    log: "Nội dung buổi học",
    progress: "Tiến độ bài tập",
    history: "Lịch sử"
  };

  // ---------------------------------------------------------------------------
  // Pure helpers (exported for self-check)
  // ---------------------------------------------------------------------------
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .toLowerCase()
      .trim();
  }

  function parseFullNameAndClass(rawFullName) {
    const raw = String(rawFullName || "").trim();
    const match = raw.match(/^\[([A-Za-z0-9_-]+)\]\s*(.*)$/);
    if (match) {
      return {
        className: match[1].toUpperCase(),
        fullName: match[2].trim() || raw
      };
    }
    return { className: "", fullName: raw };
  }

  function isExcludedClass(classCode) {
    return EXCLUDED_SET.has(String(classCode || "").trim().toUpperCase());
  }

  function formatDateVi(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).slice(0, 10).split("-");
    if (parts.length !== 3) return String(isoDate);
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatDateTimeVi(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const pad = n => (n < 10 ? "0" + n : "" + n);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function toLocalInputValue(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return "";
    const pad = n => (n < 10 ? "0" + n : "" + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const DAY_NAMES_VI = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

  function toIsoDate(d) {
    const pad = n => (n < 10 ? "0" + n : "" + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function todayIsoDate() {
    return toIsoDate(new Date());
  }

  function parseIsoDateLocal(isoDate) {
    const parts = String(isoDate || "").slice(0, 10).split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
  }

  function getClassSchedule(classCode) {
    const map = CATALOG.CLASS_SCHEDULES || {};
    return map[String(classCode || "").toUpperCase()] || null;
  }

  // Returns today if it matches the class's fixed weekdays, else the most recent scheduled weekday
  function getDefaultSessionDateForClass(classCode, refDate) {
    const base = refDate ? new Date(refDate) : new Date();
    const sched = getClassSchedule(classCode);
    if (!sched || !Array.isArray(sched.days) || sched.days.length === 0) {
      return toIsoDate(base);
    }
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12, 0, 0, 0);
    for (let i = 0; i < 7; i++) {
      if (sched.days.includes(d.getDay())) return toIsoDate(d);
      d.setDate(d.getDate() - 1);
    }
    return toIsoDate(base);
  }

  // Steps to the previous (-1) or next (+1) scheduled class day (or +-1 day if no fixed schedule)
  function stepSessionDateForClass(classCode, currentIso, dir) {
    const step = dir >= 0 ? 1 : -1;
    const sched = getClassSchedule(classCode);
    const d = parseIsoDateLocal(currentIso);
    if (!sched || !Array.isArray(sched.days) || sched.days.length === 0) {
      d.setDate(d.getDate() + step);
      return toIsoDate(d);
    }
    for (let i = 0; i < 7; i++) {
      d.setDate(d.getDate() + step);
      if (sched.days.includes(d.getDay())) return toIsoDate(d);
    }
    return toIsoDate(d);
  }

  function getClassDeadlineHour(classCode) {
    const sched = getClassSchedule(classCode);
    return sched && typeof sched.deadlineHour === "number" ? sched.deadlineHour : 22;
  }

  // Default deadline: class's fixed deadlineHour on the next scheduled class day
  function getDefaultDeadlineForSession(classCode, sessionIso) {
    const nextClassIso = stepSessionDateForClass(classCode, sessionIso, 1);
    const d = parseIsoDateLocal(nextClassIso);
    d.setHours(getClassDeadlineHour(classCode), 0, 0, 0);
    return toLocalInputValue(d);
  }

  function isPastDeadline(deadlineAt, nowMs) {
    if (!deadlineAt) return true;
    const ms = new Date(deadlineAt).getTime();
    if (isNaN(ms)) return true;
    return (typeof nowMs === "number" ? nowMs : Date.now()) >= ms;
  }

  function formatDateWithWeekdayVi(isoDate) {
    if (!isoDate) return "";
    const d = parseIsoDateLocal(isoDate);
    return `${DAY_NAMES_VI[d.getDay()]}, ${formatDateVi(isoDate)}`;
  }

  function querySuggestions(query, activeSubSkillId, catalogObj, activeGroupId) {
    const cat = catalogObj || CATALOG;
    const q = normalizeText(query);
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const results = [];

    if (!activeSubSkillId) {
      const subMatches = (cat.SUBSKILLS || []).filter(sub => {
        if (!q) return true;
        const hay = normalizeText([sub.label, sub.desc, ...(sub.aliases || [])].join(" "));
        return tokens.every(t => hay.includes(t));
      });
      subMatches.forEach(sub => results.push({ kind: "subskill", sub }));

      if (q.length >= 2) {
        const directItems = (cat.ITEMS || []).filter(it => {
          const hay = normalizeText([it.subLabel, it.groupLabel || "", it.title, it.subtitle, it.id].join(" "));
          return tokens.every(t => hay.includes(t));
        }).slice(0, 8);
        directItems.forEach(item => results.push({ kind: "item", item }));
      }
      if (q.length >= 2) {
        results.push({ kind: "custom", label: query.trim() });
      }
      return results;
    }

    const subObj = (cat.SUBSKILLS || []).find(s => s.id === activeSubSkillId);
    const groupsForSub = (cat.SUBSKILL_GROUPS || []).filter(g => g.subSkill === activeSubSkillId);

    // Stage 2 (for subskills with groups, e.g. Writing Task 1 -> 7 dạng thư)
    if (groupsForSub.length > 0 && !activeGroupId) {
      const groupMatches = groupsForSub.filter(g => {
        if (!q) return true;
        const hay = normalizeText([g.label, g.desc, ...(g.aliases || [])].join(" "));
        return tokens.every(t => hay.includes(t));
      });
      groupMatches.forEach(group => results.push({ kind: "group", group, sub: subObj }));

      if (q.length >= 2) {
        const directInSub = (cat.ITEMS || []).filter(it => {
          if (it.subSkill !== activeSubSkillId) return false;
          const hay = normalizeText([it.groupLabel || "", it.title, it.subtitle, it.id].join(" "));
          return tokens.every(t => hay.includes(t));
        }).slice(0, 8);
        directInSub.forEach(item => results.push({ kind: "item", item }));
      }

      if (query.trim().length >= 1) {
        results.push({
          kind: "custom",
          label: query.trim(),
          subSkill: subObj ? subObj.id : "",
          skill: subObj ? subObj.skill : "other",
          subLabel: subObj ? subObj.label : "Khác"
        });
      }
      return results;
    }

    // Stage 3 (specific items inside subSkill or subSkill + group)
    const activeGrp = activeGroupId ? groupsForSub.find(g => g.id === activeGroupId) : null;
    const filtered = (cat.ITEMS || []).filter(it => {
      if (it.subSkill !== activeSubSkillId) return false;
      if (activeGroupId && it.group !== activeGroupId) return false;
      if (!q) return true;
      const hay = normalizeText([it.title, it.subtitle, it.meta, it.id].join(" "));
      return tokens.every(t => hay.includes(t));
    });
    filtered.slice(0, 24).forEach(item => results.push({ kind: "item", item }));

    if (query.trim().length >= 1) {
      results.push({
        kind: "custom",
        label: query.trim(),
        subSkill: subObj ? subObj.id : "",
        skill: subObj ? subObj.skill : "other",
        subLabel: activeGrp && subObj ? `${subObj.label} · ${activeGrp.label}` : (subObj ? subObj.label : "Khác")
      });
    }
    return results;
  }

  function evaluateHomeworkStatus(studentId, hwItem, session, submissions) {
    const subs = submissions || { speaking: [], writing: [], reading: [] };
    const m = hwItem && hwItem.match;

    if (!m || !m.table) {
      const manualMap = (session && session.manual_completions) || {};
      const key = `${studentId}::${hwItem.id}`;
      const isDone = Boolean(manualMap[key]);
      return {
        status: isDone ? "done" : "missing",
        label: isDone ? "Đã xong" : "Chưa làm",
        subtext: "Tự đánh dấu",
        manual: true,
        submittedAt: null
      };
    }

    if (m.table === "speaking_attempts") {
      const mine = (subs.speaking || []).filter(
        r => r.user_id === studentId && (r.is_submitted || r.submitted_at)
      );
      const targetQs = Array.isArray(m.questionIds) && m.questionIds.length > 0 ? m.questionIds : null;
      const matched = targetQs
        ? mine.filter(r => targetQs.includes(r.question_id))
        : mine.filter(r => r.topic_id === m.topicId);
      const distinctQs = new Set(matched.map(r => r.question_id));
      const needed = targetQs ? targetQs.length : 1;
      const latestTs = matched.reduce((max, r) => {
        const t = new Date(r.submitted_at || r.created_at || 0).getTime();
        return t > max ? t : max;
      }, 0);

      if (distinctQs.size >= needed) {
        return {
          status: "done",
          label: "Xong",
          subtext: `${distinctQs.size}/${needed} câu${latestTs ? " · " + formatDateTimeVi(new Date(latestTs)) : ""}`,
          manual: false,
          submittedAt: latestTs || null
        };
      }
      if (distinctQs.size > 0) {
        return {
          status: "partial",
          label: `${distinctQs.size}/${needed} câu`,
          subtext: "Đang làm dở",
          manual: false,
          submittedAt: latestTs || null
        };
      }
      return { status: "missing", label: "Chưa làm", subtext: `0/${needed} câu`, manual: false, submittedAt: null };
    }

    if (m.table === "writing_submissions") {
      const row = (subs.writing || []).find(
        r => r.user_id === studentId && r.lesson_id === m.lessonId && r.is_submitted !== false
      );
      if (row) {
        const ts = row.submitted_at || row.updated_at;
        const wc = row.word_count ? `${row.word_count} từ` : "Đã nộp";
        return {
          status: "done",
          label: "Xong",
          subtext: `${wc}${ts ? " · " + formatDateTimeVi(ts) : ""}`,
          manual: false,
          submittedAt: ts ? new Date(ts).getTime() : null
        };
      }
      return { status: "missing", label: "Chưa làm", subtext: "Chưa nộp bài viết", manual: false, submittedAt: null };
    }

    if (m.table === "reading_submissions") {
      const mine = (subs.reading || []).filter(r => r.user_id === studentId && r.test_id === m.testId);
      if (m.partId === "full") {
        const fullRow = mine.find(r => r.part_id === "full");
        if (fullRow) {
          return {
            status: "done",
            label: "Xong",
            subtext: `${fullRow.score}/${fullRow.total} (${Number(fullRow.score_10 || 0).toFixed(1)}đ)`,
            manual: false,
            submittedAt: fullRow.submitted_at ? new Date(fullRow.submitted_at).getTime() : null
          };
        }
        const allParts = Array.isArray(m.allPartIds) ? m.allPartIds : [];
        const doneParts = new Set(mine.filter(r => allParts.includes(r.part_id)).map(r => r.part_id));
        if (allParts.length > 0 && doneParts.size >= allParts.length) {
          return { status: "done", label: "Xong", subtext: `${doneParts.size}/${allParts.length} part`, manual: false, submittedAt: null };
        }
        if (doneParts.size > 0) {
          return { status: "partial", label: `${doneParts.size}/${allParts.length} part`, subtext: "Đang làm dở", manual: false, submittedAt: null };
        }
        return { status: "missing", label: "Chưa làm", subtext: `0/${allParts.length || 4} part`, manual: false, submittedAt: null };
      }

      const exactRow = mine.find(r => !m.partId || r.part_id === m.partId);
      if (exactRow) {
        return {
          status: "done",
          label: "Xong",
          subtext: `${exactRow.score}/${exactRow.total} (${Number(exactRow.score_10 || 0).toFixed(1)}đ)`,
          manual: false,
          submittedAt: exactRow.submitted_at ? new Date(exactRow.submitted_at).getTime() : null
        };
      }
      return { status: "missing", label: "Chưa làm", subtext: "Chưa nộp", manual: false, submittedAt: null };
    }

    return { status: "missing", label: "Chưa làm", subtext: "", manual: false, submittedAt: null };
  }

  function formatZaloAnnouncement(session) {
    const cls = session.class_code || "";
    const dateText = formatDateWithWeekdayVi(session.session_date);
    const lines = [`THÔNG BÁO BUỔI HỌC — LỚP ${cls} (${dateText})`];

    const learned = Array.isArray(session.learned_items) ? session.learned_items : [];
    const homework = Array.isArray(session.homework_items) ? session.homework_items : [];
    const absents = Array.isArray(session.absent_students) ? session.absent_students : [];

    if (learned.length > 0) {
      lines.push("", "1. Nội dung đã học:");
      learned.forEach(it => {
        const prefix = it.subLabel ? `${it.subLabel}: ` : "";
        const detail = it.detail ? ` (${it.detail})` : "";
        lines.push(`- ${prefix}${it.title}${detail}`);
      });
    }

    if (homework.length > 0) {
      lines.push("", "2. Bài tập về nhà:");
      homework.forEach(it => {
        const prefix = it.subLabel ? `${it.subLabel}: ` : "";
        const detail = it.detail ? ` (${it.detail})` : "";
        lines.push(`- ${prefix}${it.title}${detail}`);
      });
      if (session.deadline_at || session.deadline_note) {
        const dl = session.deadline_at ? formatDateTimeVi(session.deadline_at) : "";
        const note = session.deadline_note ? (dl ? ` (${session.deadline_note})` : session.deadline_note) : "";
        lines.push(`Hạn chót: ${dl}${note}`);
      }
    }

    lines.push("", "3. Điểm danh:");
    if (absents.length === 0) {
      lines.push("- Đủ lớp");
    } else {
      const names = absents.map(a => a.name + (a.reason ? ` (${a.reason})` : "")).join(", ");
      lines.push(`- Vắng (${absents.length}): ${names}`);
    }

    return lines.join("\n");
  }

  function toZaloDesktopUrl(rawLink) {
    const clean = String(rawLink || "").trim();
    if (!clean) return "zalo://";
    if (/^zalo:\/\//i.test(clean)) return clean;
    if (/^https?:\/\/(www\.)?zalo\.me\//i.test(clean)) {
      return "zalo://";
    }
    return clean;
  }

  window.__VSTEP_CM_CORE__ = {
    normalizeText,
    parseFullNameAndClass,
    isExcludedClass,
    getDefaultSessionDateForClass,
    stepSessionDateForClass,
    getClassDeadlineHour,
    getDefaultDeadlineForSession,
    isPastDeadline,
    querySuggestions,
    evaluateHomeworkStatus,
    formatZaloAnnouncement,
    toZaloDesktopUrl
  };

  if (typeof document === "undefined") return;

  // ---------------------------------------------------------------------------
  // Supabase Client & Persistence
  // ---------------------------------------------------------------------------
  let sbClient = null;
  let realtimeChannel = null;
  let pollTimer = null;

  function getClient() {
    if (sbClient) return sbClient;
    const cfg = window.SUPABASE_CONFIG || {};
    if (!cfg.url || !cfg.anonKey || !window.supabase || typeof window.supabase.createClient !== "function") {
      return null;
    }
    sbClient = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    return sbClient;
  }

  async function fetchAllRows(buildQuery) {
    const size = 1000;
    const rows = [];
    for (let page = 0; page < 15; page++) {
      const { data, error } = await buildQuery().range(page * size, page * size + size - 1);
      if (error) return { data: rows, error };
      const chunk = Array.isArray(data) ? data : [];
      rows.push(...chunk);
      if (chunk.length < size) break;
    }
    return { data: rows, error: null };
  }

  function isHiddenAdmin(email, rawName) {
    const e = String(email || "").trim().toLowerCase();
    const n = String(rawName || "").trim().toLowerCase();
    return e === ADMIN_EMAIL || e.startsWith("mtung0208@") || n === "mtung0208";
  }

  function loadLocalJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_e) {
      return fallback;
    }
  }

  function saveLocalJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_e) {}
  }

  // ---------------------------------------------------------------------------
  // State (opens directly into workspace — zero login wall)
  // ---------------------------------------------------------------------------
  function createEmptyForm(classCode) {
    const cls = classCode || (typeof state !== "undefined" ? state.activeClass : "CB221");
    const sessionDate = getDefaultSessionDateForClass(cls);
    return {
      sessionDate,
      learnedItems: [],
      homeworkItems: [],
      deadlineAt: getDefaultDeadlineForSession(cls, sessionDate),
      deadlineNote: "",
      absentMap: {}
    };
  }

  const state = {
    cloudConnected: false,
    cloudSessionsReady: false,
    loading: false,
    realtimeStatus: "local", // "live" | "polling" | "local"
    lastSyncedAt: null,
    dbNotice: "",
    showSqlModal: false,
    mobileSidebarOpen: false,
    zaloLinkDraft: "",

    activeClass: "CB221",
    activeTab: "log", // "log" | "progress" | "history"
    expandedClasses: { CB221: true },

    progressSessionFilter: "latest",
    progressStatusFilter: "all",

    addingClass: false,
    newClassInput: "",
    newExtraStudentName: "",

    cloudStudents: [],
    sessions: loadLocalJson(LS_SESSIONS_KEY, []),
    classMeta: loadLocalJson(LS_META_KEY, {}),
    submissions: { speaking: [], writing: [], reading: [] },

    editingSessionId: "",
    form: createEmptyForm("CB221"),
    calViewYm: "",

    pickers: {
      learned: { subSkill: "", group: "", query: "", open: false, hi: 0 },
      homework: { subSkill: "", group: "", query: "", open: false, hi: 0 }
    },

    toast: ""
  };

  let toastTimer = null;
  function showToast(msg, durationMs) {
    state.toast = msg;
    const el = document.getElementById("toast-host");
    if (el) el.innerHTML = `<div class="toast">${escapeHtml(msg)}</div>`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = "";
      const h = document.getElementById("toast-host");
      if (h) h.innerHTML = "";
    }, durationMs || 3500);
  }

  function getAllClasses() {
    const set = new Set();
    (CATALOG.DEFAULT_CLASSES || []).forEach(c => {
      if (c && !isExcludedClass(c)) set.add(c);
    });
    state.cloudStudents.forEach(s => {
      if (s.className && !isExcludedClass(s.className)) set.add(s.className);
    });
    state.sessions.forEach(s => {
      if (s.class_code && !isExcludedClass(s.class_code)) set.add(s.class_code);
    });
    Object.keys(state.classMeta || {}).forEach(c => {
      if (c && !isExcludedClass(c)) set.add(c);
    });
    return Array.from(set);
  }

  function getStudentsInClass(classCode) {
    const fromCloud = state.cloudStudents.filter(s => s.className === classCode);
    const seenNames = new Set(fromCloud.map(s => normalizeText(s.name)));

    // Static class roster (used for Foundation classes before students register on B1 web apps)
    const staticList = ((CATALOG.CLASS_ROSTERS && CATALOG.CLASS_ROSTERS[classCode]) || [])
      .filter(r => !seenNames.has(normalizeText(r.name)))
      .map(r => {
        seenNames.add(normalizeText(r.name));
        return {
          id: r.id,
          name: r.name,
          className: classCode,
          email: "",
          source: "roster"
        };
      });

    const meta = state.classMeta[classCode];
    const extras = (meta && Array.isArray(meta.extra_students) ? meta.extra_students : [])
      .filter(e => !seenNames.has(normalizeText(e.name)))
      .map(e => ({
        id: e.id,
        name: e.name,
        className: classCode,
        email: "",
        source: "manual"
      }));

    const combined = [...fromCloud, ...staticList, ...extras];
    combined.sort((a, b) => a.name.localeCompare(b.name, "vi"));
    return combined;
  }

  function getSessionsInClass(classCode) {
    return state.sessions
      .filter(s => s.class_code === classCode)
      .sort((a, b) => {
        const dCmp = String(b.session_date || "").localeCompare(String(a.session_date || ""));
        if (dCmp !== 0) return dCmp;
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      });
  }

  // ---------------------------------------------------------------------------
  // Silent Cloud Sync (auto-runs if Supabase session exists or tables are readable)
  // ---------------------------------------------------------------------------
  async function loadCloudData(silent) {
    const client = getClient();
    if (!client) return;
    if (!silent) {
      state.loading = true;
      render();
    }

    const [profRes, spRes, wrRes, rdRes, sessRes, metaRes] = await Promise.all([
      fetchAllRows(() => client.from("profiles").select("id, email, full_name, last_active_at").order("full_name", { ascending: true })),
      fetchAllRows(() => client.from("speaking_attempts").select("id, user_id, topic_id, question_id, is_submitted, submitted_at, created_at").or("is_submitted.eq.true,submitted_at.not.is.null")),
      fetchAllRows(() => client.from("writing_submissions").select("id, user_id, task_type, lesson_id, word_count, is_submitted, submitted_at, updated_at")),
      fetchAllRows(() => client.from("reading_submissions").select("id, user_id, test_id, part_id, score, total, score_10, submitted_at")),
      fetchAllRows(() => client.from("class_sessions").select("*").order("session_date", { ascending: false })),
      fetchAllRows(() => client.from("class_meta").select("*"))
    ]);

    const profiles = (profRes.data || []).filter(p => !isHiddenAdmin(p.email, p.full_name));
    if (profiles.length > 0 || state.cloudConnected) {
      state.cloudStudents = profiles
        .map(p => {
          const parsed = parseFullNameAndClass(p.full_name);
          return {
            id: p.id,
            name: parsed.fullName || p.email || "Học viên",
            className: parsed.className || "",
            email: p.email || "",
            lastActiveAt: p.last_active_at || "",
            source: "cloud"
          };
        })
        .filter(s => s.className && !isExcludedClass(s.className));

      state.submissions = {
        speaking: spRes.data || [],
        writing: wrRes.data || [],
        reading: rdRes.data || []
      };
    }

    if (!sessRes.error && !metaRes.error && state.cloudConnected) {
      state.cloudSessionsReady = true;
      state.dbNotice = "";
      // Merge local unsynced sessions if cloud is empty or combine by id
      const byId = {};
      (sessRes.data || []).forEach(r => { byId[r.id] = r; });
      state.sessions = Object.values(byId);
      saveLocalJson(LS_SESSIONS_KEY, state.sessions);

      const metaMap = {};
      (metaRes.data || []).forEach(row => {
        metaMap[row.class_code] = {
          display_note: row.display_note || "",
          extra_students: Array.isArray(row.extra_students) ? row.extra_students : []
        };
      });
      state.classMeta = metaMap;
      saveLocalJson(LS_META_KEY, state.classMeta);
    } else if (state.cloudConnected && (sessRes.error || metaRes.error)) {
      state.cloudSessionsReady = false;
      state.dbNotice = "Bảng class_sessions chưa tạo trên Supabase — nhật ký dạy đang lưu trên trình duyệt này.";
    }

    const classes = getAllClasses();
    if (!classes.includes(state.activeClass) && classes.length > 0) {
      state.activeClass = classes[0];
      state.expandedClasses[state.activeClass] = true;
    }

    state.lastSyncedAt = new Date();
    state.loading = false;
    render();
  }

  function startRealtimeSubscriptions() {
    const client = getClient();
    if (!client) return;
    stopRealtimeSubscriptions();

    let debounceTimer = null;
    const scheduleSilentRefresh = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (state.cloudConnected) loadCloudData(true);
      }, 600);
    };

    realtimeChannel = client
      .channel("vstep-class-manager-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "speaking_attempts" }, scheduleSilentRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "writing_submissions" }, scheduleSilentRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "reading_submissions" }, scheduleSilentRefresh)
      .subscribe(status => {
        state.realtimeStatus = status === "SUBSCRIBED" ? "live" : "polling";
        const pill = document.getElementById("live-status-pill");
        if (pill) {
          pill.className = "live-pill";
          pill.innerHTML = `<span class="live-dot"></span> ${state.realtimeStatus === "live" ? "Realtime" : "Tự đồng bộ"}`;
        }
      });

    // shortcut: 45s safety poll if Supabase Realtime publication is not yet active on existing tables
    pollTimer = setInterval(() => {
      if (state.cloudConnected && document.visibilityState === "visible") {
        loadCloudData(true);
      }
    }, 45000);
  }

  function stopRealtimeSubscriptions() {
    const client = getClient();
    if (realtimeChannel && client) {
      try { client.removeChannel(realtimeChannel); } catch (_e) {}
    }
    realtimeChannel = null;
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  async function initBackgroundSync() {
    const client = getClient();
    if (!client) return;

    const activateIfReady = async session => {
      if (session && session.user) {
        const { data: isTeacher } = await client.rpc("is_teacher");
        if (isTeacher) {
          state.cloudConnected = true;
          await loadCloudData(false);
          startRealtimeSubscriptions();
          return;
        }
      }
      state.cloudConnected = false;
      state.realtimeStatus = "local";
      render();
    };

    const { data } = await client.auth.getSession();
    await activateIfReady(data ? data.session : null);

    client.auth.onAuthStateChange((_event, session) => {
      activateIfReady(session);
    });
  }

  async function persistSession(sessionRow) {
    const idx = state.sessions.findIndex(s => s.id === sessionRow.id);
    if (idx >= 0) state.sessions[idx] = sessionRow;
    else state.sessions.unshift(sessionRow);
    saveLocalJson(LS_SESSIONS_KEY, state.sessions);

    if (state.cloudConnected && state.cloudSessionsReady) {
      const client = getClient();
      const { error } = await client.from("class_sessions").upsert(sessionRow, { onConflict: "id" });
      if (error) {
        showToast("Đã lưu trên máy (lỗi Cloud: " + error.message + ")");
        return true;
      }
    }
    return true;
  }

  async function deleteSessionById(sessionId) {
    state.sessions = state.sessions.filter(s => s.id !== sessionId);
    saveLocalJson(LS_SESSIONS_KEY, state.sessions);
    if (state.cloudConnected && state.cloudSessionsReady) {
      const client = getClient();
      await client.from("class_sessions").delete().eq("id", sessionId);
    }
  }

  async function persistClassMeta(classCode) {
    const meta = state.classMeta[classCode] || { display_note: "", extra_students: [] };
    state.classMeta[classCode] = meta;
    saveLocalJson(LS_META_KEY, state.classMeta);
    if (state.cloudConnected && state.cloudSessionsReady) {
      const client = getClient();
      await client.from("class_meta").upsert({
        class_code: classCode,
        display_note: meta.display_note || "",
        extra_students: meta.extra_students || [],
        updated_at: new Date().toISOString()
      }, { onConflict: "class_code" });
    }
  }

  // ---------------------------------------------------------------------------
  // Smart Picker Logic
  // ---------------------------------------------------------------------------
  function addPickedItem(field, itemObj) {
    const listKey = field === "learned" ? "learnedItems" : "homeworkItems";
    const entry = {
      id: "it_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      catalogId: itemObj.id || "",
      skill: itemObj.skill || "other",
      subSkill: itemObj.subSkill || "",
      subLabel: itemObj.subLabel || "Khác",
      title: itemObj.title,
      detail: "",
      match: itemObj.match || null
    };
    state.form[listKey].push(entry);
    state.pickers[field] = { subSkill: "", group: "", query: "", open: false, hi: 0 };
    render();
  }

  function selectPickerOption(field, opt) {
    if (!opt) return;
    if (opt.kind === "subskill") {
      state.pickers[field].subSkill = opt.sub.id;
      state.pickers[field].group = "";
      state.pickers[field].query = "";
      state.pickers[field].open = true;
      state.pickers[field].hi = 0;
      render();
      const inp = document.getElementById(`picker-input-${field}`);
      if (inp) inp.focus();
      return;
    }
    if (opt.kind === "group") {
      state.pickers[field].group = opt.group.id;
      state.pickers[field].query = "";
      state.pickers[field].open = true;
      state.pickers[field].hi = 0;
      render();
      const inp = document.getElementById(`picker-input-${field}`);
      if (inp) inp.focus();
      return;
    }
    if (opt.kind === "item") {
      addPickedItem(field, opt.item);
      return;
    }
    if (opt.kind === "custom") {
      addPickedItem(field, {
        id: "",
        skill: opt.skill || "other",
        subSkill: opt.subSkill || "",
        subLabel: opt.subLabel || "Tự nhập",
        title: opt.label,
        match: null
      });
    }
  }

  function renderSkillTag(skill, customLabel) {
    const s = CATALOG.SKILLS[skill] || CATALOG.SKILLS.other || { label: "Khác", color: "#475569", bg: "#f1f5f9", border: "#cbd5e1" };
    return `<span class="skill-tag" style="color:${s.color};background:${s.bg};border-color:${s.border};">${escapeHtml(customLabel || s.label)}</span>`;
  }

  function buildDropdownHtml(field) {
    const pk = state.pickers[field];
    if (!pk.open) return "";
    const opts = querySuggestions(pk.query, pk.subSkill, CATALOG, pk.group);
    if (opts.length === 0) {
      return `<div class="smart-dropdown"><div class="smart-dropdown-header">Không có gợi ý — gõ tự do rồi nhấn Enter</div></div>`;
    }
    if (pk.hi >= opts.length) pk.hi = 0;
    const subObj = pk.subSkill ? CATALOG.SUBSKILLS.find(s => s.id === pk.subSkill) : null;
    const grpObj = pk.group ? (CATALOG.SUBSKILL_GROUPS || []).find(g => g.id === pk.group) : null;
    const hasGroups = Boolean(pk.subSkill && (CATALOG.SUBSKILL_GROUPS || []).some(g => g.subSkill === pk.subSkill));
    const header = grpObj
      ? `Chọn đề cụ thể trong ${escapeHtml(grpObj.label)} (Enter để chọn)`
      : (subObj
          ? (hasGroups ? `Chọn dạng thư trong ${escapeHtml(subObj.label)}` : `Chọn chủ đề / bài học trong ${escapeHtml(subObj.label)} (Enter để chọn)`)
          : `Gõ mã nhanh: fn, sp, wr, rd, ls hoặc tên bài học`);

    return `
      <div class="smart-dropdown">
        <div class="smart-dropdown-header">${header}</div>
        ${opts.map((opt, idx) => {
          const hiClass = idx === pk.hi ? "highlighted" : "";
          if (opt.kind === "subskill") {
            return `
              <button type="button" class="smart-option ${hiClass}" data-picker-opt="${field}" data-opt-idx="${idx}">
                <div class="smart-option-main">
                  ${renderSkillTag(opt.sub.skill, opt.sub.label)}
                  <span class="smart-option-sub">${escapeHtml(opt.sub.desc)}</span>
                </div>
                <span class="smart-option-meta">Chọn →</span>
              </button>
            `;
          }
          if (opt.kind === "group") {
            return `
              <button type="button" class="smart-option ${hiClass}" data-picker-opt="${field}" data-opt-idx="${idx}">
                <div class="smart-option-main">
                  ${renderSkillTag(opt.sub ? opt.sub.skill : "writing", opt.group.label)}
                  <span class="smart-option-sub">${escapeHtml(opt.group.desc)}</span>
                </div>
                <span class="smart-option-meta">Chọn →</span>
              </button>
            `;
          }
          if (opt.kind === "item") {
            return `
              <button type="button" class="smart-option ${hiClass}" data-picker-opt="${field}" data-opt-idx="${idx}">
                <div class="smart-option-main">
                  ${!pk.subSkill || (hasGroups && !pk.group) ? renderSkillTag(opt.item.skill, opt.item.groupLabel || opt.item.subLabel) : ""}
                  <div>
                    <div class="smart-option-title">${escapeHtml(opt.item.title)}</div>
                    ${opt.item.subtitle ? `<div class="smart-option-sub">${escapeHtml(opt.item.subtitle)}</div>` : ""}
                  </div>
                </div>
                <span class="smart-option-meta">${escapeHtml(opt.item.meta || "")}</span>
              </button>
            `;
          }
          return `
            <button type="button" class="smart-option ${hiClass}" data-picker-opt="${field}" data-opt-idx="${idx}">
              <div class="smart-option-main">
                ${renderSkillTag(opt.skill || "other", opt.subLabel || "Tự nhập")}
                <span class="smart-option-title">+ Thêm: "${escapeHtml(opt.label)}"</span>
              </div>
              <span class="smart-option-meta">Enter</span>
            </button>
          `;
        }).join("")}
      </div>
    `;
  }

  function updateDropdownInPlace(field) {
    const host = document.getElementById(`picker-dd-${field}`);
    if (host) host.innerHTML = buildDropdownHtml(field);
  }

  // ---------------------------------------------------------------------------
  // Sidebar & Tab Renderers
  // ---------------------------------------------------------------------------
  function renderSidebar(classes) {
    return `
      <aside class="sidebar ${state.mobileSidebarOpen ? "open" : ""}">
        <div class="sidebar-header">
          <div class="brand">
            <div class="brand-mark">VS</div>
            <div>
              <div class="brand-title">Quản lý Lớp VSTEP</div>
              <div class="brand-sub">Speaking · Writing · R&amp;L</div>
            </div>
          </div>
        </div>

        <nav class="sidebar-nav">
          <div class="sidebar-section-label">Danh sách lớp</div>
          ${classes.map(c => {
            const isActiveClass = c === state.activeClass;
            const isExpanded = Boolean(state.expandedClasses[c]);
            const stuCount = getStudentsInClass(c).length;
            const sessCount = getSessionsInClass(c).length;
            return `
              <div class="sb-class-group ${isExpanded ? "expanded" : ""} ${isActiveClass ? "active-class" : ""}">
                <button type="button" class="sb-class-btn" data-toggle-class="${escapeHtml(c)}">
                  <span class="sb-class-left">
                    <span class="sb-chevron">▶</span>
                    <span>${escapeHtml(c)}</span>
                  </span>
                  <span class="sb-count">${stuCount} HV</span>
                </button>
                ${isExpanded ? `
                  <div class="sb-subnav">
                    <button
                      type="button"
                      class="sb-sub-btn ${isActiveClass && state.activeTab === "log" ? "active" : ""}"
                      data-nav="${escapeHtml(c)}:log"
                    >
                      <span>Nội dung buổi học</span>
                    </button>
                    <button
                      type="button"
                      class="sb-sub-btn ${isActiveClass && state.activeTab === "progress" ? "active" : ""}"
                      data-nav="${escapeHtml(c)}:progress"
                    >
                      <span>Tiến độ bài tập</span>
                    </button>
                    <button
                      type="button"
                      class="sb-sub-btn ${isActiveClass && state.activeTab === "history" ? "active" : ""}"
                      data-nav="${escapeHtml(c)}:history"
                    >
                      <span>Lịch sử</span>
                      ${sessCount > 0 ? `<span class="sb-sub-badge">${sessCount}</span>` : ""}
                    </button>
                  </div>
                ` : ""}
              </div>
            `;
          }).join("")}

          ${state.addingClass
            ? `
              <form id="form-add-class" class="sb-add-form">
                <input type="text" id="inp-new-class" value="${escapeHtml(state.newClassInput)}" placeholder="VD: ONB107" maxlength="14" />
                <button type="submit" class="btn btn-sm btn-primary">Lưu</button>
                <button type="button" class="btn btn-sm" id="btn-cancel-add-class">✕</button>
              </form>
            `
            : `<button type="button" class="sb-add-class-btn" id="btn-start-add-class">+ Thêm lớp mới</button>`}
        </nav>

        <div class="sidebar-footer">
          <div class="sync-row">
            <span id="live-status-pill" class="live-pill ${state.cloudConnected ? "" : "local"}">
              <span class="live-dot"></span>
              ${state.cloudConnected
                ? (state.realtimeStatus === "live" ? "Realtime VSTEP" : "Đã đồng bộ")
                : "Lưu trên máy"}
            </span>
            ${state.cloudConnected
              ? `<button type="button" class="btn btn-sm" id="btn-refresh" ${state.loading ? "disabled" : ""}>${state.loading ? "..." : "↻"}</button>`
              : ""}
          </div>
          ${!state.cloudConnected
            ? `<button type="button" class="btn btn-sm btn-full" id="btn-connect-cloud" title="Kết nối 1 lần để tự động lấy danh sách học viên và bài nộp từ 3 web VSTEP">
                Đồng bộ bài nộp VSTEP
              </button>`
            : ""}
        </div>
      </aside>
      <div class="sidebar-backdrop ${state.mobileSidebarOpen ? "open" : ""}" id="sidebar-backdrop"></div>
    `;
  }

  function renderProgressTab(students, sessions) {
    const sessionsWithHw = sessions.filter(s => Array.isArray(s.homework_items) && s.homework_items.length > 0);
    if (sessionsWithHw.length === 0) {
      return `
        <div class="empty-state">
          <p>Lớp ${escapeHtml(state.activeClass)} chưa có bài tập về nhà nào được giao.</p>
          <button type="button" class="btn btn-primary" data-nav="${escapeHtml(state.activeClass)}:log">+ Thêm nội dung buổi học</button>
        </div>
      `;
    }

    let selectedSessions = sessionsWithHw;
    if (state.progressSessionFilter === "latest") {
      selectedSessions = [sessionsWithHw[0]];
    } else if (state.progressSessionFilter !== "all") {
      const found = sessionsWithHw.find(s => s.id === state.progressSessionFilter);
      selectedSessions = found ? [found] : [sessionsWithHw[0]];
    }

    const hwColumns = [];
    selectedSessions.forEach(sess => {
      (sess.homework_items || []).forEach(hw => {
        hwColumns.push({ session: sess, hw });
      });
    });

    const nowMs = Date.now();
    const hasManualHw = hwColumns.some(col => !col.hw.match || !col.hw.match.table);
    const anyPastDeadline = hwColumns.some(col => isPastDeadline(col.session.deadline_at, nowMs));
    const earliestPendingDeadline = hwColumns
      .map(col => col.session.deadline_at)
      .filter(dl => dl && !isPastDeadline(dl, nowMs))
      .sort()[0] || "";

    const matrix = students.map(st => {
      const cells = hwColumns.map(col => {
        const res = evaluateHomeworkStatus(st.id, col.hw, col.session, state.submissions);
        const past = isPastDeadline(col.session.deadline_at, nowMs);
        const overdue = Boolean(past && res.status !== "done");
        const pendingBeforeDeadline = Boolean(!past && res.status !== "done");
        return { ...res, overdue, past, pendingBeforeDeadline, col };
      });
      const doneCount = cells.filter(c => c.status === "done").length;
      const overdueMissingCount = cells.filter(c => c.overdue).length;
      const missingCount = cells.length - doneCount;
      const absentInScope = selectedSessions.some(sess =>
        (sess.absent_students || []).some(a => a.id === st.id)
      );
      return { student: st, cells, doneCount, missingCount, overdueMissingCount, absentInScope };
    });

    const totalCells = matrix.length * hwColumns.length;
    const totalDone = matrix.reduce((acc, r) => acc + r.doneCount, 0);
    const completionPct = totalCells > 0 ? Math.round((totalDone / totalCells) * 100) : 0;
    const incompleteStudents = matrix.filter(r => r.overdueMissingCount > 0);
    const doneStudents = matrix.filter(r => r.missingCount === 0 && hwColumns.length > 0);

    // Before deadline: show students who already completed (or all rows if manual check is needed so teacher can tick early submissions)
    const baseVisibleRows = anyPastDeadline || hasManualHw
      ? matrix
      : matrix.filter(r => r.doneCount > 0);

    const visibleRows = baseVisibleRows.filter(r => {
      if (state.progressStatusFilter === "missing") return r.overdueMissingCount > 0;
      if (state.progressStatusFilter === "done") return r.missingCount === 0;
      return true;
    });

    return `
      <div class="stats-row">
        <div class="stat-box">
          <div class="stat-label">Học viên lớp ${escapeHtml(state.activeClass)}</div>
          <div class="stat-val">${students.length}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Hoàn thành đủ bài</div>
          <div class="stat-val ok">${doneStudents.length} / ${students.length}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">${anyPastDeadline ? "Chưa xong (quá hạn)" : "Trạng thái hạn chót"}</div>
          <div class="stat-val ${incompleteStudents.length > 0 ? "danger" : "ok"}">
            ${anyPastDeadline ? incompleteStudents.length : "Chưa tới hạn"}
          </div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Tỉ lệ nộp bài chung</div>
          <div class="stat-val">${completionPct}%</div>
        </div>
      </div>

      ${students.length > 0 ? `
        <div class="missing-panel ${incompleteStudents.length === 0 ? "all-done" : ""}">
          ${!anyPastDeadline
            ? `<div class="missing-title" style="color:var(--text-muted);margin-bottom:0;">
                Chưa qua hạn chót${earliestPendingDeadline ? ` (${formatDateTimeVi(earliestPendingDeadline)})` : ""} — Đã có ${doneStudents.length}/${students.length} học viên hoàn thành. Danh sách chưa hoàn thành sẽ tự hiện sau giờ quy định.
              </div>`
            : (incompleteStudents.length === 0
              ? `<div class="missing-title" style="color:var(--ok);margin-bottom:0;">Tất cả ${students.length} học viên đã hoàn thành bài tập trong phạm vi đang xem.</div>`
              : `
                <div class="missing-title" style="color:#9a3412;">
                  Chưa hoàn thành (${incompleteStudents.length} học viên):
                </div>
                <div class="missing-chips">
                  ${incompleteStudents.map(r => `
                    <span class="missing-chip">
                      ${escapeHtml(r.student.name)}
                      <span class="cnt">thiếu ${r.overdueMissingCount}/${hwColumns.length}</span>
                    </span>
                  `).join("")}
                </div>
              `)}
        </div>
      ` : ""}

      <div class="filter-bar">
        <div class="pill-group">
          <button type="button" class="filter-pill ${state.progressStatusFilter === "all" ? "active" : ""}" data-prog-filter="all">
            ${anyPastDeadline || hasManualHw ? `Tất cả (${baseVisibleRows.length})` : `Đã nộp sớm (${baseVisibleRows.length})`}
          </button>
          <button type="button" class="filter-pill ${state.progressStatusFilter === "missing" ? "active" : ""}" data-prog-filter="missing">
            Chưa xong (${incompleteStudents.length})
          </button>
          <button type="button" class="filter-pill ${state.progressStatusFilter === "done" ? "active" : ""}" data-prog-filter="done">
            Đã xong (${doneStudents.length})
          </button>
        </div>

        <select class="select-sm" id="select-progress-session">
          <option value="latest" ${state.progressSessionFilter === "latest" ? "selected" : ""}>
            Buổi gần nhất (${formatDateVi(sessionsWithHw[0].session_date)})
          </option>
          <option value="all" ${state.progressSessionFilter === "all" ? "selected" : ""}>
            Tất cả bài tập đã giao (${sessionsWithHw.length} buổi)
          </option>
          ${sessionsWithHw.map(s => `
            <option value="${escapeHtml(s.id)}" ${state.progressSessionFilter === s.id ? "selected" : ""}>
              Buổi ${formatDateVi(s.session_date)} (${s.homework_items.length} bài)
            </option>
          `).join("")}
        </select>
      </div>

      ${students.length === 0
        ? `<div class="empty-state">
            <p>Chưa có học viên nào trong lớp ${escapeHtml(state.activeClass)}.</p>
            <p class="card-hint" style="margin-bottom:12px;">Bấm <strong>Đồng bộ bài nộp VSTEP</strong> ở góc dưới sidebar để tải tự động học viên từ 3 web VSTEP, hoặc thêm thủ công bên mục <strong>Lịch sử</strong>.</p>
          </div>`
        : `
          <div class="table-wrap">
            <table class="matrix-table">
              <thead>
                <tr>
                  <th>Học viên</th>
                  <th>Tiến độ</th>
                  ${hwColumns.map(col => {
                    const dl = col.session.deadline_at ? formatDateTimeVi(col.session.deadline_at) : "";
                    const isOverdue = col.session.deadline_at && Date.now() > new Date(col.session.deadline_at).getTime();
                    return `
                      <th class="col-hw">
                        ${renderSkillTag(col.hw.skill, col.hw.subLabel)}
                        <div class="hw-col-title">${escapeHtml(col.hw.title)}</div>
                        <div class="hw-col-meta ${isOverdue ? "overdue" : ""}">
                          ${dl ? `Hạn: ${dl}${isOverdue ? " (Quá hạn)" : ""}` : `Buổi ${formatDateVi(col.session.session_date)}`}
                        </div>
                      </th>
                    `;
                  }).join("")}
                </tr>
              </thead>
              <tbody>
                ${visibleRows.length === 0
                  ? `<tr><td colspan="${hwColumns.length + 2}" style="text-align:center;color:var(--text-soft);padding:24px;">${!anyPastDeadline && state.progressStatusFilter !== "missing" ? `Chưa có học viên nào nộp bài sớm. Danh sách chưa hoàn thành sẽ hiện sau hạn chót${earliestPendingDeadline ? ` (${formatDateTimeVi(earliestPendingDeadline)})` : ""}.` : "Không có học viên nào khớp bộ lọc."}</td></tr>`
                  : visibleRows.map(row => `
                    <tr>
                      <td class="student-cell">
                        <div class="student-name">
                          ${escapeHtml(row.student.name)}
                          ${row.absentInScope ? `<span class="absent-tag">Vắng buổi</span>` : ""}
                        </div>
                        <div class="student-meta">${escapeHtml(row.student.email || (row.student.source === "roster" ? "Giai đoạn lấy nền (Foundation)" : "Học viên thêm thủ công"))}</div>
                      </td>
                      <td>
                        <strong>${row.doneCount}/${hwColumns.length}</strong>
                      </td>
                      ${row.cells.map(cell => {
                        const manualAttrs = cell.manual
                          ? `data-toggle-manual="${escapeHtml(cell.col.session.id)}::${escapeHtml(row.student.id)}::${escapeHtml(cell.col.hw.id)}" title="Bấm để đánh dấu hoàn thành / chưa làm"`
                          : "";
                        if (cell.pendingBeforeDeadline) {
                          if (cell.status === "partial") {
                            return `
                              <td>
                                <span class="status-badge partial">◐ ${escapeHtml(cell.label)}</span>
                                ${cell.subtext ? `<span class="status-sub">${escapeHtml(cell.subtext)}</span>` : ""}
                              </td>
                            `;
                          }
                          return `
                            <td>
                              <span class="status-badge ${cell.manual ? "manual-toggle" : ""}" style="background:var(--surface-alt);color:var(--text-soft);" ${manualAttrs}>
                                Chưa tới hạn
                              </span>
                              ${cell.manual ? `<span class="status-sub">Bấm nếu đã xong</span>` : ""}
                            </td>
                          `;
                        }
                        const icon = cell.status === "done" ? "✓" : cell.status === "partial" ? "◐" : "✕";
                        const text = cell.overdue && cell.status === "missing" ? "Quá hạn" : cell.label;
                        return `
                          <td>
                            <span class="status-badge ${cell.status} ${cell.manual ? "manual-toggle" : ""}" ${manualAttrs}>
                              ${icon} ${escapeHtml(text)}
                            </span>
                            ${cell.subtext ? `<span class="status-sub">${escapeHtml(cell.subtext)}</span>` : ""}
                          </td>
                        `;
                      }).join("")}
                    </tr>
                  `).join("")}
              </tbody>
            </table>
          </div>
        `}
    `;
  }

  function renderSmartPickerBlock(field, title, placeholder, items) {
    const pk = state.pickers[field];
    const subObj = pk.subSkill ? CATALOG.SUBSKILLS.find(s => s.id === pk.subSkill) : null;
    const grpObj = pk.group ? (CATALOG.SUBSKILL_GROUPS || []).find(g => g.id === pk.group) : null;
    const hasGroups = Boolean(pk.subSkill && (CATALOG.SUBSKILL_GROUPS || []).some(g => g.subSkill === pk.subSkill));
    const effectivePlaceholder = grpObj
      ? `Chọn đề cụ thể trong ${grpObj.label}...`
      : (subObj
          ? (hasGroups ? `Gõ tên dạng thư hoặc tên đề trong ${subObj.label}...` : `Gõ tên chủ đề / bài trong ${subObj.label}...`)
          : (items.length > 0 ? `+ Thêm mục tiếp theo (gõ sp, wr, rd, ls hoặc tự nhập)...` : placeholder));

    return `
      <div class="card">
        <div class="card-header">
          <div class="card-title">
            ${title}
            ${items.length > 0 ? `<span class="sb-sub-badge">${items.length} mục</span>` : ""}
          </div>
        </div>

        <div class="smart-picker" data-picker-root="${field}">
          <div class="smart-input-shell">
            ${subObj ? `
              <span class="smart-step-chip">
                ${escapeHtml(subObj.label)}
                <button type="button" data-clear-sub="${field}" aria-label="Bỏ chọn">×</button>
              </span>
            ` : ""}
            ${grpObj ? `
              <span class="smart-step-chip">
                ${escapeHtml(grpObj.label)}
                <button type="button" data-clear-group="${field}" aria-label="Bỏ dạng">×</button>
              </span>
            ` : ""}
            <input
              type="text"
              id="picker-input-${field}"
              class="smart-input"
              data-picker-input="${field}"
              value="${escapeHtml(pk.query)}"
              placeholder="${escapeHtml(effectivePlaceholder)}"
              autocomplete="off"
            />
          </div>
          <div id="picker-dd-${field}">${buildDropdownHtml(field)}</div>
        </div>

        ${items.length > 0 ? `
          <div class="selected-items">
            ${items.map((it, idx) => `
              <div class="selected-item-row">
                ${renderSkillTag(it.skill, it.subLabel)}
                <span class="selected-item-label">${escapeHtml(it.title)}</span>
                <input
                  type="text"
                  class="selected-item-detail"
                  data-item-detail="${field}:${idx}"
                  value="${escapeHtml(it.detail || "")}"
                  placeholder="Nội dung chi tiết (tùy chọn)..."
                />
                <button type="button" class="icon-btn" data-remove-item="${field}:${idx}" title="Xóa">✕</button>
              </div>
            `).join("")}
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderIosCalendarWidget(selectedIso, sched) {
    const selDate = parseIsoDateLocal(selectedIso);
    const todayIso = todayIsoDate();
    const enDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const pad = n => (n < 10 ? "0" + n : "" + n);

    const viewYm = state.calViewYm || selectedIso.slice(0, 7);
    const [vy, vm] = viewYm.split("-").map(Number);
    const viewYear = vy || selDate.getFullYear();
    const viewMonthIdx = vm ? vm - 1 : selDate.getMonth();

    const firstDow = new Date(viewYear, viewMonthIdx, 1).getDay();
    const startOffset = (firstDow + 6) % 7; // Mon=0..Sun=6
    const daysInMonth = new Date(viewYear, viewMonthIdx + 1, 0).getDate();

    const loggedDates = new Set(
      getSessionsInClass(state.activeClass).map(s => String(s.session_date || "").slice(0, 10))
    );

    const topLabel = `${enDays[selDate.getDay()]}.${pad(viewMonthIdx + 1)}.${viewYear}`;
    const dows = [
      { label: "M", weekend: false },
      { label: "T", weekend: false },
      { label: "W", weekend: false },
      { label: "T", weekend: false },
      { label: "F", weekend: false },
      { label: "S", weekend: true },
      { label: "S", weekend: true }
    ];

    const cells = [];
    for (let i = 0; i < startOffset; i++) cells.push(`<span></span>`);
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const dObj = new Date(viewYear, viewMonthIdx, dayNum, 12, 0, 0);
      const iso = toIsoDate(dObj);
      const dow = dObj.getDay();
      const cls = [
        "ios-cal-cell",
        dow === 0 || dow === 6 ? "weekend" : "",
        iso === todayIso ? "today" : "",
        iso === selectedIso ? "selected" : "",
        loggedDates.has(iso) ? "logged" : ""
      ].filter(Boolean).join(" ");
      cells.push(`<button type="button" class="${cls}" data-pick-date="${iso}">${dayNum}</button>`);
    }

    return `
      <div class="ios-cal-widget">
        <div class="ios-cal-left">
          <div class="ios-cal-top-row">
            <button type="button" class="ios-cal-month-arrow" data-step-month="-1" title="Tháng trước">‹</button>
            <span class="ios-cal-ym">${escapeHtml(topLabel)}</span>
            <button type="button" class="ios-cal-month-arrow" data-step-month="1" title="Tháng sau">›</button>
          </div>
          <div class="ios-cal-bigday">${selDate.getDate()}</div>
          <div class="ios-cal-nav-row">
            <button type="button" class="ios-cal-nav-btn" data-step-date="-1">‹ Buổi trước</button>
            <span class="ios-cal-nav-sep">|</span>
            <button type="button" class="ios-cal-nav-btn" data-step-date="1">Buổi tới ›</button>
          </div>
          <div class="ios-cal-subline">
            <span>${sched ? escapeHtml(sched.label) : ""}</span>
            ${state.editingSessionId ? `<button type="button" class="btn btn-sm" id="btn-cancel-edit">Hủy sửa</button>` : ""}
          </div>
        </div>

        <div class="ios-cal-grid">
          ${dows.map(d => `<span class="ios-cal-dow ${d.weekend ? "weekend" : ""}">${d.label}</span>`).join("")}
          ${cells.join("")}
        </div>
      </div>
    `;
  }

  function getZaloGroupLink(classCode) {
    const meta = state.classMeta[classCode];
    const saved = meta && typeof meta.display_note === "string" ? meta.display_note.trim() : "";
    return /^(https?:\/\/|zalo:\/\/)/i.test(saved) ? saved : "";
  }

  function copyTextSyncFallback(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (_e) {
      return false;
    }
  }

  function openExternalUri(uri) {
    if (/^zalo:\/\//i.test(uri)) {
      // Synchronous navigation preserves Chrome's user gesture for external protocol launch
      window.location.href = uri;
      return;
    }
    window.open(uri, "_blank", "noopener,noreferrer");
  }

  function exportSessionToZalo(session) {
    const message = formatZaloAnnouncement(session);
    // Copy synchronously first so user gesture stays intact before launching zalo://
    let copied = copyTextSyncFallback(message);
    if (!copied && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(message).catch(() => {});
      copied = true;
    }
    const rawLink = getZaloGroupLink(session.class_code);
    const targetUri = toZaloDesktopUrl(rawLink);
    openExternalUri(targetUri);
    showToast(
      copied
        ? "Đã copy thông báo & mở ứng dụng Zalo — chọn nhóm lớp rồi Cmd+V, Enter!"
        : "Đã mở ứng dụng Zalo."
    );
  }

  function buildSessionRowFromForm() {
    const f = state.form;
    if (f.learnedItems.length === 0 && f.homeworkItems.length === 0 && Object.keys(f.absentMap).length === 0) {
      showToast("Hãy nhập ít nhất 1 nội dung đã học, bài tập hoặc điểm danh vắng.");
      return null;
    }
    const existing = state.editingSessionId ? state.sessions.find(s => s.id === state.editingSessionId) : null;
    const nowIso = new Date().toISOString();
    return {
      id: existing ? existing.id : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      class_code: state.activeClass,
      session_date: f.sessionDate || todayIsoDate(),
      learned_items: f.learnedItems,
      homework_items: f.homeworkItems,
      deadline_at: f.deadlineAt ? new Date(f.deadlineAt).toISOString() : null,
      deadline_note: f.deadlineNote.trim(),
      absent_students: Object.entries(f.absentMap).map(([id, v]) => ({ id, name: v.name, reason: (v.reason || "").trim() })),
      session_note: "",
      manual_completions: existing ? (existing.manual_completions || {}) : {},
      created_at: existing ? existing.created_at : nowIso,
      updated_at: nowIso
    };
  }

  function renderLogTab(students) {
    const f = state.form;
    const absentIds = Object.keys(f.absentMap || {});
    const sched = getClassSchedule(state.activeClass);

    return `
      ${renderIosCalendarWidget(f.sessionDate, sched)}

      ${renderSmartPickerBlock(
        "learned",
        "1. Nội dung đã học",
        sched && sched.stage === "foundation"
          ? "VD: gõ 'fn' hoặc 'danh tu', 'cau don', 'menh de'..."
          : "VD: gõ 'sp' -> chọn Speaking Part 1 -> gõ 'advertising'...",
        f.learnedItems
      )}

      ${renderSmartPickerBlock(
        "homework",
        "2. Bài tập về nhà",
        sched && sched.stage === "foundation"
          ? "VD: gõ 'fn' chọn bài Foundation (check thủ công ở Tiến độ bài tập)..."
          : "VD: gõ 'sp', 'wr', 'rd', 'ls' để giao bài trên hệ thống VSTEP...",
        f.homeworkItems
      )}

      <div class="card">
        <div class="card-header">
          <div class="card-title">3. Hạn chót bài tập</div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="inp-deadline-at">Ngày &amp; giờ hạn chót (mặc định ${getClassDeadlineHour(state.activeClass)}:00)</label>
            <input type="datetime-local" id="inp-deadline-at" class="input" value="${escapeHtml(f.deadlineAt)}" />
            <div class="preset-row">
              <button type="button" class="shortcut-btn" data-deadline-preset="nextclass">Buổi kế tiếp (${getClassDeadlineHour(state.activeClass)}:00)</button>
              <button type="button" class="shortcut-btn" data-deadline-preset="tomorrow">Ngày mai (${getClassDeadlineHour(state.activeClass)}:00)</button>
              <button type="button" class="shortcut-btn" data-deadline-preset="2days">+2 ngày (${getClassDeadlineHour(state.activeClass)}:00)</button>
              <button type="button" class="shortcut-btn" data-deadline-preset="sunday">Chủ nhật (${getClassDeadlineHour(state.activeClass)}:00)</button>
            </div>
          </div>
          <div class="field">
            <label for="inp-deadline-note">Ghi chú hạn chót / dặn dò</label>
            <input type="text" id="inp-deadline-note" class="input" value="${escapeHtml(f.deadlineNote)}" placeholder="VD: Nộp trước buổi sau để thầy sửa..." />
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">
            4. Điểm danh — Ghi chú học viên vắng
            ${absentIds.length > 0
              ? `<span class="absent-tag">Vắng ${absentIds.length}/${students.length}</span>`
              : `<span class="status-badge done">Đủ lớp (${students.length})</span>`}
          </div>
          <span class="card-hint">Bấm vào tên học viên để đánh dấu Vắng</span>
        </div>

        ${students.length === 0
          ? `<p class="card-hint">Chưa có học viên trong lớp ${escapeHtml(state.activeClass)}. Thêm học viên ở mục "Lịch sử" hoặc bấm "Đồng bộ bài nộp VSTEP" ở góc dưới sidebar.</p>`
          : `
            <div class="attendance-grid">
              ${students.map((st, idx) => {
                const isAbsent = Boolean(f.absentMap[st.id]);
                const reason = isAbsent ? (f.absentMap[st.id].reason || "") : "";
                return `
                  <div class="attendance-card ${isAbsent ? "absent" : ""}">
                    <div class="attendance-top" data-toggle-absent="${escapeHtml(st.id)}" data-absent-name="${escapeHtml(st.name)}">
                      <span class="attendance-left">
                        <span class="attendance-idx">${idx + 1}.</span>
                        <span class="attendance-name" title="${escapeHtml(st.name)}">${escapeHtml(st.name)}</span>
                      </span>
                      <span class="attendance-pill">${isAbsent ? "Vắng" : "Có mặt"}</span>
                    </div>
                    ${isAbsent ? `
                      <input
                        type="text"
                        class="attendance-reason"
                        data-absent-reason="${escapeHtml(st.id)}"
                        value="${escapeHtml(reason)}"
                        placeholder="Lý do vắng (VD: Xin phép)..."
                      />
                    ` : ""}
                  </div>
                `;
              }).join("")}
            </div>
          `}
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn" id="btn-reset-form">Xóa nháp</button>
        <button type="button" class="btn" id="btn-save-session">
          ${state.editingSessionId ? "Lưu thay đổi" : "Chỉ lưu"}
        </button>
        <button type="button" class="btn btn-primary" id="btn-save-and-zalo">
          Lưu &amp; Mở Zalo
        </button>
      </div>
    `;
  }

  function renderHistoryTab(students, sessions) {
    const absenceCountById = {};
    sessions.forEach(s => {
      (s.absent_students || []).forEach(a => {
        const key = a.id || a.name;
        if (!absenceCountById[key]) absenceCountById[key] = { name: a.name, count: 0 };
        absenceCountById[key].count += 1;
      });
    });
    const absenceList = Object.values(absenceCountById).sort((a, b) => b.count - a.count);

    return `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Danh sách lớp ${escapeHtml(state.activeClass)} (${students.length} học viên)</div>
          <form id="form-add-extra-student" style="display:flex;gap:6px;">
            <input
              type="text"
              id="inp-extra-student"
              class="input"
              style="width:210px;padding:6px 10px;"
              value="${escapeHtml(state.newExtraStudentName)}"
              placeholder="Thêm tên học viên..."
            />
            <button type="submit" class="btn btn-sm">+ Thêm</button>
          </form>
        </div>

        <form id="form-zalo-link" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <label for="inp-zalo-link" class="card-hint" style="font-weight:700;color:var(--text-muted);">Link nhóm Zalo lớp:</label>
          <input
            type="text"
            id="inp-zalo-link"
            class="input"
            style="width:260px;padding:5px 9px;font-size:13px;"
            value="${escapeHtml(state.zaloLinkDraft || getZaloGroupLink(state.activeClass))}"
            placeholder="https://zalo.me/g/..."
          />
          <button type="submit" class="btn btn-sm">Lưu link</button>
        </form>

        ${absenceList.length > 0 ? `
          <div style="margin-bottom:4px;">
            <span class="card-hint" style="margin-right:8px;">Thống kê vắng mặt:</span>
            ${absenceList.map(a => `<span class="absent-tag" style="margin-right:6px;">${escapeHtml(a.name)}: vắng ${a.count} buổi</span>`).join("")}
          </div>
        ` : `<p class="card-hint">Chưa có ghi nhận vắng mặt nào ở lớp ${escapeHtml(state.activeClass)}.</p>`}

        ${students.length > 0 ? `
          <div class="roster-chips">
            ${students.map((st, idx) => `
              <span class="roster-chip">
                <span>${idx + 1}. ${escapeHtml(st.name)}</span>
                ${st.source === "cloud" && state.cloudConnected
                  ? `<button type="button" class="roster-chip-edit" data-rename-student="${escapeHtml(st.id)}" data-current-name="${escapeHtml(st.name)}">Sửa</button>`
                  : ""}
              </span>
            `).join("")}
          </div>
        ` : ""}
      </div>

      ${sessions.length === 0
        ? `<div class="empty-state"><p>Chưa có buổi học nào được lưu cho lớp ${escapeHtml(state.activeClass)}.</p><button type="button" class="btn btn-primary" data-nav="${escapeHtml(state.activeClass)}:log">+ Thêm nội dung buổi học đầu tiên</button></div>`
        : sessions.map(s => {
          const absents = Array.isArray(s.absent_students) ? s.absent_students : [];
          return `
            <div class="session-card">
              <div class="session-head">
                <div class="session-date">
                  ${escapeHtml(formatDateWithWeekdayVi(s.session_date))}
                  ${absents.length > 0
                    ? `<span class="absent-tag">Vắng ${absents.length}: ${absents.map(a => escapeHtml(a.name) + (a.reason ? ` (${escapeHtml(a.reason)})` : "")).join(", ")}</span>`
                    : `<span class="status-badge done">Đủ lớp</span>`}
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-sm btn-primary" data-export-zalo="${escapeHtml(s.id)}">
                    Copy &amp; Mở Zalo
                  </button>
                  <button type="button" class="btn btn-sm" data-view-session-progress="${escapeHtml(s.id)}">Xem tiến độ</button>
                  <button type="button" class="btn btn-sm" data-edit-session="${escapeHtml(s.id)}">Sửa</button>
                  <button type="button" class="btn btn-sm btn-danger" data-delete-session="${escapeHtml(s.id)}">Xóa</button>
                </div>
              </div>

              <div class="session-grid">
                <div>
                  <div class="session-section-title">Nội dung đã học</div>
                  ${(s.learned_items || []).length === 0
                    ? `<span class="card-hint">—</span>`
                    : `<ul class="session-list">
                        ${s.learned_items.map(it => `
                          <li>
                            ${renderSkillTag(it.skill, it.subLabel)}
                            <span><strong>${escapeHtml(it.title)}</strong>${it.detail ? ` — ${escapeHtml(it.detail)}` : ""}</span>
                          </li>
                        `).join("")}
                      </ul>`}
                </div>

                <div>
                  <div class="session-section-title">
                    Bài tập về nhà
                    ${s.deadline_at ? ` · Hạn ${formatDateTimeVi(s.deadline_at)}` : ""}
                  </div>
                  ${(s.homework_items || []).length === 0
                    ? `<span class="card-hint">—</span>`
                    : `<ul class="session-list">
                        ${s.homework_items.map(it => `
                          <li>
                            ${renderSkillTag(it.skill, it.subLabel)}
                            <span><strong>${escapeHtml(it.title)}</strong>${it.detail ? ` — ${escapeHtml(it.detail)}` : ""}</span>
                          </li>
                        `).join("")}
                      </ul>`}
                  ${s.deadline_note ? `<div class="card-hint" style="margin-top:6px;">Ghi chú: ${escapeHtml(s.deadline_note)}</div>` : ""}
                </div>
              </div>
            </div>
          `;
        }).join("")}
    `;
  }

  function renderSqlModal() {
    if (!state.showSqlModal) return "";
    const sqlText = `-- Chạy trong Supabase Dashboard -> SQL Editor (dự án chung VSTEP)
create table if not exists public.class_sessions (
  id text primary key,
  class_code text not null,
  session_date date not null default current_date,
  learned_items jsonb not null default '[]'::jsonb,
  homework_items jsonb not null default '[]'::jsonb,
  deadline_at timestamptz,
  deadline_note text not null default '',
  absent_students jsonb not null default '[]'::jsonb,
  session_note text not null default '',
  manual_completions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.class_sessions enable row level security;
drop policy if exists "Class sessions: teacher manage all" on public.class_sessions;
create policy "Class sessions: teacher manage all" on public.class_sessions
  for all using (public.is_teacher()) with check (public.is_teacher());

create table if not exists public.class_meta (
  class_code text primary key,
  display_note text not null default '',
  extra_students jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.class_meta enable row level security;
drop policy if exists "Class meta: teacher manage all" on public.class_meta;
create policy "Class meta: teacher manage all" on public.class_meta
  for all using (public.is_teacher()) with check (public.is_teacher());

grant select, insert, update, delete on table public.class_sessions to authenticated, service_role;
grant select, insert, update, delete on table public.class_meta to authenticated, service_role;`;

    return `
      <div class="modal-backdrop" id="sql-modal-backdrop">
        <div class="modal-box">
          <div class="card-header" style="margin-bottom:8px;">
            <div class="card-title">Bật đồng bộ Cloud cho Nhật ký buổi dạy</div>
            <button type="button" class="icon-btn" id="btn-close-sql-modal">✕</button>
          </div>
          <p class="card-hint">Mở Supabase Dashboard → SQL Editor → dán file <code>supabase-setup.sql</code> rồi bấm RUN để lưu nhật ký dạy lên Cloud.</p>
          <pre class="sql-pre">${escapeHtml(sqlText)}</pre>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-copy-sql">Copy SQL</button>
            <button type="button" class="btn btn-sm" id="btn-close-sql-modal-2">Đóng</button>
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    const root = document.getElementById("app");
    if (!root) return;

    const classes = getAllClasses();
    const students = getStudentsInClass(state.activeClass);
    const sessions = getSessionsInClass(state.activeClass);
    const syncedLabel = state.lastSyncedAt ? formatDateTimeVi(state.lastSyncedAt) : "";

    root.innerHTML = `
      <div class="app-layout">
        ${renderSidebar(classes)}

        <div class="main-area">
          <header class="main-topbar">
            <div class="main-heading">
              <button type="button" class="mobile-menu-btn" id="btn-mobile-menu">☰</button>
              <span class="main-class-badge">${escapeHtml(state.activeClass)}</span>
              <span class="main-page-title">${escapeHtml(TAB_TITLES[state.activeTab] || "")}</span>
              ${getClassSchedule(state.activeClass) ? `<span class="schedule-tag">${escapeHtml(getClassSchedule(state.activeClass).label)}</span>` : ""}
              ${getClassSchedule(state.activeClass) && getClassSchedule(state.activeClass).stage === "foundation" ? `<span class="schedule-tag" style="background:#F0FDFA;color:#0F766E;">Foundation</span>` : ""}
            </div>
            <div class="main-sub-meta">
              ${students.length} học viên${syncedLabel ? ` · Cập nhật ${syncedLabel}` : ""}
            </div>
          </header>

          <main class="shell">
            ${state.dbNotice ? `
              <div class="notice-bar">
                <span>${escapeHtml(state.dbNotice)}</span>
                <button type="button" class="btn btn-sm" id="btn-open-sql-modal">Xem SQL đồng bộ Cloud</button>
              </div>
            ` : ""}

            ${state.activeTab === "progress" ? renderProgressTab(students, sessions) : ""}
            ${state.activeTab === "log" ? renderLogTab(students) : ""}
            ${state.activeTab === "history" ? renderHistoryTab(students, sessions) : ""}
          </main>
        </div>
      </div>

      ${renderSqlModal()}
      <div id="toast-host">${state.toast ? `<div class="toast">${escapeHtml(state.toast)}</div>` : ""}</div>
    `;
  }

  // ---------------------------------------------------------------------------
  // Event Delegation
  // ---------------------------------------------------------------------------
  function bindEvents() {
    const app = document.getElementById("app");
    if (!app) return;

    app.addEventListener("click", async e => {
      const target = e.target;

      // Mobile sidebar toggle
      if (target.closest("#btn-mobile-menu")) {
        state.mobileSidebarOpen = !state.mobileSidebarOpen;
        render();
        return;
      }
      if (target.id === "sidebar-backdrop") {
        state.mobileSidebarOpen = false;
        render();
        return;
      }

      // Optional 1-time cloud sync connect (never blocks app usage)
      if (target.closest("#btn-connect-cloud")) {
        const client = getClient();
        if (!client) return;
        await client.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: window.location.origin + window.location.pathname,
            queryParams: { prompt: "select_account" }
          }
        });
        return;
      }

      if (target.closest("#btn-refresh")) {
        await loadCloudData(false);
        showToast("Đã đồng bộ dữ liệu mới nhất.");
        return;
      }

      // SQL modal
      if (target.closest("#btn-open-sql-modal")) {
        state.showSqlModal = true;
        render();
        return;
      }
      if (target.closest("#btn-close-sql-modal") || target.closest("#btn-close-sql-modal-2") || target.id === "sql-modal-backdrop") {
        state.showSqlModal = false;
        render();
        return;
      }
      if (target.closest("#btn-copy-sql")) {
        const pre = document.querySelector(".sql-pre");
        if (pre && navigator.clipboard) {
          await navigator.clipboard.writeText(pre.textContent || "");
          showToast("Đã copy đoạn SQL!");
        }
        return;
      }

      // Sidebar class accordion toggle & select
      const toggleClassBtn = target.closest("[data-toggle-class]");
      if (toggleClassBtn) {
        const cls = toggleClassBtn.getAttribute("data-toggle-class");
        if (cls === state.activeClass) {
          state.expandedClasses[cls] = !state.expandedClasses[cls];
        } else {
          state.activeClass = cls;
          state.expandedClasses[cls] = true;
          state.progressSessionFilter = "latest";
          state.editingSessionId = "";
          state.form = createEmptyForm(cls);
          state.calViewYm = "";
          state.zaloLinkDraft = "";
        }
        render();
        return;
      }

      // Sidebar sub-item navigation (class:tab)
      const navBtn = target.closest("[data-nav]");
      if (navBtn) {
        const [cls, tab] = navBtn.getAttribute("data-nav").split(":");
        const classChanged = cls !== state.activeClass;
        state.activeClass = cls;
        state.activeTab = tab;
        state.expandedClasses[cls] = true;
        state.mobileSidebarOpen = false;
        if (classChanged) {
          state.progressSessionFilter = "latest";
          state.editingSessionId = "";
          state.form = createEmptyForm(cls);
          state.calViewYm = "";
          state.zaloLinkDraft = "";
        }
        render();
        window.scrollTo(0, 0);
        return;
      }

      // Add class
      if (target.closest("#btn-start-add-class")) {
        state.addingClass = true;
        state.newClassInput = "";
        render();
        const inp = document.getElementById("inp-new-class");
        if (inp) inp.focus();
        return;
      }
      if (target.closest("#btn-cancel-add-class")) {
        state.addingClass = false;
        render();
        return;
      }

      // Progress filters & manual completion toggle
      const progFilter = target.closest("[data-prog-filter]");
      if (progFilter) {
        state.progressStatusFilter = progFilter.getAttribute("data-prog-filter");
        render();
        return;
      }

      const manualBtn = target.closest("[data-toggle-manual]");
      if (manualBtn) {
        const [sessId, stId, hwId] = manualBtn.getAttribute("data-toggle-manual").split("::");
        const sess = state.sessions.find(s => s.id === sessId);
        if (sess) {
          const map = { ...(sess.manual_completions || {}) };
          const key = `${stId}::${hwId}`;
          map[key] = !map[key];
          sess.manual_completions = map;
          sess.updated_at = new Date().toISOString();
          await persistSession(sess);
          render();
        }
        return;
      }

      // Smart picker interactions
      const optBtn = target.closest("[data-picker-opt]");
      if (optBtn) {
        const field = optBtn.getAttribute("data-picker-opt");
        const idx = Number(optBtn.getAttribute("data-opt-idx"));
        const pk = state.pickers[field];
        const opts = querySuggestions(pk.query, pk.subSkill, CATALOG, pk.group);
        selectPickerOption(field, opts[idx]);
        return;
      }

      const clearSub = target.closest("[data-clear-sub]");
      if (clearSub) {
        const field = clearSub.getAttribute("data-clear-sub");
        state.pickers[field].subSkill = "";
        state.pickers[field].group = "";
        state.pickers[field].query = "";
        state.pickers[field].open = true;
        state.pickers[field].hi = 0;
        render();
        const inp = document.getElementById(`picker-input-${field}`);
        if (inp) inp.focus();
        return;
      }

      const clearGroup = target.closest("[data-clear-group]");
      if (clearGroup) {
        const field = clearGroup.getAttribute("data-clear-group");
        state.pickers[field].group = "";
        state.pickers[field].query = "";
        state.pickers[field].open = true;
        state.pickers[field].hi = 0;
        render();
        const inp = document.getElementById(`picker-input-${field}`);
        if (inp) inp.focus();
        return;
      }

      const stepDateBtn = target.closest("[data-step-date]");
      if (stepDateBtn) {
        const dir = Number(stepDateBtn.getAttribute("data-step-date"));
        state.form.sessionDate = stepSessionDateForClass(state.activeClass, state.form.sessionDate, dir);
        state.calViewYm = state.form.sessionDate.slice(0, 7);
        if (!state.editingSessionId) {
          state.form.deadlineAt = getDefaultDeadlineForSession(state.activeClass, state.form.sessionDate);
        }
        render();
        return;
      }

      const pickDateBtn = target.closest("[data-pick-date]");
      if (pickDateBtn) {
        const iso = pickDateBtn.getAttribute("data-pick-date");
        state.form.sessionDate = iso;
        state.calViewYm = iso.slice(0, 7);
        if (!state.editingSessionId) {
          state.form.deadlineAt = getDefaultDeadlineForSession(state.activeClass, iso);
        }
        render();
        return;
      }

      const stepMonthBtn = target.closest("[data-step-month]");
      if (stepMonthBtn) {
        const dir = Number(stepMonthBtn.getAttribute("data-step-month"));
        const curYm = state.calViewYm || state.form.sessionDate.slice(0, 7);
        const [y, m] = curYm.split("-").map(Number);
        const nextD = new Date(y, (m - 1) + dir, 1, 12, 0, 0);
        const pad = n => (n < 10 ? "0" + n : "" + n);
        state.calViewYm = `${nextD.getFullYear()}-${pad(nextD.getMonth() + 1)}`;
        render();
        return;
      }

      const remItem = target.closest("[data-remove-item]");
      if (remItem) {
        const [field, idxStr] = remItem.getAttribute("data-remove-item").split(":");
        const listKey = field === "learned" ? "learnedItems" : "homeworkItems";
        state.form[listKey].splice(Number(idxStr), 1);
        render();
        return;
      }

      // Deadline presets (use each class's fixed deadline hour)
      const presetBtn = target.closest("[data-deadline-preset]");
      if (presetBtn) {
        const kind = presetBtn.getAttribute("data-deadline-preset");
        const hr = getClassDeadlineHour(state.activeClass);
        if (kind === "nextclass") {
          state.form.deadlineAt = getDefaultDeadlineForSession(state.activeClass, state.form.sessionDate);
          render();
          return;
        }
        const d = new Date();
        if (kind === "tomorrow") d.setDate(d.getDate() + 1);
        else if (kind === "2days") d.setDate(d.getDate() + 2);
        else if (kind === "sunday") {
          const add = (7 - d.getDay()) % 7 || 7;
          d.setDate(d.getDate() + add);
        }
        d.setHours(hr, 0, 0, 0);
        state.form.deadlineAt = toLocalInputValue(d);
        render();
        return;
      }

      // Attendance toggle
      const absToggle = target.closest("[data-toggle-absent]");
      if (absToggle) {
        const stId = absToggle.getAttribute("data-toggle-absent");
        const stName = absToggle.getAttribute("data-absent-name");
        if (state.form.absentMap[stId]) {
          delete state.form.absentMap[stId];
        } else {
          state.form.absentMap[stId] = { name: stName, reason: "" };
        }
        render();
        return;
      }

      // Form save / reset / cancel edit
      if (target.closest("#btn-reset-form") || target.closest("#btn-cancel-edit")) {
        state.editingSessionId = "";
        state.form = createEmptyForm(state.activeClass);
        render();
        return;
      }

      if (target.closest("#btn-save-session") || target.closest("#btn-save-and-zalo")) {
        const shouldSendZalo = Boolean(target.closest("#btn-save-and-zalo"));
        const row = buildSessionRowFromForm();
        if (!row) return;
        // Trigger copy & zalo:// synchronously inside click handler before awaiting cloud upsert
        if (shouldSendZalo) {
          exportSessionToZalo(row);
        }
        const ok = await persistSession(row);
        if (ok) {
          state.editingSessionId = "";
          state.form = createEmptyForm(state.activeClass);
          state.activeTab = row.homework_items.length > 0 ? "progress" : "history";
          state.progressSessionFilter = row.id;
          render();
          window.scrollTo(0, 0);
          if (!shouldSendZalo) {
            showToast("Đã lưu buổi dạy thành công!");
          }
        }
        return;
      }

      const exportZaloBtn = target.closest("[data-export-zalo]");
      if (exportZaloBtn) {
        const sess = state.sessions.find(x => x.id === exportZaloBtn.getAttribute("data-export-zalo"));
        if (sess) exportSessionToZalo(sess);
        return;
      }

      // Rename cloud student across all 4 VSTEP projects (updates shared public.profiles)
      const renameBtn = target.closest("[data-rename-student]");
      if (renameBtn) {
        const stId = renameBtn.getAttribute("data-rename-student");
        const curName = renameBtn.getAttribute("data-current-name") || "";
        const nextName = window.prompt("Nhập họ tên mới (sẽ đồng bộ cho cả 4 web VSTEP):", curName);
        if (nextName && nextName.trim() && nextName.trim() !== curName) {
          const clean = nextName.trim();
          const stored = `[${state.activeClass}] ${clean}`;
          const client = getClient();
          if (client) {
            const { error } = await client.from("profiles").update({ full_name: stored }).eq("id", stId);
            if (error) {
              showToast("Lỗi đổi tên: " + error.message);
            } else {
              const found = state.cloudStudents.find(s => s.id === stId);
              if (found) found.name = clean;
              render();
              showToast(`Đã đổi tên thành "${clean}" cho tất cả dự án VSTEP.`);
            }
          }
        }
        return;
      }

      // History actions
      const viewProg = target.closest("[data-view-session-progress]");
      if (viewProg) {
        state.progressSessionFilter = viewProg.getAttribute("data-view-session-progress");
        state.activeTab = "progress";
        render();
        window.scrollTo(0, 0);
        return;
      }

      const editBtn = target.closest("[data-edit-session]");
      if (editBtn) {
        const s = state.sessions.find(x => x.id === editBtn.getAttribute("data-edit-session"));
        if (s) {
          const absentMap = {};
          (s.absent_students || []).forEach(a => { absentMap[a.id] = { name: a.name, reason: a.reason || "" }; });
          state.editingSessionId = s.id;
          state.form = {
            sessionDate: String(s.session_date || todayIsoDate()).slice(0, 10),
            learnedItems: JSON.parse(JSON.stringify(s.learned_items || [])),
            homeworkItems: JSON.parse(JSON.stringify(s.homework_items || [])),
            deadlineAt: s.deadline_at ? toLocalInputValue(s.deadline_at) : "",
            deadlineNote: s.deadline_note || "",
            absentMap
          };
          state.activeTab = "log";
          render();
          window.scrollTo(0, 0);
        }
        return;
      }

      const delBtn = target.closest("[data-delete-session]");
      if (delBtn) {
        if (window.confirm("Xóa buổi dạy này?")) {
          await deleteSessionById(delBtn.getAttribute("data-delete-session"));
          render();
          showToast("Đã xóa buổi dạy.");
        }
        return;
      }

      // Close dropdowns when clicking outside picker
      if (!target.closest(".smart-picker")) {
        ["learned", "homework"].forEach(f => {
          if (state.pickers[f].open) {
            state.pickers[f].open = false;
            updateDropdownInPlace(f);
          }
        });
      }
    });

    app.addEventListener("focusin", e => {
      const inp = e.target.closest("[data-picker-input]");
      if (inp) {
        const field = inp.getAttribute("data-picker-input");
        const other = field === "learned" ? "homework" : "learned";
        state.pickers[other].open = false;
        updateDropdownInPlace(other);
        state.pickers[field].open = true;
        updateDropdownInPlace(field);
      }
    });

    app.addEventListener("input", e => {
      const t = e.target;
      if (t.matches("[data-picker-input]")) {
        const field = t.getAttribute("data-picker-input");
        state.pickers[field].query = t.value;
        state.pickers[field].open = true;
        state.pickers[field].hi = 0;
        updateDropdownInPlace(field);
        return;
      }
      if (t.matches("[data-item-detail]")) {
        const [field, idxStr] = t.getAttribute("data-item-detail").split(":");
        const listKey = field === "learned" ? "learnedItems" : "homeworkItems";
        const item = state.form[listKey][Number(idxStr)];
        if (item) item.detail = t.value;
        return;
      }
      if (t.matches("[data-absent-reason]")) {
        const stId = t.getAttribute("data-absent-reason");
        if (state.form.absentMap[stId]) state.form.absentMap[stId].reason = t.value;
        return;
      }
      if (t.id === "inp-session-date") state.form.sessionDate = t.value;
      else if (t.id === "inp-deadline-at") state.form.deadlineAt = t.value;
      else if (t.id === "inp-deadline-note") state.form.deadlineNote = t.value;
      else if (t.id === "inp-new-class") state.newClassInput = t.value;
      else if (t.id === "inp-extra-student") state.newExtraStudentName = t.value;
      else if (t.id === "inp-zalo-link") state.zaloLinkDraft = t.value;
    });

    app.addEventListener("keydown", e => {
      const inp = e.target.closest("[data-picker-input]");
      if (!inp) return;
      const field = inp.getAttribute("data-picker-input");
      const pk = state.pickers[field];
      const opts = querySuggestions(pk.query, pk.subSkill, CATALOG, pk.group);

      if (e.key === "ArrowDown") {
        e.preventDefault();
        pk.open = true;
        pk.hi = opts.length > 0 ? (pk.hi + 1) % opts.length : 0;
        updateDropdownInPlace(field);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        pk.open = true;
        pk.hi = opts.length > 0 ? (pk.hi - 1 + opts.length) % opts.length : 0;
        updateDropdownInPlace(field);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (opts[pk.hi]) selectPickerOption(field, opts[pk.hi]);
      } else if (e.key === "Escape") {
        pk.open = false;
        updateDropdownInPlace(field);
      } else if (e.key === "Backspace" && !pk.query && (pk.group || pk.subSkill)) {
        if (pk.group) pk.group = "";
        else pk.subSkill = "";
        pk.open = true;
        pk.hi = 0;
        render();
        const nextInp = document.getElementById(`picker-input-${field}`);
        if (nextInp) nextInp.focus();
      }
    });

    app.addEventListener("change", e => {
      if (e.target.id === "select-progress-session") {
        state.progressSessionFilter = e.target.value;
        render();
      }
    });

    app.addEventListener("submit", async e => {
      if (e.target.id === "form-add-class") {
        e.preventDefault();
        const code = state.newClassInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
        if (!code) return;
        if (isExcludedClass(code)) {
          showToast(`Lớp ${code} đang nằm trong danh sách lớp đã bỏ.`);
          return;
        }
        if (!state.classMeta[code]) state.classMeta[code] = { display_note: "", extra_students: [] };
        await persistClassMeta(code);
        state.activeClass = code;
        state.expandedClasses[code] = true;
        state.addingClass = false;
        state.newClassInput = "";
        render();
        showToast(`Đã thêm lớp ${code}`);
        return;
      }
      if (e.target.id === "form-zalo-link") {
        e.preventDefault();
        const inp = document.getElementById("inp-zalo-link");
        const val = String((inp ? inp.value : state.zaloLinkDraft) || "").trim();
        if (val && !/^(https?:\/\/|zalo:\/\/)/i.test(val)) {
          showToast("Link nhóm Zalo cần bắt đầu bằng https://zalo.me/g/... hoặc zalo://");
          return;
        }
        const meta = state.classMeta[state.activeClass] || { display_note: "", extra_students: [] };
        meta.display_note = val;
        state.classMeta[state.activeClass] = meta;
        state.zaloLinkDraft = "";
        await persistClassMeta(state.activeClass);
        render();
        showToast(val ? "Đã lưu link nhóm Zalo!" : "Đã xóa link nhóm Zalo.");
        return;
      }
      if (e.target.id === "form-add-extra-student") {
        e.preventDefault();
        const name = state.newExtraStudentName.trim();
        if (!name) return;
        const meta = state.classMeta[state.activeClass] || { display_note: "", extra_students: [] };
        meta.extra_students.push({ id: "ext_" + Date.now(), name });
        state.classMeta[state.activeClass] = meta;
        await persistClassMeta(state.activeClass);
        state.newExtraStudentName = "";
        render();
        showToast(`Đã thêm ${name} vào lớp ${state.activeClass}`);
      }
    });
  }

  bindEvents();
  render();
  initBackgroundSync();
})();
