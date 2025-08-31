document.addEventListener("DOMContentLoaded", () => {
  // ---- Elements (main)
  const modeSel = document.getElementById("modeSelect");
  const fileInput = document.getElementById("fileInput");
  const uploadBtn = document.getElementById("uploadBtn");
  const cancelBtn = document.getElementById("cancelBtn");
  const retryBtn = document.getElementById("retryBtn");
  const togglePollBtn = document.getElementById("togglePollBtn");

  const progressEl = document.getElementById("progress");
  const progTextEl = document.getElementById("progText");
  const elapsedEl = document.getElementById("elapsed");
  const etaEl = document.getElementById("eta");
  const speedEl = document.getElementById("speed");
  const logsEl = document.getElementById("logs");
  const logFilter = document.getElementById("logFilter");
  const historyBody = document.getElementById("historyBody");
  const redisPill = document.getElementById("redisPill");

  // modals and admin elements
  const modalOverlay = document.getElementById("modalOverlay");
  const modalTitle = document.getElementById("modalTitle");
  const modalMeta = document.getElementById("modalMeta");
  const modalLogs = document.getElementById("modalLogs");
  const modalFilter = document.getElementById("modalFilter");
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  const modalCopyBtn = document.getElementById("modalCopyBtn");
  const modalSpinner = document.getElementById("modalSpinner");

  const adminClearBtn = document.getElementById("adminClearBtn");
  const adminModal = document.getElementById("adminModal");
  const adminModalClose = document.getElementById("adminModalClose");
  const adminCancel = document.getElementById("adminCancel");
  const adminDoClear = document.getElementById("adminDoClear");
  const adminPassword = document.getElementById("adminPassword");
  const adminConfirm = document.getElementById("adminConfirm");
  const adminMode = document.getElementById("adminMode");
  const adminBackup = document.getElementById("adminBackup");
  const adminSpinner = document.getElementById("adminSpinner");
  const adminResult = document.getElementById("adminResult");

  const stages = Array.from(document.querySelectorAll("#stages .stage"));
  const stageOrder = ["upload","read","chunk","embed","store","done"];

  // ---- Chart setup
  const chartCtx = document.getElementById("uploadChart").getContext("2d");
  const chartData = { labels: [], datasets: [{ label:"Progress %", data: [], borderColor:"#22c55e", backgroundColor:"rgba(34,197,94,.15)", fill:true, tension:.2 }] };
  const uploadChart = new Chart(chartCtx, {
    type:"line", data: chartData, options:{
      animation:false, responsive:true, maintainAspectRatio:false, plugins:{ legend:{ display:false } },
      scales:{ x:{ title:{ display:true, text:"Time (s)" }, grid:{ color:"rgba(148,163,184,.1)"}}, y:{ min:0,max:100, title:{ display:true, text:"Progress %"}, grid:{ color:"rgba(148,163,184,.1)"}} }
    }
  });

  // ---- State
  let pollInterval = null;
  let polling = true;
  let startTs = null;
  let lastPercent = 0;
  let lastTickTs = null;
  let lastUploadMeta = null;
  let elapsedInterval = null;
  let historyItems = []; // metadata array
  let currentModalItem = null; // full item fetched when view clicked
  const allLogLines = [];

  // ---- Helper functions (render logs, set stage, progress etc.)
  function setStage(activeKey){
    stages.forEach(s=>{
      const key = s.dataset.stage;
      s.classList.remove("active","done","warn","err");
      if(key === activeKey) s.classList.add("active");
      const idx = stageOrder.indexOf(key);
      const activeIdx = stageOrder.indexOf(activeKey);
      if(idx >= 0 && idx < activeIdx) s.classList.add("done");
    });
    progressEl.classList.remove("stage-upload","stage-process","stage-embed","stage-store","stage-done");
    if(activeKey==="upload"||activeKey==="read") progressEl.classList.add("stage-upload");
    else if(activeKey==="chunk") progressEl.classList.add("stage-process");
    else if(activeKey==="embed") progressEl.classList.add("stage-embed");
    else if(activeKey==="store") progressEl.classList.add("stage-store");
    else if(activeKey==="done") progressEl.classList.add("stage-done");
  }

  function renderLogs(){
    const q = logFilter.value.trim().toLowerCase();
    logsEl.innerHTML = "";
    const frag = document.createDocumentFragment();
    const lines = q ? allLogLines.filter(l=>l.toLowerCase().includes(q)) : allLogLines;
    for(const line of lines){
      const div = document.createElement("div");
      div.className = "logline";
      const text = line;
      const t = text.toLowerCase();
      if(t.includes("error") || t.includes("failed")) div.classList.add("err");
      else if(t.includes("warn")) div.classList.add("warn");
      else if(t.includes("stored chunk") || t.includes("updated vector") || t.includes("build completed")) div.classList.add("ok");
      else div.classList.add("dim");
      div.textContent = text;
      frag.appendChild(div);
    }
    logsEl.appendChild(frag);
    const existingCursor = logsEl.querySelector(".cursor");
    if(existingCursor) existingCursor.remove();
    const lastDiv = logsEl.lastElementChild;
    if(lastDiv){
      const c = document.createElement("span"); c.className = "cursor"; c.textContent = "▍"; lastDiv.appendChild(c);
    }
    logsEl.scrollTop = logsEl.scrollHeight;
  }

  function renderModalLogsFromCurrent(){
    modalLogs.innerHTML = "";
    const q = modalFilter.value.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    const lines = Array.isArray(currentModalItem?.logs) ? currentModalItem.logs : [];
    if(lines.length === 0){
      const no = document.createElement("div"); no.className = "logline dim"; no.textContent = "No logs available for this entry."; frag.appendChild(no);
    } else {
      const filtered = q ? lines.filter(l => l.toLowerCase().includes(q)) : lines;
      for(const line of filtered){
        const div = document.createElement("div");
        div.className = "logline";
        const t = line.toLowerCase();
        if(t.includes("error") || t.includes("failed")) div.classList.add("err");
        else if(t.includes("warn")) div.classList.add("warn");
        else if(t.includes("stored chunk") || t.includes("updated vector") || t.includes("build completed")) div.classList.add("ok");
        else div.classList.add("dim");
        div.textContent = line;
        frag.appendChild(div);
      }
      if(filtered.length === 0){
        const no = document.createElement("div"); no.className = "logline dim"; no.textContent = "No matching log lines for this filter."; frag.appendChild(no);
      }
    }
    modalLogs.appendChild(frag);
    const existingCursor = modalLogs.querySelector(".cursor");
    if(existingCursor) existingCursor.remove();
    const last = modalLogs.lastElementChild;
    if(last){
      const c = document.createElement("span"); c.className = "cursor"; c.textContent = "▍"; last.appendChild(c);
      modalLogs.scrollTop = modalLogs.scrollHeight;
    }
  }

  function setProgress(p){
    p = Math.max(0, Math.min(100, p|0));
    progressEl.style.width = p + "%";
    progressEl.textContent = p + "%";
    progTextEl.textContent = p + "%";
    const now = performance.now();
    if(lastTickTs && p > lastPercent){
      const dt = (now - lastTickTs)/1000;
      const dp = p - lastPercent;
      const chPerSec = dp>0 && dt>0 ? (dp/dt) : 0;
      speedEl.textContent = chPerSec.toFixed(2) + " %/s";
      const remaining = 100 - p;
      const eta = chPerSec>0 ? remaining / chPerSec : NaN;
      etaEl.textContent = isFinite(eta) ? "~" + eta.toFixed(1) + "s" : "--";
    }
    lastPercent = p;
    lastTickTs = performance.now();
    if(startTs){
      const t = ((performance.now()-startTs)/1000).toFixed(1);
      chartData.labels.push(t); chartData.datasets[0].data.push(p); uploadChart.update();
    }
  }

  function startElapsedTimer(){ stopElapsedTimer(); if(!startTs) return; elapsedInterval = setInterval(()=>{ const secs = (performance.now()-startTs)/1000; elapsedEl.textContent = secs.toFixed(1) + "s"; },200); }
  function stopElapsedTimer(){ if(elapsedInterval){ clearInterval(elapsedInterval); elapsedInterval = null; } }

  // ping redis
  async function pingRedis(){
    try{
      const res = await fetch("/api/redis_health");
      if(!res.ok) throw 0;
      const data = await res.json();
      const ok = data?.ok ?? false;
      redisPill.classList.remove("ok","warn","err");
      if(ok){ redisPill.classList.add("ok"); redisPill.querySelector(".pill-dot").style.color = "var(--ok)"; redisPill.lastElementChild.textContent = "Redis: Connected"; }
      else { redisPill.classList.add("err"); redisPill.querySelector(".pill-dot").style.color = "var(--err)"; redisPill.lastElementChild.textContent = "Redis: Unreachable"; }
    }catch{ redisPill.classList.remove("ok","warn"); redisPill.classList.add("err"); redisPill.querySelector(".pill-dot").style.color = "var(--err)"; redisPill.lastElementChild.textContent = "Redis: Unknown"; }
  }
  pingRedis(); setInterval(pingRedis, 60000);

  // poll logs
  async function fetchLogs(){
    if(!polling) return;
    try{
      const res = await fetch("/api/logs");
      if(!res.ok) return;
      const data = await res.json();
      if(allLogLines.length===0 && startTs){ allLogLines.push(`[client] File uploaded, backend processing started…`); }
      if(Array.isArray(data.logs)){
        const newLines = data.logs.slice(allLogLines.length);
        if(newLines.length>0){
          allLogLines.push(...newLines);
          renderLogs();
          const last = data.logs[data.logs.length-1] || "";
          inferStageFromLog(last);
          const m = last.match(/\((\d+)%\)/);
          if(m){ const p = parseInt(m[1],10); setProgress(p); }
        }
      }
      if(data.done){ setStage("done"); setProgress(100); stopPolling(); finalizeHistory("success"); }
    }catch(e){ /* ignore transient */ }
  }
  function startPolling(){ if(pollInterval) clearInterval(pollInterval); polling = true; togglePollBtn.textContent = "Pause Logs"; pollInterval = setInterval(fetchLogs, 400); if(startTs) startElapsedTimer(); }
  function stopPolling(){ polling = false; togglePollBtn.textContent = "Resume Logs"; if(pollInterval) clearInterval(pollInterval); pollInterval = null; stopElapsedTimer(); }

  function inferStageFromLog(line){
    const L = line.toLowerCase();
    if(L.includes("reading file")) setStage("read");
    else if(L.includes("chunked into")) setStage("chunk");
    else if(L.includes("embedding") || L.includes("encode")) setStage("embed");
    else if(L.includes("storing chunks into redis") || L.includes("stored chunk")) setStage("store");
    else if(L.includes("build completed") || L.includes("build done")) setStage("done");
  }

  // upload handlers
  uploadBtn.addEventListener("click", async ()=>{
    const file = fileInput.files[0];
    if(!file){ alert("Please select a file."); return; }
    allLogLines.length = 0; renderLogs();
    chartData.labels.length = 0; chartData.datasets[0].data.length = 0; uploadChart.update();
    setStage("upload"); setProgress(0);
    startTs = performance.now(); lastPercent = 0; lastTickTs = null;
    speedEl.textContent = "-- ch/s"; etaEl.textContent = "--"; elapsedEl.textContent="0.0s";
    lastUploadMeta = { id: null, name:file.name, size:file.size, mode:modeSel.value, when:new Date().toISOString() };
    startElapsedTimer(); stopPolling(); startPolling();
    allLogLines.push(`[client] File selected: ${file.name} (${(file.size/1024).toFixed(1)} KB)`); allLogLines.push(`[client] Uploading…`); renderLogs();
    const fd = new FormData(); fd.append("file", file); fd.append("mode", modeSel.value);
    try{
      const res = await fetch("/api/upload", { method:"POST", body: fd });
      const data = await res.json();
      if(data?.error){ allLogLines.push(`[client] ERROR: ${data.error}`); renderLogs(); setStage("upload"); stopPolling(); finalizeHistory("error"); return; }
    }catch(err){ allLogLines.push("[client] ERROR: Upload failed"); renderLogs(); setStage("upload"); stopPolling(); finalizeHistory("error"); }
  });

  cancelBtn.addEventListener("click", async ()=>{ try{ await fetch("/api/cancel", { method:"POST" }); }catch{} allLogLines.push("[client] Cancel requested."); renderLogs(); stopPolling(); finalizeHistory("canceled"); });
  retryBtn.addEventListener("click", ()=>{ if(!fileInput.files[0]){ alert("Pick a file again to retry."); return; } uploadBtn.click(); });
  togglePollBtn.addEventListener("click", ()=>{ if(polling) stopPolling(); else startPolling(); });
  logFilter.addEventListener("input", renderLogs);

  // ---- History (metadata-only) ----
  async function loadHistory(limit = 5){
    try{
      const res = await fetch(`/api/history?limit=${encodeURIComponent(limit)}`);
      if(!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      if(Array.isArray(data?.items)) { renderHistory(data.items); return; }
      throw new Error("invalid payload");
    }catch(err){
      const local = JSON.parse(localStorage.getItem("upload_history") || "[]");
      renderHistory(local.slice().reverse().map(it => ({ id: it.id || ("local-"+(it.when||Date.now())), name: it.name, mode: it.mode, status: it.status, duration: it.duration, when: it.when })));
    }
  }

  function renderHistory(items){
    historyItems = items.slice();
    historyBody.innerHTML = "";
    historyItems.forEach((it, idx) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td title="${it.name || '-'}">${it.name || "-"}</td>
        <td>${it.mode || "-"}</td>
        <td>${fmtStatus(it.status)}</td>
        <td>${it.duration ? (Number(it.duration).toFixed(1)+"s") : "-"}</td>
        <td>${it.when ? new Date(it.when).toLocaleString() : "-"}</td>
        <td class="actions">
          <button class="ghost" data-action="view" data-idx="${idx}" data-id="${it.id || ''}">View</button>
        </td>`;
      historyBody.appendChild(tr);
    });
  }

  historyBody.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-action='view']");
    if(!btn) return;
    const idx = parseInt(btn.dataset.idx, 10);
    const entryId = btn.dataset.id;
    const meta = historyItems[idx];
    if(!entryId){
      openModalWithLocalItem(meta);
      return;
    }
    modalTitle.textContent = "Loading logs…";
    modalMeta.textContent = "";
    modalFilter.value = "";
    modalLogs.innerHTML = '<div class="logline dim">Fetching logs…</div>';
    modalSpinner.style.display = "inline-block";
    modalCopyBtn.disabled = true;
    modalOverlay.style.display = "flex";
    modalOverlay.setAttribute("aria-hidden","false");
    fetch(`/api/history/${encodeURIComponent(entryId)}`)
      .then(res => { if(!res.ok) throw new Error("Failed to load logs"); return res.json(); })
      .then(item => {
        currentModalItem = item;
        modalTitle.textContent = item.name || "Logs";
        modalMeta.textContent = (item.when ? new Date(item.when).toLocaleString() : "") + (item.mode ? " • " + item.mode : "");
        modalSpinner.style.display = "none";
        modalCopyBtn.disabled = false;
        renderModalLogsFromCurrent();
        modalFilter.focus();
        modalCopyBtn.onclick = () => {
          const txt = Array.isArray(currentModalItem?.logs) ? currentModalItem.logs.join("\n") : "";
          if(!txt) return alert("No logs to copy.");
          navigator.clipboard?.writeText(txt).then(()=> { modalCopyBtn.textContent = "Copied!"; setTimeout(()=> modalCopyBtn.textContent = "Copy", 1200); }).catch(()=> alert("Copy failed."));
        };
      })
      .catch(err => { modalSpinner.style.display = "none"; modalLogs.innerHTML = `<div class="logline err">Unable to load logs: ${err.message}</div>`; });
  });

  function openModalWithLocalItem(meta){
    const local = JSON.parse(localStorage.getItem("upload_history") || "[]");
    const match = local.slice().reverse().find(it => (it.when === meta.when && it.name === meta.name) || it.name === meta.name);
    if(match){
      currentModalItem = match;
      modalTitle.textContent = match.name || "Logs";
      modalMeta.textContent = (match.when ? new Date(match.when).toLocaleString() : "") + (match.mode ? " • " + match.mode : "");
      modalCopyBtn.disabled = false;
      modalSpinner.style.display = "none";
      modalOverlay.style.display = "flex";
      modalOverlay.setAttribute("aria-hidden","false");
      renderModalLogsFromCurrent();
      modalFilter.focus();
      modalCopyBtn.onclick = () => {
        const txt = Array.isArray(currentModalItem?.logs) ? currentModalItem.logs.join("\n") : (currentModalItem.logs || "");
        if(!txt) return alert("No logs to copy.");
        navigator.clipboard?.writeText(txt).then(()=> { modalCopyBtn.textContent = "Copied!"; setTimeout(()=> modalCopyBtn.textContent = "Copy", 1200); }).catch(()=> alert("Copy failed."));
      };
    } else {
      modalTitle.textContent = meta.name || "Logs";
      modalMeta.textContent = meta.when ? new Date(meta.when).toLocaleString() : "";
      modalLogs.innerHTML = '<div class="logline dim">No logs stored for this local entry.</div>';
      modalCopyBtn.disabled = true;
      modalSpinner.style.display = "none";
      modalOverlay.style.display = "flex";
      modalOverlay.setAttribute("aria-hidden","false");
    }
  }

  function fmtStatus(s){ if(s==="success") return "✅ success"; if(s==="error") return "❌ error"; if(s==="canceled") return "⏹ canceled"; return s || "-"; }

  function finalizeHistory(status){
    if(!lastUploadMeta) return;
    const dur = startTs ? (performance.now()-startTs)/1000 : null;
    const entry = { id: lastUploadMeta.id || null, name: lastUploadMeta.name, mode: lastUploadMeta.mode, status, duration: dur, when: lastUploadMeta.when, logs: allLogLines.slice() };
    const local = JSON.parse(localStorage.getItem("upload_history") || "[]");
    local.push(entry);
    localStorage.setItem("upload_history", JSON.stringify(local));
    stopElapsedTimer();
    startTs = null;
    loadHistory(5);
  }

  // modal handlers (logs)
  function closeModal(){ modalOverlay.style.display = "none"; modalOverlay.setAttribute("aria-hidden","true"); modalLogs.innerHTML = ""; currentModalItem = null; modalCopyBtn.disabled = true; }
  modalCloseBtn.addEventListener("click", closeModal);
  modalOverlay.addEventListener("click", (ev) => { if(ev.target === modalOverlay) closeModal(); });
  document.addEventListener("keydown", (ev) => { if(ev.key === "Escape" && modalOverlay.style.display === "flex") closeModal(); });
  modalFilter.addEventListener("input", () => { if(!currentModalItem) return; renderModalLogsFromCurrent(); });

  // ---------------- ADMIN UI logic ----------------
  function openAdminModal(){ adminModal.style.display = "flex"; adminModal.setAttribute("aria-hidden","false"); adminPassword.value = ""; adminConfirm.checked = false; adminDoClear.disabled = true; adminResult.textContent = ""; }
  function closeAdminModal(){ adminModal.style.display = "none"; adminModal.setAttribute("aria-hidden","true"); adminResult.textContent = ""; adminSpinner.style.display = "none"; }

  adminClearBtn.addEventListener("click", openAdminModal);
  adminModalClose.addEventListener("click", closeAdminModal);
  adminCancel.addEventListener("click", closeAdminModal);
  adminModal.addEventListener("click", (ev)=>{ if(ev.target === adminModal) closeAdminModal(); });

  function updateAdminBtn(){ adminDoClear.disabled = !(adminConfirm.checked && adminPassword.value.trim().length > 3); }
  adminConfirm.addEventListener("change", updateAdminBtn);
  adminPassword.addEventListener("input", updateAdminBtn);

  adminDoClear.addEventListener("click", async () => {
    const pw = adminPassword.value.trim();
    if(!pw || pw.length < 4){ adminResult.style.color = "var(--err)"; adminResult.textContent = "Enter a valid password."; return; }
    adminSpinner.style.display = "inline-block";
    adminDoClear.disabled = true;
    adminResult.textContent = "";
    try {
      const body = { password: pw, mode: adminMode.value, backup: adminBackup.checked };
      const resp = await fetch("/api/admin/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const js = await resp.json();
      if(!resp.ok) {
        adminResult.style.color = "var(--err)";
        adminResult.textContent = js?.error || "Failed to clear";
      } else {
        adminResult.style.color = "var(--ok)";
        adminResult.textContent = "Success: " + (js.action || "cleared") + (js.backup_key ? ` (backup: ${js.backup_key})` : "");
        // refresh UI state: ping redis, reload history and logs
        setTimeout(()=> { window.location.reload(); }, 800);
      }
    } catch(e) {
      adminResult.style.color = "var(--err)";
      adminResult.textContent = "Request failed: " + String(e);
    } finally {
      adminSpinner.style.display = "none";
      adminDoClear.disabled = false;
    }
  });

  // initialize UI
  loadHistory(5);
  renderLogs();
});