"use strict";

const cacheName = "desktop-index-shell-v7";
const root = new URL("./", self.location.href);
const assets = ["", "style.css", "app.js", "app.webmanifest", "icon-192.png", "icon-512.png",
  "files.html", "study.js", "study.css", "planner.html", "planner.js", "planner.css"]
  .map((name) => new URL(name, root).href);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map((url) => new Request(url, {cache: "reload"})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("desktop-index-shell-") && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== root.origin) return;
  url.search = "";
  if (url.pathname === "/planner") url.pathname = "/planner.html";
  if (url.pathname === "/index.html") url.pathname = "/";
  if (!assets.includes(url.href)) return;
  event.respondWith(fetch(request, {cache: "no-cache"}).catch(async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(url.href)) ?? Response.error();
  }));
});
