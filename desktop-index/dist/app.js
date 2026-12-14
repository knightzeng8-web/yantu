"use strict";

const byId = (id) => document.getElementById(id);
const filters = [
  ["all", "全部"], ["document", "文档"], ["image", "图片"], ["media", "音视频"],
  ["archive", "压缩包"], ["code", "代码"], ["shortcut", "快捷方式"], ["other", "其他"]
];
const extensions = new Map([
  ["document", "txt md pdf doc docx wps xls xlsx et csv ppt pptx dps rtf odt epub"],
  ["image", "png jpg jpeg webp gif bmp ico tiff tif svg heic avif"],
  ["media", "mp4 mkv webm mov avi m4v mp3 wav flac m4a ogg aac wma"],
  ["archive", "zip rar 7z tar gz bz2 xz tgz iso"],
  ["code", "py js mjs jsx ts tsx css html htm json jsonl xml yaml yml cpp c h hpp rs go java cs sql ps1 sh ipynb"],
  ["shortcut", "lnk url website"]
].flatMap(([type, list]) => list.split(" ").map((extension) => [extension, type])));
const textExtensions = new Set("txt md csv json jsonl xml yaml yml js mjs jsx ts tsx css html htm py c cpp h hpp rs go java cs sql ps1 sh log ini url website".split(" "));
const imageExtensions = new Set("png jpg jpeg webp gif avif bmp".split(" "));
const nameOrder = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
const dateFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" });
const numberFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const pageSize = 35;
const sources = new Map();
const importedFiles = new Map();
const filterButtons = new Map();
let db;
let selection = "";
let category = "all";
let page = 0;
let filteredCount = 0;
let busy = true;
let importDestination = "";
let installEvent;
let detailVersion = 0;
let openFile;
let previewUrl;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("desktop-index", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("folders", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database blocked"));
  });
}

