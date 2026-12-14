"use strict";
const el = (id) => document.getElementById(id);
const form = el("task-form");
const localOrigin = "http://127.0.0.1:8767";
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});
const states = {pending: "等待 Gmail 提醒", sending: "发送结果确认中", sent: "Gmail 已发送", failed: "未确认发送，可改期重试"};
let tasks = [];
let view = "open";
let edit;
let draftId = crypto.randomUUID();
let working = false;
let requestNumber = 0;
let gmailConfigured = false;

function dateInput(seconds) {
  return new Date((seconds + 8 * 3600) * 1000).toISOString().slice(0, 16);
}
function resetForm() {
  edit = undefined;
  draftId = crypto.randomUUID();
  form.reset();
  el("due").value = dateInput(Math.ceil(Date.now() / 1800000) * 1800);
  el("cancel").hidden = true;
  el("form-title").textContent = "新建任务";
  el("save").textContent = "添加任务";
}
function editTask(task) {
  edit = {id: task.id, revision: task.revision};
  el("task-title").value = task.title;
  el("due").value = dateInput(task.due);
  el("remind").checked = Boolean(task.remind);
  el("cancel").hidden = false;
  el("form-title").textContent = "编辑任务";
  el("save").textContent = "保存修改";
  el("task-title").focus();
}
function button(label, click, disabled) {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "secondary";
  item.textContent = label;
  item.disabled = disabled;
  item.addEventListener("click", click);
  return item;
}
function render() {
  const unfinished = tasks.filter((task) => !task.done);
  el("summary").textContent = unfinished.length + " 项待办 · " + unfinished.filter((task) => task.due * 1000 <= Date.now()).length + " 项已到期";
  const list = tasks.filter((task) => Boolean(task.done) === (view === "done"));
  el("tasks").replaceChildren(...list.map((task) => {
    const row = document.createElement("li");
    const description = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = task.title;
    const meta = document.createElement("p");
    meta.className = "task-meta";
    let status = task.remind ? states[task.delivery] : "仅记录";
    if (task.delivery === "pending" && task.remind && !gmailConfigured) status = "Gmail 提醒待启用";
    if (task.done && task.delivery === "pending") status = "已完成";
    meta.textContent = dateFormat.format(task.due * 1000) + " · " + status;
    description.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "task-buttons";
    const disabled = working || task.delivery === "sending";
    if (!task.done) {
      actions.append(button("完成", () => mutate({action: "complete", id: task.id, revision: task.revision}), disabled));
      actions.append(button("编辑", () => editTask(task), disabled));
    }
    actions.append(button("删除", () => {
      if (window.confirm("删除「" + task.title + "」？")) mutate({action: "delete", id: task.id, revision: task.revision});
    }, disabled));
    row.append(description, actions);
    return row;
  }));
  el("empty").textContent = list.length ? "" : view === "done" ? "还没有已完成的任务。" : "待办列表是空的。";
  for (const button of el("views").querySelectorAll("button")) button.setAttribute("aria-pressed", button.dataset.view === view);
}
async function refresh() {
  const sequence = ++requestNumber;
  const response = await fetch("/api/planner", {cache: "no-store", signal: AbortSignal.timeout(4500)});
  if (!response.ok) throw new Error("无法读取任务，请检查本机服务。");
  const result = await response.json();
  if (sequence !== requestNumber) return;
  tasks = result.tasks;
  gmailConfigured = result.gmailConfigured === true;
  el("mail-hint").textContent = gmailConfigured
    ? "每小时检查到期任务，通过 Gmail 发给自己。关闭网页后仍可检查，电脑需要在线并连接 Codex。"
    : "定时发信尚未启用。可以先保存任务和提醒意愿。";
  render();
  el("save").disabled = working;
}
async function mutate(data) {
  if (working) return;
  working = true;
  el("save").disabled = true;
  render();
  try {
    const response = await fetch("/api/planner", {
      method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "操作失败。");
    if (["add", "edit"].includes(data.action) || edit?.id === data.id) resetForm();
    el("message").textContent = "已保存。";
  } catch (error) {
    el("message").textContent = error.message;
  } finally {
    working = false;
    await refresh().catch(showError);
  }
}
function showError(error) {
  el("summary").textContent = "本机任务服务暂时无法连接。";
  el("message").textContent = "请在「网站」项目文件夹中双击 open-desktop-index.cmd，随后刷新此页。";
  el("save").disabled = true;
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const due = Date.parse(el("due").value + ":00+08:00") / 1000;
  mutate({action: edit ? "edit" : "add", id: edit?.id ?? draftId, revision: edit?.revision,
    title: el("task-title").value.trim(), due, remind: el("remind").checked});
});
el("cancel").addEventListener("click", resetForm);
el("views").addEventListener("click", (event) => {
  if (event.target.dataset.view) { view = event.target.dataset.view; render(); }
});
resetForm();
if (location.origin === localOrigin) {
  refresh().catch(showError);
  window.addEventListener("focus", () => refresh().catch(showError));
  setInterval(() => { if (!document.hidden) refresh().catch(showError); }, 30000);
} else {
  const link = document.createElement("a");
  link.href = localOrigin + "/planner";
  link.textContent = "打开本机时间管理";
  el("summary").replaceChildren(link);
}
