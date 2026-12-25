const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const rootDir = path.join(__dirname, "..");
const ctx = { window: {}, console };
ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync(path.join(rootDir, "data", "catalog.js"), "utf8"), ctx);
vm.runInNewContext(fs.readFileSync(path.join(rootDir, "js", "core.js"), "utf8"), ctx);

const core = ctx.window.__VSTEP_CM_CORE__;
const catalog = ctx.window.VSTEP_CATALOG;

// 1. Class parsing
assert.deepEqual(core.parseFullNameAndClass("[CB221] Nguyễn Minh Anh"), {
  className: "CB221",
  fullName: "Nguyễn Minh Anh"
});
assert.deepEqual(core.parseFullNameAndClass("[onb106] Lê Thu Hà"), {
  className: "ONB106",
  fullName: "Lê Thu Hà"
});
assert.deepEqual(core.parseFullNameAndClass("Phạm Gia Huy"), {
  className: "",
  fullName: "Phạm Gia Huy"
});

// 1b. Excluded classes check
["C1", "ONB102", "ONB104", "B210", "CB212"].forEach(c => {
  assert.strictEqual(core.isExcludedClass(c), true, `Expected ${c} to be excluded`);
  assert.ok(!catalog.DEFAULT_CLASSES.includes(c), `Did not expect ${c} in DEFAULT_CLASSES`);
});
assert.deepEqual(catalog.DEFAULT_CLASSES, ["CB221", "ONB106", "ONB105", "ONB204"]);

// 1c. Fixed schedules (2026-12-21 is Monday / Thứ 2)
const mon = new Date(2026, 11, 21, 15, 0, 0);
assert.strictEqual(core.getDefaultSessionDateForClass("CB221", mon), "2026-12-21"); // Mon
assert.strictEqual(core.getDefaultSessionDateForClass("ONB106", mon), "2026-12-21"); // Mon
assert.strictEqual(core.getDefaultSessionDateForClass("ONB105", mon), "2026-12-19"); // Sat (most recent T3/5/7)
assert.strictEqual(core.getDefaultSessionDateForClass("ONB204", mon), "2026-12-19"); // Sat
assert.strictEqual(core.stepSessionDateForClass("CB221", "2026-12-21", 1), "2026-12-23"); // Mon -> Wed
assert.strictEqual(core.stepSessionDateForClass("CB221", "2026-12-21", -1), "2026-12-18"); // Mon -> Fri
assert.strictEqual(core.stepSessionDateForClass("ONB105", "2026-12-19", 1), "2026-12-22"); // Sat -> Tue

// 1d. Per-class fixed deadline hours & deadline visibility check
assert.strictEqual(core.getClassDeadlineHour("CB221"), 18);
assert.strictEqual(core.getClassDeadlineHour("ONB106"), 20);
assert.strictEqual(core.getClassDeadlineHour("ONB105"), 17);
assert.strictEqual(core.getClassDeadlineHour("ONB204"), 19);
assert.strictEqual(core.getDefaultDeadlineForSession("CB221", "2026-12-21"), "2026-12-23T18:00");
assert.strictEqual(core.getDefaultDeadlineForSession("ONB106", "2026-12-21"), "2026-12-23T20:00");
assert.strictEqual(core.getDefaultDeadlineForSession("ONB105", "2026-12-22"), "2026-12-24T17:00");
assert.strictEqual(core.getDefaultDeadlineForSession("ONB204", "2026-12-22"), "2026-12-24T19:00");

const dl = new Date(2026, 11, 23, 18, 0, 0).toISOString();
assert.strictEqual(core.isPastDeadline(dl, new Date(2026, 11, 23, 17, 59, 0).getTime()), false);
assert.strictEqual(core.isPastDeadline(dl, new Date(2026, 11, 23, 18, 0, 0).getTime()), true);

// 2. Smart shorthand suggestions ("sp" -> Speaking Part 1/2/3 -> "ad" -> Advertising)
const spOpts = core.querySuggestions("sp", "", catalog);
const spSubIds = spOpts.filter(o => o.kind === "subskill").map(o => o.sub.id);
assert.deepEqual(spSubIds, ["sp1", "sp2", "sp3"]);

const adOpts = core.querySuggestions("ad", "sp1", catalog);
assert.ok(adOpts.some(o => o.kind === "item" && o.item.id === "sp1:topic-advertising"), "Expected Advertising in sp1");

