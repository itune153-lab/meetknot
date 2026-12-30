/* =========================================================
   MeetKNOT.Ai — 회의준비 화면 · 본 회의(녹음) 화면
   ========================================================= */
(function () {
  const MK = window.MK;
  const $ = (id) => document.getElementById(id);

  // ---------- 카카오톡 등 앱 안 브라우저 감지 ----------
  if (/KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent)) {
    $("inapp").classList.remove("hidden");
    $("openChrome").href =
      "intent://" + location.host + location.pathname + "#Intent;scheme=https;package=com.android.chrome;end";
  }

  /* ======================= 회의준비 화면 ======================= */
  let picked = [];

  function renderPeople() {
    const box = $("pPeople");
    box.innerHTML = "";
    MK.people().forEach((name) => {
      const c = document.createElement("button");
      c.className = "chip" + (picked.includes(name) ? " on" : "");
      c.textContent = name;
      c.onclick = () => {
        picked = picked.includes(name) ? picked.filter((n) => n !== name) : picked.concat(name);
        renderPeople();
      };
      box.appendChild(c);
    });
    const add = document.createElement("button");
    add.className = "chip add";
    add.textContent = "+ 추가";
    add.onclick = () => {
      const n = (prompt("추가할 참석자 이름을 입력하세요.") || "").trim();
      if (!n) return;
      const list = MK.people();
      if (!list.includes(n)) { list.push(n); MK.savePeople(list); }
      if (!picked.includes(n)) picked.push(n);
      renderPeople();
    };
    box.appendChild(add);
  }

  // ---------- 예배: 한 개만 고르는 버튼 (예배 종류 · 설교자) ----------
  let pickedService = "", pickedPreacher = "";
  function singleChips(boxId, list, picked, onPick, addLabel, onAdd) {
    const box = $(boxId);
    box.innerHTML = "";
    list.forEach((name) => {
      const c = document.createElement("button");
      c.className = "chip" + (picked === name ? " on" : "");
      c.textContent = name;
      c.onclick = () => onPick(picked === name ? "" : name);
      box.appendChild(c);
    });
    const add = document.createElement("button");
    add.className = "chip add";
    add.textContent = "+ 추가";
    add.onclick = () => {
      const n = (prompt(addLabel) || "").trim();
      if (n) onAdd(n);
    };
    box.appendChild(add);
  }
  function renderServices() {
    singleChips("pServices", MK.services(), pickedService,
      (v) => { pickedService = v; renderServices(); },
      "추가할 예배 이름을 입력하세요. (예: 주일 3부)",
      (n) => { const l = MK.services(); if (!l.includes(n)) { l.push(n); MK.saveServices(l); } pickedService = n; renderServices(); });
  }
  function renderPreachers() {
    singleChips("pPreachers", MK.preachers(), pickedPreacher,
      (v) => { pickedPreacher = v; renderPreachers(); },
      "설교자 이름을 입력하세요. (예: 김OO 목사)",
      (n) => { const l = MK.preachers(); if (!l.includes(n)) { l.push(n); MK.savePreachers(l); } pickedPreacher = n; renderPreachers(); });
  }

  let prepMode = "meeting";
  MK.showPrep = () => {
    prepMode = MK.prepMode === "worship" ? "worship" : "meeting";
    const w = prepMode === "worship";
    $("page-prep").classList.toggle("is-worship", w);
    $("pModeTag").textContent = w ? "✝ 예배 · 설교 준비" : "💼 회의 준비";
    $("pTitle").placeholder = w ? "설교 제목 입력 (비우면 날짜·시간)" : "회의 제목 입력 (비우면 날짜·시간)";
    $("pStartImg").src = w ? "img/ICON_WORSHIP.png" : "img/ICON_MEETING.png";
    $("pStartText").textContent = w ? "눌러서 예배 기록 시작" : "눌러서 회의 시작";
    ["pTitle", "pPlace", "pAgenda", "pScripture", "pMemo"].forEach((id) => ($(id).value = ""));
    $("pNow").textContent = MK.fmtDate();
    picked = [];
    pickedService = "";
    pickedPreacher = "";
    renderPeople();
    renderServices();
    renderPreachers();
  };

  $("pStart").onclick = () => {
    if (prepMode === "worship") {
      MK.newMeeting({
        mode: "worship",
        title: $("pTitle").value,
        service: pickedService,
        preacher: pickedPreacher,
        scripture: $("pScripture").value,
        memo: $("pMemo").value,
      });
    } else {
      MK.newMeeting({
        mode: "meeting",
        title: $("pTitle").value,
        place: $("pPlace").value,
        attendees: picked.slice(),
        agenda: $("pAgenda").value,
      });
    }
    MK.go("meeting", { direct: true });
  };

  /* ======================= 본 회의 화면 ======================= */
  const cur = () => MK.current();
  const update = (fn) => { const m = cur(); if (!m) return; fn(m); MK.saveCurrent(m); };

  MK.showMeeting = () => {
    const m = cur();
    if (!m) return;
    $("title").value = m.title;
    $("now").textContent = MK.fmtDate(m.date);
    const w = MK.isWorship(m);
    $("page-meeting").classList.toggle("is-worship", w);
    $("mInfo").textContent = (w ? "✝ " : "💼 ") + MK.infoRows(m).map((r) => r[0] + ": " + r[1]).join("  ·  ");
    const nb = MK.noteBox(m);
    $("mAgendaLabel").textContent = nb.label;
    $("mAgenda").textContent = nb.text;
    $("mAgendaBox").classList.toggle("hidden", !nb.text);
    $("saveMeeting").textContent = w ? "예배 기록 저장하고 마치기" : "회의 저장하고 마치기";
    showLive("", "");
    setStatus("");
    setStt(MK.sttMode(), true);
    renderParas();
    recoverOrphans(m);
  };

  // 앱이 꺼지는 바람에 단락이 안 된 녹음이 있으면 되살리기
  async function recoverOrphans(m) {
    try {
      const used = new Set(m.paragraphs.map((p) => p.audioId).filter(Boolean));
      const lost = (await MK.takeAll()).filter((t) => t.meetingId === m.id && !used.has(t.id) && t.segments.length && !(arec && arec.want && arec.take && arec.take.id === t.id));
      for (const t of lost) {
        const ok = await MK.ask("저장되지 않은 녹음이 있어요", `${MK.fmtMinutes(t.secs)} 분량의 녹음이 남아 있어요.\n단락으로 되살릴까요?`, [
          { label: "지우기", value: false },
          { label: "되살리기", value: true, main: true },
        ]);
        if (ok) addAudioPara(t);
        else MK.takeDel(t.id);
      }
    } catch (e) {}
  }

  $("title").addEventListener("change", () => update((m) => (m.title = $("title").value.trim() || m.title)));

  function renderParas() {
    const m = cur();
    const paras = m ? m.paragraphs : [];
    $("count").textContent = paras.length;
    const box = $("paras");
    box.innerHTML = "";
    if (!paras.length) { box.innerHTML = '<div class="empty">단락 내용</div>'; return; }
    paras.forEach((p, i) => {
      const el = document.createElement("div");
      el.className = "para" + (p.pending ? " pending" : "");
      const label = p.type === "rec" ? "실시간 받아쓰기" : p.type === "ai" ? "AI 받아쓰기" : p.type === "audio" ? "녹음" : "직접 입력";
      el.innerHTML = `
        <div class="para-head">
          <span>${i + 1}. ${label} · ${p.time}${p.secs ? " · " + MK.fmtMinutes(p.secs) : ""}</span>
          <span>${p.audioId ? '<button class="play">듣기</button>' : ""}${p.pending ? "" : '<button class="edit">수정</button>'}<button class="del">삭제</button></span>
        </div>
        <div class="para-body"></div>
        ${p.pending ? '<button class="btn stt-go">AI로 받아쓰기</button>' : ""}`;
      el.querySelector(".para-body").textContent = p.pending ? "아직 받아쓰지 않은 녹음이에요. 아래 버튼을 누르면 AI가 받아써요." : p.text;
      el.querySelector(".del").onclick = async () => {
        const ok = await MK.ask("단락 삭제", p.audioId ? "이 단락과 녹음 파일을 함께 삭제할까요?" : "이 단락을 삭제할까요?", [
          { label: "취소", value: false },
          { label: "삭제", value: true, main: true },
        ]);
        if (!ok) return;
        if (p.audioId) MK.takeDel(p.audioId);
        update((m) => m.paragraphs.splice(i, 1));
        renderParas();
      };
      const ed = el.querySelector(".edit");
      if (ed) ed.onclick = () => editPara(el, i);
      const pl = el.querySelector(".play");
      if (pl) pl.onclick = async () => {
        const on = await MK.playTake(p.audioId, () => (pl.textContent = "듣기"));
        pl.textContent = on ? "멈춤" : "듣기";
      };
      const go = el.querySelector(".stt-go");
      if (go) go.onclick = () => runStt(i);
      box.appendChild(el);
    });
  }

  function editPara(el, i) {
    const body = el.querySelector(".para-body");
    const ta = document.createElement("textarea");
    ta.rows = 4;
    ta.value = cur().paragraphs[i].text;
    body.replaceWith(ta);
    const btn = el.querySelector(".edit");
    btn.textContent = "저장";
    btn.onclick = () => {
      const v = ta.value.trim();
      if (v) update((m) => (m.paragraphs[i].text = v));
      renderParas();
    };
    ta.focus();
  }

  function addPara(text, type) {
    text = (text || "").trim();
    if (!text) return;
    update((m) => m.paragraphs.push({ text, type, time: MK.hhmm() }));
    renderParas();
  }

  $("addDirect").onclick = () => { addPara($("direct").value, "text"); $("direct").value = ""; };

  // ---------- 녹음 후 AI 받아쓰기 ----------
  function addAudioPara(take) {
    update((m) => m.paragraphs.push({ text: "", type: "audio", pending: true, audioId: take.id, secs: take.secs, time: MK.hhmm() }));
    renderParas();
  }

  async function runStt(i) {
    const m = cur();
    const p = m && m.paragraphs[i];
    if (!p || !p.audioId) return;
    if (!MK.apiKey()) {
      const go = await MK.ask("API 키가 필요해요", "AI 받아쓰기를 하려면 설정에서 Gemini API 키를 먼저 넣어주세요.", [
        { label: "나중에", value: false }, { label: "설정으로", value: true, main: true }]);
      if (go) MK.go("setting", { direct: true });
      return false;
    }
    const busyEl = $("aiBusy");
    busyEl.querySelector("p").innerHTML = "AI가 받아쓰는 중…";
    $("aiPreview").textContent = "";
    busyEl.classList.remove("hidden");
    const t0 = Date.now();
    try {
      const text = await MK.transcribeTake(p.audioId, m, (head, txt) => {
        busyEl.querySelector("p").innerHTML = head;
        const pv = $("aiPreview"); pv.textContent = txt; pv.scrollTop = pv.scrollHeight;
      });
      busyEl.classList.add("hidden");
      busyEl.querySelector("p").innerHTML = 'AI가 내용을 요약하고 있어요…<br /><small>기록이 길면 1분쯤 걸릴 수 있어요.</small>';
      update((mm) => {
        const q = mm.paragraphs.find((x) => x.audioId === p.audioId);
        if (q) { q.text = text || "(들린 말이 없어요)"; q.type = "ai"; q.pending = false; }
      });
      renderParas();
      const secs = Math.round((Date.now() - t0) / 1000);
      const keep = await MK.ask("받아쓰기 완료!", `${MK.fmtMinutes(p.secs || 0)} 녹음을 받아썼어요. (${secs}초 걸림)\n녹음 파일은 폰에 남겨둘까요?`, [
        { label: "녹음 지우기", value: false },
        { label: "남겨두기", value: true, main: true },
      ]);
      if (!keep) {
        MK.takeDel(p.audioId);
        update((mm) => { const q = mm.paragraphs.find((x) => x.audioId === p.audioId); if (q) delete q.audioId; });
        renderParas();
      }
      return true;
    } catch (e) {
      busyEl.classList.add("hidden");
      busyEl.querySelector("p").innerHTML = 'AI가 내용을 요약하고 있어요…<br /><small>기록이 길면 1분쯤 걸릴 수 있어요.</small>';
      const msg = e.message === "BAD_AUDIO" ? "녹음 형식을 읽지 못했어요.\n" + (e.detail || "") : e.message;
      await MK.ask("받아쓰지 못했어요", msg + "\n\n녹음은 그대로 남아 있어요. 나중에 다시 눌러보세요.", [{ label: "확인", value: 1, main: true }]);
      return false;
    }
  }

  // 받아쓰기 방식 고르기: live(실시간) / ai(녹음 후 AI)
  let stt = "live";
  function setStt(mode, silent) {
    stt = mode === "ai" ? "ai" : "live";
    document.querySelectorAll("#sttMode button").forEach((b) => b.classList.toggle("on", b.dataset.m === stt));
    $("page-meeting").classList.toggle("stt-ai", stt === "ai");
    $("recHint").innerHTML = stt === "ai" ? "녹음 버튼을 누르면<br />녹음을 시작해요." : "녹음 버튼을 누르면<br />자동 입력됩니다.";
    $("liveLabel").textContent = stt === "ai" ? "녹음 상태" : "자동 입력 뷰프레임";
    if (!silent) MK.setSttMode(stt);
    if (stt === "ai") showLevel(0, false);
    else { const mt = $("liveText").querySelector(".meter"); if (mt) mt.remove(); showLive("", ""); }
  }
  document.querySelectorAll("#sttMode button").forEach((b) => {
    b.onclick = () => {
      if (rec.want || (arec && arec.want)) { setStatus("녹음 중에는 바꿀 수 없어요.", true); return; }
      setStt(b.dataset.m);
    };
  });

  function showLevel(v, on) {
    liveFinal.textContent = "";
    liveInterim.textContent = "";
    const box = $("liveText");
    let meter = box.querySelector(".meter");
    if (!meter) {
      meter = document.createElement("div");
      meter.className = "meter";
      meter.innerHTML = '<div class="m-state"></div><div class="m-bar"><i></i></div><div class="m-note"></div>';
      box.appendChild(meter);
    }
    meter.querySelector(".m-state").textContent = on ? "● 녹음 중" : "대기 중";
    meter.querySelector(".m-state").style.color = on ? "#c0392b" : "#6b7485";
    meter.querySelector(".m-bar i").style.width = Math.round(v * 100) + "%";
    meter.querySelector(".m-note").textContent = on
      ? "TV·스피커 소리도 그대로 담고 있어요. 멈추면 AI가 받아써요. (10분마다 자동 저장)"
      : "녹음을 멈추면 AI가 화자를 나눠서 받아써요. TV나 교회 스피커 소리에 강해요.";
  }

  // 다른 녹음 앱 파일 불러오기
  $("importBtn").onclick = () => { $("importFile").value = ""; $("importFile").click(); };
  $("importFile").onchange = async () => {
    const f = $("importFile").files[0];
    const m = cur();
    if (!f || !m) return;
    setStatus("녹음 파일을 불러오는 중…");
    try {
      const take = await MK.importAudioFile(f, m.id);
      addAudioPara(take);
      setStatus("불러왔어요. 단락의 'AI로 받아쓰기'를 누르세요.");
    } catch (e) {
      setStatus("파일을 불러오지 못했어요.", true);
    }
  };

  // ---------- 실시간 글자 표시 ----------
  const liveFinal = document.querySelector("#liveText .final");
  const liveInterim = document.querySelector("#liveText .interim");
  function showLive(finalText, interim) {
    liveFinal.textContent = finalText;
    liveInterim.textContent = interim ? (finalText ? " " : "") + interim : "";
    const box = $("liveText").parentElement;
    box.scrollTop = box.scrollHeight;
  }

  function setStatus(msg, isErr) {
    const s = $("status");
    s.textContent = msg || "";
    s.className = "status" + (isErr ? " err" : "");
  }

  // ---------- 타이머 ----------
  let t0 = 0, tick = null;
  function startTimer() {
    t0 = Date.now();
    $("timer").classList.remove("hidden");
    tick = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      $("timer").textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
    }, 500);
  }
  function stopTimer() { clearInterval(tick); $("timer").classList.add("hidden"); }

  // ---------- 진단 줄 ----------
  function showDiag(d) {
    $("diag").innerHTML =
      `<b>진단</b> ${d.mode} · ${d.state} · 재연결 ${d.restarts}회<br>` + d.log.map((l) => "· " + l).join("<br>");
  }

  // ---------- 녹음 ----------
  const rec = new MeetRecorder({
    onText: showLive,
    onDiag: showDiag,
    onState: (state, msg) => {
      const on = state === "on";
      $("recBtn").classList.toggle("on", on);
      $("recImg").src = on ? "img/ICON_REC2.png" : "img/ICON_REC1.png";
      $("recHint").innerHTML = on ? "녹음 중이에요.<br />다시 누르면 저장돼요." : "녹음 버튼을 누르면<br />자동 입력됩니다.";
      if (state === "error") { setStatus(msg, true); stopTimer(); }
    },
  });

  const arec = new MK.AudioRec({ onLevel: (v) => showLevel(v, arec.want) });
  function recUi(on) {
    $("recBtn").classList.toggle("on", on);
    $("recImg").src = on ? "img/ICON_REC2.png" : "img/ICON_REC1.png";
    $("recHint").innerHTML = on ? "녹음 중이에요.<br />다시 누르면 저장돼요." : "녹음 버튼을 누르면<br />녹음을 시작해요.";
  }

  let busy = false;
  $("recBtn").onclick = async () => {
    if (busy) return;
    busy = true;
    if (stt === "ai") {
      if (!arec.want) {
        try {
          await arec.start(cur().id);
          recUi(true);
          startTimer();
          setStatus("녹음 중이에요.");
        } catch (e) { setStatus(e.message, true); }
      } else {
        setStatus("녹음 저장 중…");
        const take = await arec.stop();
        stopTimer();
        recUi(false);
        showLevel(0, false);
        if (take && take.segments.length) {
          addAudioPara(take);
          setStatus("녹음을 저장했어요.");
          const go = await MK.ask("녹음 완료", `${MK.fmtMinutes(take.secs)} 녹음을 저장했어요.\n지금 AI로 받아쓸까요?`, [
            { label: "나중에", value: false },
            { label: "받아쓰기", value: true, main: true },
          ]);
          if (go) await runStt(cur().paragraphs.length - 1);
        } else setStatus("녹음된 소리가 없어요.", true);
      }
      busy = false;
      return;
    }
    if (!rec.want) {
      showLive("", "");
      setStatus("듣고 있어요. 말씀하세요.");
      rec.start();
      if (rec.want) startTimer();
    } else {
      setStatus("저장 중…");
      const text = await rec.stop();
      stopTimer();
      if (text) { addPara(text, "rec"); setStatus("한 단락으로 저장했어요."); }
      else setStatus("들린 말이 없어서 저장하지 않았어요.");
    }
    busy = false;
  };

  // ---------- 회의 저장 ----------
  $("saveMeeting").onclick = async () => {
    if (rec.want) { setStatus("녹음을 먼저 멈춰주세요.", true); return; }
    const m = cur();
    if (!m || !m.paragraphs.length) { setStatus("저장할 단락이 없어요. 녹음하거나 직접 입력해 주세요.", true); return; }
    if (arec.want) { setStatus("녹음을 먼저 멈춰주세요.", true); return; }
    const pend = m.paragraphs.map((p, i) => (p.pending ? i : -1)).filter((i) => i >= 0);
    if (pend.length) {
      const c = await MK.ask("받아쓰지 않은 녹음", `아직 받아쓰지 않은 녹음이 ${pend.length}개 있어요.\n지금 AI로 받아쓸까요?`, [
        { label: "그냥 저장", value: "skip" },
        { label: "받아쓰고 저장", value: "go", main: true },
      ]);
      if (c === "go") { for (const i of pend) { if (!(await runStt(i))) return; } }
    }
    const nm = MK.modeName(m);
    const choice = await MK.ask(nm + " 저장", `"${m.title}"\n단락 ${m.paragraphs.length}개를 목록에 저장하고 ${nm} 기록을 마칠까요?`, [
      { label: "취소", value: "no" },
      { label: "저장만", value: "save" },
      { label: "저장 + AI 요약", value: "ai", main: true },
    ]);
    if (choice === "no") return;
    const saved = MK.archiveCurrent();
    MK.go("notes", { direct: true });
    if (choice === "ai") setTimeout(() => MK.summarize(saved), 800);
  };

  // 다른 화면으로 갈 때 녹음 중인지 확인할 수 있게 공개
  window.meetRec = { get want() { return rec.want || arec.want; } };
  window.meetSetStatus = setStatus;
})();