function readSources() {
  return new Promise((resolve, reject) => {
    const request = db.transaction("folders").objectStore("folders").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function writeSource(operation, value) {
  return new Promise((resolve, reject) => {
    if (!db) { reject(new Error("Storage unavailable")); return; }
    const transaction = db.transaction("folders", "readwrite");
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore("folders")[operation](value);
  });
}

function report(message) {
  byId("status").textContent = message;
}

async function runOperation(action, onError) {
  if (busy) return;
  busy = true;
  setBusyState();
  try {
    await action();
  } catch (error) {
    if (error.name !== "AbortError") report(onError);
    else if (byId("status").textContent.startsWith("正在")) report("");
  } finally {
    busy = false;
    render();
  }
}

function setBusyState() {
  for (const id of ["add-folder", "empty-add", "import-folder", "refresh-folder", "remove-folder"]) {
    byId(id).disabled = busy;
  }
}

function metadata(file, path) {
  const dot = file.name.lastIndexOf(".");
  const extension = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  return {
    name: file.name,
    path,
    extension,
    category: extensions.get(extension) ?? "other",
    size: file.size,
    modified: file.lastModified
  };
}

async function scan(handle) {
  const records = [];
  let skipped = 0;
  let progressAt = 0;
  async function walk(directory, prefix) {
    for await (const entry of directory.values()) {
      const path = prefix + entry.name;
      try {
        if (entry.kind === "directory") {
          await walk(entry, path + "/");
        } else {
          records.push(metadata(await entry.getFile(), path));
        }
      } catch (error) {
        if (!["NotFoundError", "NotAllowedError", "NotReadableError", "SecurityError"].includes(error.name)) throw error;
        skipped += 1;
      }
      if (records.length - progressAt >= 100) {
        progressAt = records.length;
        report("正在扫描，已找到 " + progressAt + " 个文件…");
      }
    }
  }
  report("正在扫描 " + handle.name + "…");
  await walk(handle, "");
  return { records, skipped };
}

async function recordSource(source, skipped = 0) {
  let saved = true;
  try {
    await writeSource("put", source);
  } catch {
    saved = false;
  }
  sources.set(source.id, source);
  selection = source.id;
  page = 0;
  category = "all";
  byId("query").value = "";
  const messages = ["已索引 " + source.records.length + " 个文件。"];
  if (skipped) messages.push(skipped + " 个文件或子文件夹无法读取。");
  if (!saved) messages.push("索引保留在当前页面，浏览器未能保存。");
  report(messages.join(""));
}

function requestImport(id = "") {
  importDestination = id;
  const picker = byId("directory-input");
  picker.value = "";
  picker.click();
}

function addFolder() {
  if (busy) return;
  if (!window.showDirectoryPicker) { requestImport(); return; }
  runOperation(async () => {
    const handle = await window.showDirectoryPicker({ id: "desktop-index", startIn: "desktop", mode: "read" });
    let existing;
    for (const source of sources.values()) {
      if (source.handle && await source.handle.isSameEntry(handle)) {
        existing = source;
        break;
      }
    }
    const { records, skipped } = await scan(handle);
    await recordSource({ id: existing?.id ?? crypto.randomUUID(), name: handle.name, handle, records }, skipped);
  }, "无法读取此文件夹。试试选择桌面的子文件夹，或通过文件选择器导入。");
}

byId("directory-input").addEventListener("change", (event) => {
  const files = [...event.target.files];
  const destination = importDestination;
  importDestination = "";
  if (!files.length) return;
  runOperation(async () => {
    const name = files[0].webkitRelativePath.split("/")[0];
    const existing = sources.get(destination);
    if (!name || (existing && existing.name !== name)) {
      report("请选择原来导入的文件夹。");
      return;
    }
    const fileMap = new Map();
    const records = files.map((file) => {
      const path = file.webkitRelativePath.slice(name.length + 1);
      fileMap.set(path, file);
      return metadata(file, path);
    });
    const id = existing?.id ?? crypto.randomUUID();
    importedFiles.set(id, fileMap);
    await recordSource({ id, name, records });
  }, "无法导入此文件夹。");
});

function refreshFolder() {
  if (busy) return;
  const source = sources.get(selection);
  if (!source) return;
  if (!source.handle) { requestImport(source.id); return; }
  runOperation(async () => {
    const permission = await source.handle.requestPermission({ mode: "read" });
    if (permission !== "granted") { report("请允许读取该文件夹后重新扫描。"); return; }
    const { records, skipped } = await scan(source.handle);
    await recordSource({ ...source, records }, skipped);
  }, "无法重新扫描。文件夹可能已移动，或浏览器需要重新授权。");
}

function removeFolder() {
  const source = sources.get(selection);
  if (busy || !source) return;
  if (!window.confirm("移除「" + source.name + "」的索引？原文件会保留。")) return;
  runOperation(async () => {
    if (db) await writeSource("delete", source.id);
    sources.delete(source.id);
    importedFiles.delete(source.id);
    selection = "";
    page = 0;
    report("已移除文件夹索引。");
  }, "无法移除文件夹索引。");
}

function selectFolder(id) {
  selection = id;
  page = 0;
  render();
}

function renderSources() {
  const selectedAll = !selection;
  const all = byId("all-folders");
  all.classList.toggle("active", selectedAll);
  all.setAttribute("aria-pressed", selectedAll);
  byId("total-count").textContent = [...sources.values()].reduce((count, source) => count + source.records.length, 0);
  const buttons = [...sources.values()].map((source) => {
    const button = element("button", "source");
    button.type = "button";
    button.dataset.source = source.id;
    button.title = source.name;
    button.classList.toggle("active", selection === source.id);
    button.setAttribute("aria-pressed", selection === source.id);
    button.append(element("span", "folder-symbol"), element("span", "", source.name), element("span", "count", source.records.length));
    button.addEventListener("click", () => selectFolder(source.id));
    return button;
  });
  const list = byId("folder-list");
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.source : "";
  list.replaceChildren(...buttons);
  if (focused) buttons.find((button) => button.dataset.source === focused)?.focus();
}

function sizeLabel(bytes) {
  let amount = bytes;
  let index = 0;
  const units = ["B", "KB", "MB", "GB", "TB"];
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index += 1; }
  return numberFormat.format(amount) + " " + units[index];
}

function fullPath(source, record) {
  return source.name + "/" + record.path;
}

function renderRow(source, record) {
  const row = element("tr");
  const filename = element("td");
  const button = element("button", "file-name");
  button.type = "button";
  button.append(element("span", "extension", record.extension.toUpperCase() || "文件"), element("span", "", record.name));
  button.firstElementChild.setAttribute("aria-hidden", "true");
  button.addEventListener("click", () => showDetails(source, record));
  filename.append(button);
  const path = fullPath(source, record).split("/").slice(0, -1).join("/");
  const pathCell = element("td", "", path);
  pathCell.title = path;
  row.append(filename, pathCell, element("td", "", dateFormat.format(record.modified)), element("td", "", sizeLabel(record.size)));
  return row;
}

function listFiles() {
  const query = byId("query").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const selectedFolders = selection ? [sources.get(selection)].filter(Boolean) : [...sources.values()];
  const entries = [];
  for (const source of selectedFolders) {
    for (const record of source.records) {
      if (category !== "all" && record.category !== category) continue;
      if (query.length && !query.every((part) => fullPath(source, record).toLowerCase().includes(part))) continue;
      entries.push({ source, record });
    }
  }
  const order = byId("sort").value;
  entries.sort((left, right) => {
    const a = left.record;
    const b = right.record;
    const priority = order === "recent" ? b.modified - a.modified : order === "size" ? b.size - a.size : 0;
    return priority || nameOrder.compare(a.name, b.name);
  });
  return entries;
}

function render() {
  renderSources();
  setBusyState();
  for (const [id, button] of filterButtons) button.setAttribute("aria-pressed", id === category);
  const source = sources.get(selection);
  byId("listing-title").textContent = source?.name ?? "全部文件夹";
  byId("folder-actions").hidden = !source || source.mail;
  const results = listFiles();
  filteredCount = results.length;
  byId("result-count").textContent = filteredCount + " 个文件";
  byId("empty").hidden = filteredCount > 0;
  byId("table-wrap").hidden = filteredCount === 0;
  const noFolders = sources.size === 0;
  byId("empty-title").textContent = noFolders ? "添加一个文件夹" : "没有找到文件";
  byId("empty-copy").textContent = noFolders
    ? "选择「桌面」或一个子文件夹，建立文件名和路径的索引。"
    : "试试清除搜索词、切换文件类型，或重新扫描文件夹。";
  byId("empty-add").hidden = !noFolders;
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  page = Math.min(page, totalPages - 1);
  byId("pagination").hidden = totalPages <= 1;
  byId("page-number").textContent = (page + 1) + " / " + totalPages;
  byId("previous").disabled = page === 0;
  byId("next").disabled = page >= totalPages - 1;
  byId("files").replaceChildren(...results.slice(page * pageSize, (page + 1) * pageSize).map(({ source, record }) => renderRow(source, record)));
}

async function getIndexedFile(source, record) {
  if (source.mail) {
    const response = await fetch("/api/mail-files/" + record.fileId, {headers: {"X-Yantu-File": "1"}});
    if (!response.ok) throw new Error("邮件文件不可用");
    return new File([await response.blob()], record.name, {type: record.mime});
  }
  if (!source.handle) {
    const imported = importedFiles.get(source.id)?.get(record.path);
    if (!imported) throw new Error("Import needed");
    return imported;
  }
  const permission = await source.handle.requestPermission({ mode: "read" });
  if (permission !== "granted") throw new Error("Read permission denied");
  const parts = record.path.split("/");
  const name = parts.pop();
  let current = source.handle;
  for (const part of parts) current = await current.getDirectoryHandle(part);
  return (await current.getFileHandle(name)).getFile();
}

function clearPreview() {
  byId("preview").replaceChildren();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = "";
  const link = byId("shortcut-link");
  link.hidden = true;
  link.removeAttribute("href");
}

function showDetails(source, record) {
  detailVersion += 1;
  openFile = { source, record };
  clearPreview();
  byId("detail-status").textContent = "";
  byId("detail-name").textContent = record.name;
  byId("detail-path").textContent = fullPath(source, record);
  byId("detail-meta").textContent = sizeLabel(record.size) + " · 修改于 " + dateFormat.format(record.modified);
  const canPreview = imageExtensions.has(record.extension) || textExtensions.has(record.extension);
  byId("preview-file").hidden = !canPreview;
  if (record.extension === "lnk") {
    byId("detail-status").textContent = "请在 Windows 资源管理器中打开此快捷方式。";
  } else if (!source.mail && !source.handle && !importedFiles.has(source.id)) {
    byId("detail-status").textContent = "此文件夹的索引已保存。重新导入该文件夹后可读取文件。";
  }
  byId("file-dialog").showModal();
}

function decodeText(buffer) {
  const bytes = new Uint8Array(buffer);
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}

function shortcutUrl(text) {
  const match = text.match(/^URL\s*=\s*(.+)$/im);
  if (!match) return "";
  try {
    const url = new URL(match[1].trim());
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

async function handleFile(action) {
  if (!openFile) return;
  const { source, record } = openFile;
  const version = ++detailVersion;
  const status = byId("detail-status");
  try {
    const file = await getIndexedFile(source, record);
    if (version !== detailVersion) return;
    status.textContent = "";
    if (action === "download") {
      const url = URL.createObjectURL(file);
      const link = element("a");
      link.href = url;
      link.download = record.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      return;
    }
    clearPreview();
    if (imageExtensions.has(record.extension)) {
      if (file.size > 25 * 1024 * 1024) { status.textContent = "图片超过 25 MB，可下载副本查看。"; return; }
      const image = element("img");
      previewUrl = URL.createObjectURL(file);
      image.alt = record.name;
      image.src = previewUrl;
      byId("preview").append(image);
      return;
    }
    const limit = 64 * 1024;
    const content = decodeText(await file.slice(0, limit).arrayBuffer());
    if (version !== detailVersion) return;
    const url = ["url", "website"].includes(record.extension) ? shortcutUrl(content) : "";
    if (url) {
      const link = byId("shortcut-link");
      link.href = url;
      link.hidden = false;
    }
    if (file.size > limit) status.textContent = "显示前 64 KB。";
    byId("preview").append(element("pre", "", content));
  } catch {
    if (version !== detailVersion) return;
    status.textContent = source.mail ? "请检查本机服务和已保存的邮件文件。" :
      source.handle ? "无法读取。请重新授权或扫描文件夹。" : "请重新导入此文件夹后再读取。";
  }
}

for (const [id, label] of filters) {
  const button = element("button", "filter", label);
  button.type = "button";
  button.addEventListener("click", () => { category = id; page = 0; render(); });
  byId("filters").append(button);
  filterButtons.set(id, button);
}
byId("all-folders").addEventListener("click", () => selectFolder(""));
byId("add-folder").addEventListener("click", addFolder);
byId("empty-add").addEventListener("click", addFolder);
byId("import-folder").addEventListener("click", () => requestImport());
byId("refresh-folder").addEventListener("click", refreshFolder);
byId("remove-folder").addEventListener("click", removeFolder);
byId("query").addEventListener("input", () => { page = 0; render(); });
byId("sort").addEventListener("change", () => { page = 0; render(); });
byId("previous").addEventListener("click", () => { if (page > 0) { page -= 1; render(); } });
byId("next").addEventListener("click", () => { if ((page + 1) * pageSize < filteredCount) { page += 1; render(); } });
byId("preview-file").addEventListener("click", () => handleFile("preview"));
byId("save-file").addEventListener("click", () => handleFile("download"));
byId("file-dialog").addEventListener("close", () => { detailVersion += 1; openFile = undefined; clearPreview(); });
byId("copy-path").addEventListener("click", async () => {
  if (!openFile) return;
  const version = detailVersion;
  const path = fullPath(openFile.source, openFile.record);
  let message = "已复制相对路径。";
  try { await navigator.clipboard.writeText(path); }
  catch { message = "无法自动复制。可选中上方路径手动复制。"; }
  if (version === detailVersion) byId("detail-status").textContent = message;
});

window.addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); installEvent = event; });
window.addEventListener("appinstalled", () => { byId("install").hidden = true; byId("install-help").hidden = true; });
byId("install").hidden = window.matchMedia("(display-mode: standalone)").matches;
byId("install").addEventListener("click", async () => {
  if (installEvent) {
    const prompt = installEvent;
    installEvent = undefined;
    try { await prompt.prompt(); return; } catch { /* Show browser instructions. */ }
  }
  const help = byId("install-help");
  help.hidden = !help.hidden;
  byId("install").setAttribute("aria-expanded", !help.hidden);
});

async function refreshMail() {
  if (location.hostname !== "127.0.0.1") return;
  try {
    const response = await fetch("/api/files", {cache: "no-store"});
    if (!response.ok) throw new Error();
    const {files} = await response.json();
    const records = files.filter(file => ["gmail", "upload+gmail"].includes(file.source)).map(file => {
      const item = metadata({name: file.name, size: file.bytes, lastModified: file.added_at * 1000}, file.name);
      return {...item, fileId: file.id, mime: file.mime || "application/octet-stream"};
    });
    if (records.length || selection === "mail") {
      sources.set("mail", {id: "mail", name: "邮件收件箱", mail: true, records});
    } else {
      sources.delete("mail");
    }
    render();
  } catch {
    report("暂时无法更新邮件收件箱，请检查本机服务。");
  }
}

async function init() {
  render();
  try {
    db = await openDatabase();
    for (const source of await readSources()) sources.set(source.id, source);
  } catch {
    report("浏览器无法读取本地索引。此次仍可扫描文件夹。");
  } finally {
    busy = false;
    render();
    await refreshMail();
    window.addEventListener("focus", refreshMail);
  }
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
init();