// 3-step Speaking Part 1 -> Nhóm chủ đề -> Chủ đề cụ thể
const sp1Groups = core.querySuggestions("", "sp1", catalog, "");
assert.strictEqual(sp1Groups.filter(o => o.kind === "group").length, 8);
const sp1TravelItems = core.querySuggestions("", "sp1", catalog, "sp1_travel_nature");
assert.strictEqual(sp1TravelItems.length, 6);
assert.strictEqual(sp1TravelItems[0].item.id, "sp1:topic-travelling");
assert.strictEqual(sp1TravelItems[0].item.subLabel, "Speaking Part 1 · Du lịch, Thiên nhiên & Thời tiết");

const wrOpts = core.querySuggestions("wr", "", catalog);
assert.deepEqual(wrOpts.filter(o => o.kind === "subskill").map(o => o.sub.id), ["wr1", "wr2"]);

// 3-step Writing Task 1 -> Dạng thư -> Đề cụ thể
const wr1Groups = core.querySuggestions("", "wr1", catalog, "");
assert.strictEqual(wr1Groups.filter(o => o.kind === "group").length, 7);
const wr1AdviceItems = core.querySuggestions("", "wr1", catalog, "wr1_advice");
assert.strictEqual(wr1AdviceItems.length, 5);
assert.strictEqual(wr1AdviceItems[0].item.id, "wr:advice-1");
assert.strictEqual(wr1AdviceItems[0].item.subLabel, "Writing Task 1 · Thư khuyên / đề xuất");

const lsOpts = core.querySuggestions("ls", "", catalog);
assert.deepEqual(lsOpts.filter(o => o.kind === "subskill").map(o => o.sub.id), ["ls_qt", "ls_part"]);

// 3-step Listening -> Dạng / Part -> Cả bài hoặc VD 1..3 / BT 1..4
const lsQtGroups = core.querySuggestions("", "ls_qt", catalog, "");
assert.strictEqual(lsQtGroups.filter(o => o.kind === "group").length, 5);
assert.strictEqual(lsQtGroups[0].group.id, "lsqt_location");
const lsQtLocItems = core.querySuggestions("", "ls_qt", catalog, "lsqt_location");
assert.strictEqual(lsQtLocItems.length, 7); // full + VD1-3 + BT1-3
assert.strictEqual(lsQtLocItems[0].item.id, "lsqt:ls-qtype-ls-qt-location");
assert.strictEqual(lsQtLocItems[1].item.title.startsWith("VD 1:"), true);
assert.strictEqual(lsQtLocItems[4].item.title.startsWith("BT 1:"), true);

const lsPartGroups = core.querySuggestions("", "ls_part", catalog, "");
assert.strictEqual(lsPartGroups.filter(o => o.kind === "group").length, 3);
const lsPart1Items = core.querySuggestions("", "ls_part", catalog, "lspart_1");
assert.strictEqual(lsPart1Items.length, 8); // full + VD1-3 + BT1-4
assert.strictEqual(lsPart1Items[0].item.id, "lspart:ls-part-part-1");
assert.strictEqual(lsPart1Items[1].item.title.startsWith("VD 1:"), true);
assert.strictEqual(lsPart1Items[7].item.title.startsWith("BT 4:"), true);

// Compact shorthand ("vd3", "bt1") and per-item auto-matching for Listening VD/BT
assert.ok(core.querySuggestions("vd3", "ls_part", catalog, "lspart_1").some(o => o.kind === "item" && o.item.id === "lspart:part-1:ls-p1-ex3"));
assert.ok(core.querySuggestions("bt1", "ls_part", catalog, "lspart_1").some(o => o.kind === "item" && o.item.id === "lspart:part-1:ls-p1-pr1"));
assert.ok(core.querySuggestions("vd3", "ls_part", catalog).some(o => o.kind === "item" && o.item.id === "lspart:part-1:ls-p1-ex3"));

const lsUnitItems = catalog.ITEMS.filter(i => (i.subSkill === "ls_part" || i.subSkill === "ls_qt") && !i.title.startsWith("Cả "));
assert.strictEqual(lsUnitItems.length, 51);
lsUnitItems.forEach(it => {
  assert.ok(it.match && it.match.table === "reading_submissions", `Missing match on ${it.id}`);
  assert.ok(it.match.partId.startsWith("ls-item-"), `Expected ls-item-* partId on ${it.id}`);
  assert.strictEqual(it.meta, "Tự chấm");
  if (/^VD\s+\d+:/i.test(it.title)) {
    assert.strictEqual(it.match.fallbackPartId, undefined, `VD item should not fall back to ls-practice: ${it.id}`);
  } else {
    assert.strictEqual(it.match.fallbackPartId, "ls-practice", `BT item should fall back to ls-practice: ${it.id}`);
  }
});

