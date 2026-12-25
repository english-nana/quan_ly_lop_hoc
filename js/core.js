(function () {
  const CATALOG = window.VSTEP_CATALOG || { DEFAULT_CLASSES: [], EXCLUDED_CLASSES: [], SKILLS: {}, SUBSKILLS: [], ITEMS: [] };
  const EXCLUDED_SET = new Set((CATALOG.EXCLUDED_CLASSES || []).map(c => String(c).toUpperCase()));
  const ADMIN_EMAIL = "mtung0208@gmail.com";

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
    return map[classCode] || map[String(classCode || "").toUpperCase()] || null;
  }

  function getClassMeetLink(classCode) {
    const sched = getClassSchedule(classCode);
    if (!sched || !sched.meetUrl) return null;
    const host = String(sched.meetHost || "").trim();
    const url = host
      ? `${sched.meetUrl}${sched.meetUrl.includes("?") ? "&" : "?"}authuser=${encodeURIComponent(host)}`
      : sched.meetUrl;
    return { url, baseUrl: sched.meetUrl, host };
  }

  function isIeltsClass(classCode) {
    const s = getClassSchedule(classCode);
    return Boolean(s && s.track === "ielts");
  }

  function isExtraClass(classCode) {
    const s = getClassSchedule(classCode);
    return Boolean(s && s.group === "extra");
  }

  function getCatalogForClass(classCode) {
    if (isIeltsClass(classCode) && CATALOG.IELTS_CATALOG) {
      return {
        ...CATALOG,
        SUBSKILLS: CATALOG.IELTS_CATALOG.SUBSKILLS || [],
        SUBSKILL_GROUPS: CATALOG.IELTS_CATALOG.SUBSKILL_GROUPS || [],
        ITEMS: CATALOG.IELTS_CATALOG.ITEMS || []
      };
    }
    return CATALOG;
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
    return sched && typeof sched.deadlineHour === "number" ? sched.deadlineHour : 18;
  }

  // Migrates legacy sessions saved under the old 22:00 default hour to the class's current deadlineHour
  function normalizeLegacyDeadline(session) {
    if (!session || !session.deadline_at) return session;
    const sched = getClassSchedule(session.class_code);
    if (!sched || typeof sched.deadlineHour !== "number") return session;
    const d = new Date(session.deadline_at);
    if (isNaN(d.getTime())) return session;
    if (d.getHours() === 22 && d.getMinutes() === 0 && sched.deadlineHour !== 22) {
      d.setHours(sched.deadlineHour, 0, 0, 0);
      return { ...session, deadline_at: d.toISOString() };
    }
    return session;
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
          const compactHay = hay.replace(/\s+/g, "");
          return tokens.every(t => hay.includes(t) || compactHay.includes(t));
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
      const compactHay = hay.replace(/\s+/g, "");
      return tokens.every(t => hay.includes(t) || compactHay.includes(t));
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

  // Upgrades legacy 22:00 deadlines and stale saved homework match rules from the current catalog
  function normalizeSession(session) {
    let next = normalizeLegacyDeadline(session);
    if (!next || !Array.isArray(next.homework_items) || next.homework_items.length === 0) return next;
    const cat = getCatalogForClass(next.class_code);
    const byId = new Map((cat.ITEMS || []).map(it => [it.id, it]));
    let changed = false;
    const nextItems = next.homework_items.map(hw => {
      if (!hw || !hw.catalogId || !byId.has(hw.catalogId)) return hw;
      const latestMatch = byId.get(hw.catalogId).match || null;
      if (JSON.stringify(hw.match || null) === JSON.stringify(latestMatch)) return hw;
      changed = true;
      return { ...hw, match: latestMatch };
    });
    if (changed) next = { ...next, homework_items: nextItems };
    return next;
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
      if (m.fallbackPartId) {
        const fallbackRow = mine.find(r => r.part_id === m.fallbackPartId);
        if (fallbackRow) {
          return {
            status: "done",
            label: "Xong",
            subtext: "Đã xong cả bài",
            manual: false,
            submittedAt: fallbackRow.submitted_at ? new Date(fallbackRow.submitted_at).getTime() : null
          };
        }
      }
      // Allow teacher-verified completion for items assigned before per-item auto-sync existed
      if (session && session.manual_completions && session.manual_completions[`${studentId}::${hwItem.id}`]) {
        return {
          status: "done",
          label: "Đã xong",
          subtext: "Tự đánh dấu",
          manual: true,
          submittedAt: null
        };
      }
      return {
        status: "missing",
        label: "Chưa làm",
        subtext: "Chưa nộp",
        manual: Boolean(m.partId && String(m.partId).startsWith("ls-item-")),
        submittedAt: null
      };
    }

    if (m.table === "ielts_listening_submissions") {
      const row = (subs.listening || []).find(
        r => r.user_id === studentId && r.exercise_id === m.exerciseId && r.is_submitted !== false
      );
      if (row) {
        const ts = row.submitted_at || row.updated_at;
        const scoreStr = row.total_questions
          ? `${row.correct_count || 0}/${row.total_questions}${row.estimated_band ? " (Band " + row.estimated_band + ")" : ""}`
          : "Đã nộp";
        return {
          status: "done",
          label: "Xong",
          subtext: `${scoreStr}${ts ? " · " + formatDateTimeVi(ts) : ""}`,
          manual: false,
          submittedAt: ts ? new Date(ts).getTime() : null
        };
      }
      return { status: "missing", label: "Chưa làm", subtext: "Chưa nộp bài nghe", manual: false, submittedAt: null };
    }

    if (m.table === "ielts_reading_submissions") {
      const row = (subs.reading || []).find(
        r => r.user_id === studentId && r.exercise_id === m.exerciseId && r.is_submitted !== false
      );
      if (row) {
        const ts = row.submitted_at || row.updated_at;
        const scoreStr = row.total_questions
          ? `${row.correct_count || 0}/${row.total_questions}${row.score_percent != null ? " (" + row.score_percent + "%)" : ""}`
          : "Đã nộp";
        return {
          status: "done",
          label: "Xong",
          subtext: `${scoreStr}${ts ? " · " + formatDateTimeVi(ts) : ""}`,
          manual: false,
          submittedAt: ts ? new Date(ts).getTime() : null
        };
      }
      return { status: "missing", label: "Chưa làm", subtext: "Chưa nộp bài đọc", manual: false, submittedAt: null };
    }

    return { status: "missing", label: "Chưa làm", subtext: "", manual: false, submittedAt: null };
  }

  function formatDayMonthVi(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const pad = n => (n < 10 ? "0" + n : "" + n);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }

  function splitSubLabel(subLabel) {
    const raw = String(subLabel || "").trim();
    if (!raw || raw === "Tự nhập" || raw === "Khác") return { prefix: "", rest: "" };
    const idx = raw.indexOf("·");
    if (idx > 0) {
      return { prefix: raw.slice(0, idx).trim(), rest: raw.slice(idx + 1).trim() };
    }
    return { prefix: raw, rest: "" };
  }

  function buildAnnouncementLines(session) {
    const cls = String(session.class_code || "").toUpperCase();
    const dateText = formatDateWithWeekdayVi(session.session_date);
    const lines = [{ kind: "title", text: `LỚP ${cls} (${dateText})` }];

    const learned = Array.isArray(session.learned_items) ? session.learned_items : [];
    const homework = Array.isArray(session.homework_items) ? session.homework_items : [];
    const absents = Array.isArray(session.absent_students) ? session.absent_students : [];

    const makeItemSegments = (it, highlightDetail) => {
      const { prefix, rest } = splitSubLabel(it.subLabel);
      const segs = [];
      if (prefix) segs.push({ text: `${prefix}: `, bold: true });
      const bodyTitle = rest ? `${rest} - ${it.title}` : String(it.title || "");
      segs.push({ text: bodyTitle });
      if (it.detail) {
        segs.push({ text: ` (${it.detail})`, color: highlightDetail ? "#dc2626" : "#1c1917" });
      }
      return segs;
    };

    if (learned.length > 0) {
      lines.push({ kind: "heading", text: "1. Nội dung đã học:" });
      learned.forEach(it => lines.push({ kind: "bullet", segments: makeItemSegments(it, false) }));
    }

    if (homework.length > 0) {
      lines.push({ kind: "heading", text: "2. Bài tập về nhà:" });
      homework.forEach(it => lines.push({ kind: "bullet", segments: makeItemSegments(it, true) }));
      if (session.deadline_at) {
        const dm = formatDayMonthVi(session.deadline_at);
        const d = new Date(session.deadline_at);
        const pad = n => (n < 10 ? "0" + n : "" + n);
        const timeStr = isNaN(d.getTime()) ? "" : ` (${pad(d.getHours())}:${pad(d.getMinutes())})`;
        lines.push({
          kind: "bullet",
          segments: [
            { text: "Hạn chót: ", bold: true },
            { text: `${dm}${timeStr}`, color: "#dc2626" }
          ]
        });
      }
    }

    lines.push({ kind: "heading", text: "3. Điểm danh:" });
    if (absents.length === 0) {
      lines.push({ kind: "bullet", segments: [{ text: "Đủ lớp" }] });
    } else {
      const names = absents.map(a => a.name).join(", ");
      lines.push({
        kind: "bullet",
        segments: [
          { text: `Vắng (${absents.length}): ` },
          { text: names, color: "#dc2626" }
        ]
      });
    }

    return lines;
  }

  function isHiddenAdmin(email, rawName) {
    const e = String(email || "").trim().toLowerCase();
    const n = String(rawName || "").trim().toLowerCase();
    return e === ADMIN_EMAIL || e.startsWith("mtung0208@") || n === "mtung0208";
  }

  function stripIeltsPrefix(rawName) {
    return String(rawName || "")
      .trim()
      .replace(/^(?:\[\s*ielts(?:\s+(?:basic|foundation))?\s*\]|ielts\s+(?:basic|foundation))(?:\s*[-:–·]\s*|\s+)/i, "")
      .trim();
  }

  function isHiddenIeltsStudent(email, rawName) {
    const e = String(email || "").trim().toLowerCase();
    const n = stripIeltsPrefix(rawName).toLowerCase();
    const raw = String(rawName || "").trim().toLowerCase();
    return isHiddenAdmin(email, rawName) || n === "testing" || raw.includes("testing") || e.startsWith("testing@");
  }

  window.__VSTEP_CM_CORE__ = {
    CATALOG,
    escapeHtml,
    normalizeText,
    parseFullNameAndClass,
    isExcludedClass,
    isHiddenAdmin,
    formatDateVi,
    formatDateTimeVi,
    formatDateWithWeekdayVi,
    toLocalInputValue,
    toIsoDate,
    todayIsoDate,
    parseIsoDateLocal,
    getClassSchedule,
    getClassMeetLink,
    getDefaultSessionDateForClass,
    stepSessionDateForClass,
    getClassDeadlineHour,
    getDefaultDeadlineForSession,
    normalizeLegacyDeadline,
    normalizeSession,
    isPastDeadline,
    isIeltsClass,
    isExtraClass,
    getCatalogForClass,
    stripIeltsPrefix,
    isHiddenIeltsStudent,
    querySuggestions,
    evaluateHomeworkStatus,
    buildAnnouncementLines
  };
})();
