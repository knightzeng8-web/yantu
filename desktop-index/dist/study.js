"use strict";
const $ = id => document.getElementById(id);
const topics = ["英语", "数学", "408", "课外技能"];
const blocks = [
  {name:"上午", start:"08:00", end:"12:00", hint:"数学、英语"},
  {name:"下午", start:"13:30", end:"18:00", hint:"408 专业基础"},
  {name:"晚上", start:"19:00", end:"23:00", hint:"复习当天数学"}
];
const prefix = "yantu.v1.";
const dayMs = 86400000;
const estimatedDate = "2027-12-18";
const beijingNow = () => new Date(Date.now() + 8 * 3600000).toISOString();
const read = key => JSON.parse(localStorage.getItem(prefix + key));
const dateKey = date => date.toISOString().slice(0,10);
const beijingDay = () => beijingNow().slice(0, 10);
const utcDate = key => new Date(key + "T00:00:00Z");
const offset = (key, days) => dateKey(new Date(+utcDate(key) + days * dayMs));
const weekStart = key => offset(key, -((utcDate(key).getUTCDay() + 6) % 7));
function monthEnd(key) {
  const date = utcDate(key);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return dateKey(date);
}
function nextDue(kind, key) {
  return kind === "week" ? offset(weekStart(key), 6) : monthEnd(key);
}
function periodStart(kind, key) {
  return kind === "week" ? weekStart(key) : key.slice(0, 8) + "01";
}
function node(tag, value, className) {
  const item = document.createElement(tag);
  if (value !== undefined) item.textContent = value;
  if (className) item.className = className;
  return item;
}
function button(text, action, kind = "text-button") {
  const item = node("button", text, kind);
  item.type = "button";
  item.addEventListener("click", action);
  return item;
}
function announce(message) {
  $("message").textContent = message;
  clearTimeout(announce.timer);
  announce.timer = setTimeout(() => { $("message").textContent = ""; }, 4500);
}
let filter = "全部";
let selectedReview;
let activeNote, activePlan, activeTarget;
let lastDay = beijingDay();
let visibleToday;
function allNotes() {
  const notes = [];
  for (let n = 0; n < localStorage.length; n++) {
    const key = localStorage.key(n);
    if (key?.startsWith(prefix + "note.")) notes.push(JSON.parse(localStorage.getItem(key)));
  }
  return notes.sort((a,b) => b.date.localeCompare(a.date) || b.created - a.created);
}
async function change(key, previous, value, dialog) {
  const perform = () => {
    if (JSON.stringify(read(key)) !== JSON.stringify(previous)) throw new Error("这条内容已在其他窗口更新，请重新打开后编辑。");
    if (value === null) localStorage.removeItem(prefix + key);
    else localStorage.setItem(prefix + key, JSON.stringify(value));
  };
  try {
    if (navigator.locks) await navigator.locks.request(prefix + key, perform);
    else perform();
  } catch (error) {
    if (error.name === "Error") window.alert(error.message);
    else window.alert("未能保存，请检查浏览器的存储权限或剩余空间。");
    return;
  }
  if (dialog?.open) dialog.close();
  render();
  announce(value === null ? "已移除。" : "已保存。");
}
function drawExam() {
  const target = read("target") || estimatedDate;
  const days = Math.round((utcDate(target) - utcDate(beijingDay())) / dayMs);
  $("countdown").textContent = days > 0 ? days : days === 0 ? "今天" : "已到期";
  $("day-unit").hidden = days <= 0;
  $("target-label").textContent = target.replaceAll("-", ".") + (read("target") ? " · 自定日期" : " · 预估日期");
}
function plansFor(date) {
  return blocks.map((block, index) => {
    const key = "plan." + date + "." + index;
    const saved = read(key);
    return {...block, ...saved, key, saved};
  });
}
function openPlan(plan, date) {
  const {key, saved, name, start, end, hint} = plan;
  activePlan = {key, saved};
  $("plan-title").textContent = date + " · " + name + "计划";
  $("start").value = start;
  $("end").value = end;
  $("end").setCustomValidity("");
  $("plan-text").value = plan.text || "";
  $("plan-text").placeholder = hint;
  $("plan-dialog").showModal();
  $("plan-text").focus();
}
function drawPlans() {
  const date = $("plan-date").value;
  const today = beijingDay();
  $("today-plan").disabled = date === today;
  $("slots").replaceChildren(...plansFor(date).map(plan => {
    const {key, saved, name, start, end, text, done, hint} = plan;
    const card = node("article", undefined, "slot");
    card.dataset.done = String(Boolean(done));
    const head = node("div", undefined, "slot-head");
    head.append(node("strong", name), node("time", start + "–" + end));
    if (done) head.append(node("span", "已完成", "slot-status"));
    card.append(head, node("p", text || hint, text ? "" : "hint"));
    const actions = node("div", undefined, "slot-actions");
    actions.append(button(text ? "编辑" : "填写计划", () => openPlan(plan, date)));
    if (text && date <= today) {
      actions.append(button(done ? "恢复待办" : "标记完成", () =>
        change(key, saved, {...saved, done: !done}), "secondary"));
    }
    card.append(actions);
    return card;
  }));
}
function setPlanDay(date) {
  $("plan-date").value = date;
  drawPlans();
}
function drawDaily(notes) {
  const now = beijingNow();
  const day = now.slice(0, 10);
  const time = now.slice(11, 16);
  const plans = plansFor(day).sort((a, b) => a.start.localeCompare(b.start));
  const todayCount = notes.filter(note => note.date === day).length;
  const scheduled = plans.filter(plan => plan.text);
  const pending = scheduled.filter(plan => !plan.done);
  const due = pending.filter(plan => plan.end <= time);
  const progress = [
    scheduled.length ? "已完成 " + (scheduled.length - pending.length) + "/" + scheduled.length + " 个时段" : "还未填写今天的计划",
    todayCount + " 条进度记录"
  ];
  if (due.length) progress.push(due.length + " 个时段待收尾");
  $("daily-progress").textContent = progress.join(" · ");

  const inProgress = pending.find(plan => plan.start <= time && time < plan.end);
  const upcoming = pending.find(plan => plan.start > time);
  const plan = inProgress || upcoming || due[0];
  const next = $("daily-next");
  if (plan) {
    const label = inProgress ? "现在 " : upcoming ? "接下来 " : "待收尾 ";
    const detail = node("div");
    detail.append(node("strong", label + plan.name + " " + plan.start + "–" + plan.end), node("p", plan.text, "daily-plan-text"));
    next.replaceChildren(detail, button("查看计划", () => openPlan(plan, day), "secondary"));
  } else if (scheduled.length) {
    next.replaceChildren(node("strong", "已完成今天填写的计划"), button("记录进度", () => openNote(), "secondary"));
  } else {
    const slot = plans.find(plan => plan.start <= time && time < plan.end) || plans.find(plan => plan.start > time) || plans.at(-1);
    next.replaceChildren(node("strong", "安排" + slot.name + "计划"), button("填写计划", () => openPlan(slot, day), "secondary"));
  }

  const recent = $("recent-note");
  const lastNote = notes.find(note => note.date <= day);
  recent.hidden = !lastNote;
  if (!lastNote) return;
  const title = [lastNote.subject, lastNote.exercise || lastNote.skill].filter(Boolean).join(" · ");
  recent.replaceChildren(node("p", "上次记录 " + title + " · " + lastNote.date),
    button("继续记", () => openNote(null, lastNote)));
}
function reviewDates(kind) {
  const today = beijingDay();
  const first = read("first-day") || today;
  const done = read("review." + kind);
  const next = nextDue(kind, done ? offset(done, 1) : first);
  if (next > today) return {due:next, ready:false, done};
  // Surface the most recent due period on return after a long absence.
  const end = nextDue(kind, today);
  const recent = end === today ? today : offset(periodStart(kind, today), -1);
  return {due:recent, ready:true, done};
}
function drawReviews() {
  $("reviews").replaceChildren(...["week","month"].map(kind => {
    const {due, ready, done} = reviewDates(kind);
    const row = node("div", undefined, "review-row");
    const desc = node("div");
    const name = kind === "week" ? "每周复习" : "月末复盘";
    desc.append(node("strong",name), node("p", (kind === "week" ? "每周日" : "每月最后一天") + " · " + due + (ready ? " 待复习" : " 下次提醒")));
    row.append(desc, button(ready ? "开始复盘" : "查看记录", () =>
      selectRange(kind, due), ready ? "secondary" : "text-button"));
    return row;
  }));
}
function selectRange(kind, end) {
  const start = periodStart(kind, end);
  selectedReview = {kind, start, end};
  let opt = $("period").querySelector('[value="review"]');
  if (!opt) { opt = new Option("", "review"); $("period").add(opt); }
  opt.textContent = start + " 至 " + end;
  $("period").value = "review";
  filter = "全部";
  $("note-search").value = "";
  drawNotes();
  $("history-title").focus({preventScroll:true});
  $("history").scrollIntoView({block:"start"});
}
function updateFields() {
  const subject = $("subject").value;
  const english = subject === "英语";
  $("english-fields").hidden = !english;
  for (const id of ["exercise","total","correct"]) $(id).disabled = !english;
  $("exercise").required = $("total").required = english;
  $("exercise").setCustomValidity("");
  $("skill-field").hidden = subject !== "课外技能";
  $("skill").disabled = subject !== "课外技能";
  $("note").required = !english;
  $("note").setCustomValidity("");
  $("note-caption").textContent = english ? "错因或备注（选填）" : "进度笔记";
  $("note").placeholder = {英语:"哪一题做错了？下次怎么判断？", 数学:"学到哪一章，完成了哪些题，哪里需要重做？", "408":"记录科目、章节，以及下一次从哪里继续。",课外技能:"今天练了什么？下次从哪一步继续？"}[subject];
  updateRate();
}
const rate = (right,total) => (Math.round(right * 1000 / total) / 10) + "%";
function updateRate() {
  const total = $("total").valueAsNumber, right = $("correct").valueAsNumber;
  $("correct").max = Number.isFinite(total) ? total : 99999;
  $("rate").textContent = total > 0 && right >= 0 && right <= total ? "正确率 " + rate(right,total) : "主观题可留空答对题数，仍计入练习量。";
}
function openNote(note, previous) {
  activeNote = {key:"note." + (note?.id || crypto.randomUUID()), saved:note || null};
  $("note-title").textContent = note ? "编辑进度记录" : "记一笔";
  $("subject").value = note?.subject || previous?.subject || (filter === "全部" ? "英语" : filter);
  $("note-date").value = note?.date || beijingDay();
  $("exercise").value = note?.exercise || previous?.exercise || "";
  $("total").value = note?.total ?? "";
  $("correct").value = note?.right ?? "";
  $("skill").value = note?.skill || previous?.skill || "";
  $("note").value = note?.text || "";
  $("skill-names").replaceChildren(...[...new Set(allNotes().map(n=>n.skill).filter(Boolean))].map(s=>new Option(s,s)));
  updateFields();
  $("note-dialog").showModal();
  const firstField = $("subject").value === "英语" ? ($("exercise").value ? "total" : "exercise")
    : $("subject").value === "课外技能" && !$("skill").value ? "skill" : "note";
  $(firstField).focus();
}
function englishTotals(notes) {
  const groups = new Map();
  for (const n of notes) {
    if (n.subject !== "英语" || !n.exercise || !(n.total > 0)) continue;
    const g = groups.get(n.exercise) || {total:0, graded:0, right:0};
    g.total += n.total;
    if (Number.isInteger(n.right) && n.right >= 0 && n.right <= n.total) {
      g.graded += n.total;
      g.right += n.right;
    }
    groups.set(n.exercise,g);
  }
  return groups;
}
function inRange(note, range) {
  return note.date >= range.start && note.date <= range.end;
}
function drawReviewContext(notes, range) {
  const context = $("review-context");
  context.hidden = !range;
  if (!range) return;

  const {kind, start, end} = range;
  const title = kind === "week" ? "每周复习" : "月末复盘";
  const current = notes.filter(note => inRange(note, range));
  const previousEnd = offset(start, -1);
  const previousStart = periodStart(kind, previousEnd);
  const previous = notes.filter(note => note.date >= previousStart && note.date <= previousEnd);
  const pastScores = englishTotals(previous);
  const breakdown = topics.map(topic => [topic, current.filter(note => note.subject === topic).length])
    .filter(([, count]) => count).map(([topic, count]) => topic + " " + count + " 条");

  const head = node("div", undefined, "section-head");
  head.append(node("strong", title + " · " + start + " 至 " + end));
  const status = reviewDates(kind);
  if (status.ready && status.due === end) {
    head.append(button("标记已复盘", () => change("review." + kind, status.done, end), "secondary"));
  } else if (status.done && end <= status.done) {
    head.append(node("span", "已复盘", "slot-status"));
  }
  context.replaceChildren(head, node("p", breakdown.length ? breakdown.join(" · ") : "本期没有进度记录。"));
  const comparisons = [];
  for (const [type, currentScore] of englishTotals(current)) {
    const lastScore = pastScores.get(type);
    if (!currentScore.graded || !lastScore?.graded) continue;
    comparisons.push(node("li", type + " · 上期 " + rate(lastScore.right, lastScore.graded) +
      "（" + lastScore.right + "/" + lastScore.graded + "）→ 本期 " + rate(currentScore.right, currentScore.graded) +
      "（" + currentScore.right + "/" + currentScore.graded + "）"));
  }
  if (comparisons.length) {
    const list = node("ul");
    list.append(...comparisons);
    context.append(list);
  }
}
function drawNotes(journal = allNotes()) {
  for (const tab of $("subjects").children) tab.setAttribute("aria-pressed", String(filter === tab.textContent));
  const period = $("period").value;
  const today = beijingDay();
  const range = period === "review" ? selectedReview : period === "all" ? null : {start:periodStart(period,today), end:nextDue(period,today)};
  const search = $("note-search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const notes = journal.filter(n => {
    if ((filter !== "全部" && n.subject !== filter) || (range && !inRange(n, range))) return false;
    const content = [n.subject, n.exercise, n.skill, n.text, n.date].join(" ").toLowerCase();
    return search.every(term => content.includes(term));
  });
  drawReviewContext(journal, period === "review" ? range : null);
  $("stats").replaceChildren(...Array.from(englishTotals(notes), ([type, g]) => node("p", type + " · 共 " + g.total +
    " 题 · " + (g.graded ? "正确率 " + rate(g.right, g.graded) + "（" + g.right + "/" + g.graded + "）" : "未评分"))));
  $("entries").replaceChildren(...notes.map(n => {
    const entry = node("article", undefined,"entry");
    const top = node("div",undefined,"entry-top");
    top.append(node("strong", [n.subject,n.exercise || n.skill].filter(Boolean).join(" · ")), node("time", n.date));
    entry.append(top);
    if (n.subject === "英语") entry.append(node("p", n.total + " 题 · " + (n.right == null ? "未评分" : "答对 " + n.right + " 题 · 正确率 " + rate(n.right,n.total)), "record-meta"));
    if (n.text) entry.append(node("p", n.text,"record-body"));
    const actions = node("div",undefined,"entry-actions");
    actions.append(button("编辑",() => openNote(n)),button("删除",() => {
      if (window.confirm("删除这条进度记录？")) change("note." + n.id,n,null);
    }));
    entry.append(actions);
    return entry;
  }));
  if (!notes.length) $("entries").append(node("p", search.length ? "没有找到符合条件的记录。" : "这个范围还没有记录。","empty-list"));
}
let syncedJournal;
let journalQueue = Promise.resolve();
function syncJournal(journal) {
  if (location.hostname !== "127.0.0.1") return;
  const body = JSON.stringify(journal.slice(0, 500).map(note => ({
    date: note.date, subject: note.subject, exercise: note.exercise, skill: note.skill,
    total: note.total, right: note.right, text: (note.text || "").slice(0, 800)
  })));
  journalQueue = journalQueue.then(async () => {
    if (syncedJournal === body) return;
    const response = await fetch("/api/brief-journal", {
      method: "POST", headers: {"Content-Type": "application/json"}, body, keepalive: body.length < 15000
    });
    if (!response.ok) throw new Error();
    syncedJournal = body;
  }).catch(() => announce("简报同步失败，学习记录已保存在浏览器。"));
}
function render() {
  const journal = allNotes();
  syncJournal(journal);
  $("today").textContent = new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",year:"numeric",month:"long",day:"numeric",weekday:"long"}).format(new Date());
  drawDaily(journal);
  drawExam();
  drawReviews();
  drawPlans();
  drawNotes(journal);
}
$("plan-date").value = lastDay;
$("plan-date").onchange = () => setPlanDay($("plan-date").value || beijingDay());
$("previous-day").onclick = () => setPlanDay(offset($("plan-date").value || beijingDay(), -1));
$("next-day").onclick = () => setPlanDay(offset($("plan-date").value || beijingDay(), 1));
$("today-plan").onclick = () => {
  setPlanDay(beijingDay());
  $("plan-date").focus();
};
$("subjects").replaceChildren(...["全部", ...topics].map(name => button(name, () => {
  filter = name;
  drawNotes();
}, "filter")));
$("period").onchange = $("note-search").oninput = () => drawNotes();
$("new-note").onclick = () => openNote();
$("subject").replaceChildren(...topics.map(t => new Option(t,t)));
$("types").replaceChildren(...["阅读理解","完形填空","新题型","翻译","小作文","大作文","听力","段落匹配","选词填空","仔细阅读"].map(t => new Option(t,t)));
$("subject").onchange = updateFields;
$("total").oninput = $("correct").oninput = updateRate;
for (const id of ["exercise", "note"]) $(id).oninput = () => $(id).setCustomValidity("");
$("note-form").onsubmit = event => {
  event.preventDefault();
  const {key, saved} = activeNote;
  const subject = $("subject").value;
  const text = $("note").value.trim();
  const n = {id:key.slice(5),date:$("note-date").value,created:saved?.created || Date.now(),subject,text};
  if (subject === "英语") {
    n.exercise = $("exercise").value.trim();
    if (!n.exercise) {
      $("exercise").setCustomValidity("请输入题型。");
      $("exercise").reportValidity();
      return;
    }
    n.total = $("total").valueAsNumber;
    n.right = $("correct").value === "" ? null : $("correct").valueAsNumber;
  } else if (!text) {
    $("note").setCustomValidity("请输入进度笔记。");
    $("note").reportValidity();
    return;
  }
  if (subject === "课外技能") n.skill = $("skill").value.trim();
  change(key,saved,n,$("note-dialog"));
};
$("plan-form").onsubmit = event => {
  event.preventDefault();
  const start = $("start").value, end = $("end").value;
  if (end <= start) { $("end").setCustomValidity("结束时间须晚于开始时间。"); $("end").reportValidity(); return; }
  const text = $("plan-text").value.trim();
  const {key, saved} = activePlan;
  change(key, saved, {start, end, text, done:Boolean(text && saved?.done && saved.text === text)}, $("plan-dialog"));
};
$("start").oninput = $("end").oninput = () => $("end").setCustomValidity("");
$("change-target").onclick = () => {
  activeTarget = read("target");
  $("target").value = activeTarget || estimatedDate;
  $("date-dialog").showModal();
};
$("date-form").onsubmit = event => { event.preventDefault(); change("target", activeTarget, $("target").value, $("date-dialog")); };
$("estimate").onclick = () => change("target",activeTarget,null,$("date-dialog"));
for (const close of document.querySelectorAll(".close, [data-close]")) close.onclick = () => close.closest("dialog").close();
function onReturn() {
  const now = beijingDay();
  if (now !== lastDay && $("plan-date").value === lastDay) $("plan-date").value = now;
  lastDay = now;
  render();
}
try {
  if (!read("first-day")) localStorage.setItem(prefix + "first-day", JSON.stringify(lastDay));
  render();
  window.addEventListener("storage",onReturn);
  window.addEventListener("focus",onReturn);
  visibleToday = beijingNow().slice(0, 16);
  setInterval(() => {
    if (document.hidden) return;
    const minute = beijingNow().slice(0, 16);
    if (minute === visibleToday) return;
    visibleToday = minute;
    if (beijingDay() !== lastDay) onReturn();
    else if (!$("daily-next").contains(document.activeElement) && !$("recent-note").contains(document.activeElement)) drawDaily(allNotes());
  }, 15000);
} catch (error) {
  $("message").textContent = "无法读取学习记录，请检查当前浏览器是否允许本地存储。";
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