// Evaluate per-item Listening Part 1 homework (only VD3 and BT1 assigned)
const p1Vd3 = catalog.ITEMS.find(i => i.id === "lspart:part-1:ls-p1-ex3");
const p1Bt1 = catalog.ITEMS.find(i => i.id === "lspart:part-1:ls-p1-pr1");
const lsItemSubs = {
  reading: [
    { user_id: "u1", test_id: "ls-part-part-1", part_id: "ls-item-ls-p1-ex3", score: 6, total: 8, score_10: 7.5, submitted_at: "2026-12-25T10:00:00Z" },
    { user_id: "u1", test_id: "ls-part-part-1", part_id: "ls-item-ls-p1-pr1", score: 7, total: 8, score_10: 9.0, submitted_at: "2026-12-25T10:15:00Z" },
    { user_id: "u2", test_id: "ls-part-part-1", part_id: "ls-item-ls-p1-ex3", score: 5, total: 8, score_10: 6.5, submitted_at: "2026-12-25T10:00:00Z" },
    { user_id: "u3", test_id: "ls-part-part-1", part_id: "ls-practice", score: 26, total: 32, score_10: 8.0, submitted_at: "2026-12-24T10:00:00Z" },
    { user_id: "u4", test_id: "ls-part-part-1", part_id: "ls-item-ls-p1-ex1", score: 8, total: 8, score_10: 10, submitted_at: "2026-12-25T10:00:00Z" },
    { user_id: "u4", test_id: "ls-part-part-1", part_id: "ls-item-ls-p1-pr2", score: 7, total: 8, score_10: 9.0, submitted_at: "2026-12-25T10:05:00Z" }
  ]
};
assert.strictEqual(core.evaluateHomeworkStatus("u1", p1Vd3, {}, lsItemSubs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u1", p1Bt1, {}, lsItemSubs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u2", p1Vd3, {}, lsItemSubs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u2", p1Bt1, {}, lsItemSubs).status, "missing");
assert.strictEqual(core.evaluateHomeworkStatus("u3", p1Vd3, {}, lsItemSubs).status, "missing");
assert.strictEqual(core.evaluateHomeworkStatus("u3", p1Bt1, {}, lsItemSubs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u3", p1Bt1, {}, lsItemSubs).subtext, "Đã xong cả bài");
assert.strictEqual(core.evaluateHomeworkStatus("u4", p1Vd3, {}, lsItemSubs).status, "missing");
assert.strictEqual(core.evaluateHomeworkStatus("u4", p1Bt1, {}, lsItemSubs).status, "missing");

// Manual completion override works on reading_submissions items when no cloud row exists,
// and real cloud submissions still take precedence
const p1Vd1 = catalog.ITEMS.find(i => i.id === "lspart:part-1:ls-p1-ex1");
const vd1Hw = { ...p1Vd1, id: "hw-vd1" };
const vd1ManualSess = { manual_completions: { "u1::hw-vd1": true, "u2::hw-vd1": true } };
const vd1Subs = {
  reading: [
    { user_id: "u2", test_id: "ls-part-part-1", part_id: "ls-item-ls-p1-ex1", score: 7, total: 8, score_10: 9.0, submitted_at: "2026-12-25T12:00:00Z" }
  ]
};
assert.strictEqual(core.evaluateHomeworkStatus("u1", vd1Hw, vd1ManualSess, vd1Subs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u1", vd1Hw, vd1ManualSess, vd1Subs).manual, true);
assert.strictEqual(core.evaluateHomeworkStatus("u2", vd1Hw, vd1ManualSess, vd1Subs).subtext, "7/8 (9.0đ)");
assert.strictEqual(core.evaluateHomeworkStatus("u2", vd1Hw, vd1ManualSess, vd1Subs).manual, false);
assert.strictEqual(core.evaluateHomeworkStatus("u3", vd1Hw, vd1ManualSess, vd1Subs).status, "missing");
assert.strictEqual(core.evaluateHomeworkStatus("u3", vd1Hw, vd1ManualSess, vd1Subs).manual, true);

const fnOpts = core.querySuggestions("fn", "", catalog);
assert.deepEqual(fnOpts.filter(o => o.kind === "subskill").map(o => o.sub.id), ["fn_word", "fn_sent"]);
const fnNoun = core.querySuggestions("danh tu", "fn_word", catalog);
assert.ok(fnNoun.some(o => o.kind === "item" && o.item.id === "fn:danh-tu"));

// 2b. Foundation class rosters
assert.strictEqual(catalog.CLASS_ROSTERS.ONB105.length, 8);
assert.strictEqual(catalog.CLASS_ROSTERS.ONB106.length, 7);

// 3. Homework status matching across Speaking, Writing, Reading, Listening, Custom
const spHw = catalog.ITEMS.find(i => i.id === "sp1:topic-advertising");
const wrHw = catalog.ITEMS.find(i => i.id === "wr:advice-1");
const rdFullHw = catalog.ITEMS.find(i => i.id === "rdtest:vstep-reading-01");
const lsHw = catalog.ITEMS.find(i => i.id === "lspart:ls-part-part-1");
const customHw = { id: "custom-1", title: "Làm đề giấy số 3", match: null };

const subs = {
  speaking: [
    { user_id: "u1", topic_id: "topic-advertising", question_id: "ads_q1", is_submitted: true, submitted_at: "2026-12-21T10:00:00Z" },
    { user_id: "u1", topic_id: "topic-advertising", question_id: "ads_q2", is_submitted: true, submitted_at: "2026-12-21T10:05:00Z" },
    { user_id: "u1", topic_id: "topic-advertising", question_id: "ads_q3", is_submitted: true, submitted_at: "2026-12-21T10:10:00Z" },
    { user_id: "u2", topic_id: "topic-advertising", question_id: "ads_q1", is_submitted: true, submitted_at: "2026-12-21T10:00:00Z" }
  ],
  writing: [
    { user_id: "u1", lesson_id: "advice-1", is_submitted: true, word_count: 150, submitted_at: "2026-12-21T11:00:00Z" }
  ],
  reading: [
    { user_id: "u1", test_id: "vstep-reading-01", part_id: "full", score: 32, total: 40, score_10: 8.0, submitted_at: "2026-12-21T12:00:00Z" },
    { user_id: "u2", test_id: "vstep-reading-01", part_id: "t199-p1", score: 8, total: 10, score_10: 8.0, submitted_at: "2026-12-21T12:00:00Z" },
    { user_id: "u1", test_id: "ls-part-part-1", part_id: "ls-practice", score: 7, total: 8, score_10: 9.0, submitted_at: "2026-12-21T12:00:00Z" }
  ]
};

assert.strictEqual(core.evaluateHomeworkStatus("u1", spHw, {}, subs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u2", spHw, {}, subs).status, "partial");
assert.strictEqual(core.evaluateHomeworkStatus("u3", spHw, {}, subs).status, "missing");

assert.strictEqual(core.evaluateHomeworkStatus("u1", wrHw, {}, subs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u2", wrHw, {}, subs).status, "missing");

assert.strictEqual(core.evaluateHomeworkStatus("u1", rdFullHw, {}, subs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u2", rdFullHw, {}, subs).status, "partial");
assert.strictEqual(core.evaluateHomeworkStatus("u3", rdFullHw, {}, subs).status, "missing");

assert.strictEqual(core.evaluateHomeworkStatus("u1", lsHw, {}, subs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u2", lsHw, {}, subs).status, "missing");

assert.strictEqual(core.evaluateHomeworkStatus("u1", customHw, { manual_completions: { "u1::custom-1": true } }, subs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("u2", customHw, { manual_completions: {} }, subs).status, "missing");

// 4. Legacy 22:00 deadline migration
const migratedCb = core.normalizeLegacyDeadline({
  class_code: "CB221",
  deadline_at: new Date(2026, 11, 23, 22, 0, 0).toISOString()
});
assert.strictEqual(new Date(migratedCb.deadline_at).getHours(), 18);

const migratedOnb106 = core.normalizeLegacyDeadline({
  class_code: "ONB106",
  deadline_at: new Date(2026, 11, 23, 22, 0, 0).toISOString()
});
assert.strictEqual(new Date(migratedOnb106.deadline_at).getHours(), 20);

// 4b. Upgrade stale saved Listening VD/BT homework items (match: null -> ls-item-*)
const legacyCb221 = core.normalizeSession({
  class_code: "CB221",
  session_date: "2026-12-23",
  deadline_at: new Date(2026, 11, 25, 18, 0, 0).toISOString(),
  homework_items: [
    { id: "h1", catalogId: "lspart:part-1:ls-p1-ex3", title: "VD 3: Gọi món ăn Ý", match: null },
    { id: "h2", catalogId: "lspart:part-1:ls-p1-pr1", title: "BT 1: Hộp đựng dùng lại ở căng tin", match: null },
    { id: "h3", catalogId: "", title: "Bài tự nhập", match: null }
  ]
});
assert.deepEqual(legacyCb221.homework_items[0].match, {
  table: "reading_submissions",
  testId: "ls-part-part-1",
  partId: "ls-item-ls-p1-ex3"
});
assert.deepEqual(legacyCb221.homework_items[1].match, {
  table: "reading_submissions",
  testId: "ls-part-part-1",
  partId: "ls-item-ls-p1-pr1",
  fallbackPartId: "ls-practice"
});
assert.strictEqual(legacyCb221.homework_items[2].match, null);
assert.strictEqual(core.normalizeSession(legacyCb221), legacyCb221); // idempotent

// 5. Session announcement format (matches user's exact Zalo image template)
const lines = core.buildAnnouncementLines({
  class_code: "ONB106",
  session_date: "2026-12-21",
  learned_items: [{ subLabel: "Foundation · Từ & Cụm từ", title: "Danh từ", detail: "xong hết" }],
  homework_items: [{ subLabel: "Foundation · Từ & Cụm từ", title: "Danh từ", detail: "Bài tập B và C" }],
  deadline_at: new Date(2026, 11, 23, 20, 0, 0).toISOString(),
  absent_students: []
});
assert.strictEqual(lines[0].text, "LỚP ONB106 (Thứ 2, 21/12/2026)");
assert.strictEqual(lines[1].text, "1. Nội dung đã học:");
assert.strictEqual(lines[2].segments[0].text, "Foundation: ");
assert.strictEqual(lines[2].segments[0].bold, true);
assert.strictEqual(lines[2].segments[1].text, "Từ & Cụm từ - Danh từ");
assert.strictEqual(lines[2].segments[2].text, " (xong hết)");
assert.strictEqual(lines[4].segments[2].color, "#dc2626");
assert.strictEqual(lines[5].segments[0].bold, true);
assert.strictEqual(lines[5].segments[1].text, "23/12 (20:00)");
assert.strictEqual(lines[5].segments[1].color, "#dc2626");
assert.strictEqual(lines[7].segments[0].text, "Đủ lớp");

const linesWithAbsent = core.buildAnnouncementLines({
  class_code: "ONB105",
  session_date: "2026-12-22",
  learned_items: [],
  homework_items: [],
  absent_students: [{ name: "Nguyễn Kim Trinh", reason: "bệnh" }]
});
assert.strictEqual(linesWithAbsent[2].segments[1].text, "Nguyễn Kim Trinh");

// 6. IELTS Foundation (extra group, T3/5/6, deadline 23:00, separate catalog & listening/reading tables)
assert.strictEqual(core.isIeltsClass("IELTS Foundation"), true);
assert.strictEqual(core.isIeltsClass("CB221"), false);
assert.strictEqual(core.getClassDeadlineHour("IELTS Foundation"), 23);
assert.strictEqual(core.getDefaultDeadlineForSession("IELTS Foundation", "2026-12-22"), "2026-12-24T23:00");
assert.strictEqual(core.getDefaultSessionDateForClass("IELTS Foundation", mon), "2026-12-18"); // Mon -> Fri (most recent T3/5/6)
assert.strictEqual(core.stepSessionDateForClass("IELTS Foundation", "2026-12-22", 1), "2026-12-24"); // Tue -> Thu
assert.strictEqual(core.stepSessionDateForClass("IELTS Foundation", "2026-12-24", 1), "2026-12-25"); // Thu -> Fri
assert.strictEqual(core.stepSessionDateForClass("IELTS Foundation", "2026-12-25", 1), "2026-12-29"); // Fri -> Tue

const ieltsCat = core.getCatalogForClass("IELTS Foundation");
assert.strictEqual(ieltsCat.SUBSKILLS.length, 5);
assert.strictEqual(ieltsCat.ITEMS.length, 101);
const ieltsLsOpts = core.querySuggestions("ls", "", ieltsCat);
assert.ok(ieltsLsOpts.some(o => o.kind === "subskill" && o.sub.id === "ielts_ls"));
const ieltsWr1Opts = core.querySuggestions("w1", "", ieltsCat);
assert.ok(ieltsWr1Opts.some(o => o.kind === "subskill" && o.sub.id === "ielts_w1"));

const ieltsLsHw = ieltsCat.ITEMS.find(i => i.id === "ielts-ls:ex-01");
const ieltsRdHw = ieltsCat.ITEMS.find(i => i.id === "ielts-rd:gf-1");
assert.deepEqual(ieltsRdHw.match, { table: "ielts_reading_submissions", exerciseId: "gf-1" });
const ieltsSubs = {
  speaking: [],
  writing: [],
  listening: [{ user_id: "s1", exercise_id: "ex-01", correct_count: 8, total_questions: 10, estimated_band: "6.5", is_submitted: true, submitted_at: "2026-12-22T10:00:00Z" }],
  reading: [{ user_id: "s1", exercise_id: "gf-1", correct_count: 11, total_questions: 13, score_percent: 85, is_submitted: true, submitted_at: "2026-12-22T11:00:00Z" }]
};
assert.strictEqual(core.evaluateHomeworkStatus("s1", ieltsLsHw, {}, ieltsSubs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("s2", ieltsLsHw, {}, ieltsSubs).status, "missing");
assert.strictEqual(core.evaluateHomeworkStatus("s1", ieltsRdHw, {}, ieltsSubs).status, "done");
assert.strictEqual(core.evaluateHomeworkStatus("s2", ieltsRdHw, {}, ieltsSubs).status, "missing");

const ieltsLines = core.buildAnnouncementLines({
  class_code: "IELTS Foundation",
  session_date: "2026-12-22",
  learned_items: [],
  homework_items: [],
  absent_students: []
});
assert.strictEqual(ieltsLines[0].text, "LỚP IELTS FOUNDATION (Thứ 3, 22/12/2026)");

// 6b. IELTS student cleanup (hide testing, strip IELTS Basic prefix)
assert.strictEqual(core.stripIeltsPrefix("[IELTS Basic] Nguyễn Minh Anh"), "Nguyễn Minh Anh");
assert.strictEqual(core.stripIeltsPrefix("IELTS Basic - Trần Lan"), "Trần Lan");
assert.strictEqual(core.stripIeltsPrefix("IELTS Basic Lê Vy"), "Lê Vy");
assert.strictEqual(core.stripIeltsPrefix("Nguyễn An"), "Nguyễn An");
assert.strictEqual(core.isHiddenIeltsStudent("testing@gmail.com", "Testing"), true);
assert.strictEqual(core.isHiddenIeltsStudent("abc@gmail.com", "[IELTS Basic] Testing"), true);
assert.strictEqual(core.isHiddenIeltsStudent("abc@gmail.com", "[IELTS Basic] Nguyễn An"), false);

// 7. Per-class Google Meet links with host account (?authuser=...)
const expectedMeet = {
  CB221: ["https://meet.google.com/wkt-bahd-vef", "mtung0208@gmail.com"],
  ONB106: ["https://meet.google.com/waj-unvh-hog", "anhnguriverct@gmail.com"],
  ONB105: ["https://meet.google.com/qoo-gtus-hxg", "anhnguriverct@gmail.com"],
  ONB204: ["https://meet.google.com/zde-caug-gxb", "anhnguriverct@gmail.com"],
  "IELTS Foundation": ["https://meet.google.com/rnx-gvnb-mxd", "mtung0208@gmail.com"]
};
Object.entries(expectedMeet).forEach(([cls, [baseUrl, host]]) => {
  const link = core.getClassMeetLink(cls);
  assert.ok(link, `Expected Meet link for ${cls}`);
  assert.strictEqual(link.baseUrl, baseUrl);
  assert.strictEqual(link.host, host);
  assert.strictEqual(link.url, `${baseUrl}?authuser=${encodeURIComponent(host)}`);
});
assert.strictEqual(core.getClassMeetLink("UNKNOWN_CLASS"), null);

console.log("ALL SELF-CHECKS PASSED!");
