/* =========================================================
   MeetKNOT.Ai — 저장소 (이 기기 안에만 저장)
   ========================================================= */
(function () {
  const MK = (window.MK = window.MK || {});
  const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
  const KEY_CUR = "mk_current";
  const KEY_LIST = "mk_meetings";
  const KEY_PEOPLE = "mk_people";

  const get = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const set = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const p2 = (n) => String(n).padStart(2, "0");

  // 2026.11.23(월)  17:20
  MK.fmtDate = (iso) => {
    const d = iso ? new Date(iso) : new Date();
    return `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())}(${DAYS[d.getDay()]})  ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };
  MK.hhmm = () => { const d = new Date(); return p2(d.getHours()) + ":" + p2(d.getMinutes()); };

  // ---------- 진행 중인 회의 ----------
  MK.current = () => get(KEY_CUR, null);
  MK.saveCurrent = (m) => { if (m) { m.updatedAt = new Date().toISOString(); set(KEY_CUR, m); } else localStorage.removeItem(KEY_CUR); };

  // mode: "meeting"(회의) 또는 "worship"(예배·설교)
  MK.newMeeting = (info) => {
    const now = new Date().toISOString();
    const mode = info.mode === "worship" ? "worship" : "meeting";
    const auto = MK.fmtDate(now).replace("  ", " ") + (mode === "worship" ? " 예배" : " 회의");
    const m = {
      id: "m" + Date.now(),
      mode,
      title: (info.title || "").trim() || auto,
      date: now,
      place: (info.place || "").trim(),
      attendees: info.attendees || [],
      agenda: (info.agenda || "").trim(),
      // 예배 모드 전용
      service: (info.service || "").trim(),
      preacher: (info.preacher || "").trim(),
      scripture: (info.scripture || "").trim(),
      memo: (info.memo || "").trim(),
      paragraphs: [],
      createdAt: now,
      updatedAt: now,
    };
    MK.saveCurrent(m);
    return m;
  };

  MK.modeOf = (m) => (m && m.mode === "worship" ? "worship" : "meeting");
  MK.isWorship = (m) => MK.modeOf(m) === "worship";
  MK.modeName = (m) => (MK.isWorship(m) ? "예배" : "회의");

  // 정보 줄: [이름, 값] 목록 (화면·PDF·공유에서 같이 씀)
  MK.infoRows = (m) => {
    const r = [];
    if (MK.isWorship(m)) {
      if (m.service) r.push(["예배", m.service]);
      if (m.preacher) r.push(["설교자", m.preacher]);
      if (m.scripture) r.push(["본문", m.scripture]);
    } else {
      if (m.place) r.push(["장소", m.place]);
      if (m.attendees && m.attendees.length) r.push(["참석자", m.attendees.join(", ")]);
    }
    return r;
  };
  // 긴 글 칸: 회의는 안건, 예배는 메모
  MK.noteBox = (m) => (MK.isWorship(m) ? { label: "메모", text: m.memo || "" } : { label: "안건", text: m.agenda || "" });

  // 내용이 있는 기록인가
  MK.hasContent = (m) => !!(m && (m.paragraphs.length || m.agenda || m.memo || m.scripture));

  // 진행 중 기록을 목록에 저장하고 비운다
  MK.archiveCurrent = () => {
    const m = MK.current();
    if (!m) return null;
    if (MK.hasContent(m)) {
      const list = MK.meetings().filter((x) => x.id !== m.id);
      list.unshift(m);
      set(KEY_LIST, list);
    }
    MK.saveCurrent(null);
    return m;
  };

  // ---------- 회의 목록 ----------
  MK.meetings = () => get(KEY_LIST, []);
  MK.deleteMeeting = (id) => set(KEY_LIST, MK.meetings().filter((x) => x.id !== id));

  // ---------- 참석자 명단 ----------
  MK.people = () => get(KEY_PEOPLE, ["전준호", "신재준", "이정현", "신채인"]);
  MK.savePeople = (list) => set(KEY_PEOPLE, list);

  // ---------- 예배: 설교자 명단 · 예배 종류 ----------
  MK.preachers = () => get("mk_preachers", []);
  MK.savePreachers = (list) => set("mk_preachers", list);
  MK.services = () => get("mk_services", ["주일 1부", "주일 2부", "주일 오후찬양예배", "수요예배", "금요기도회", "새벽기도"]);
  MK.saveServices = (list) => set("mk_services", list);

  // 1단계 테스트용 저장값 정리
  localStorage.removeItem("meetknot_test_paragraphs");

  // ---------- 공용 질문 창 ----------
  // MK.ask("제목", "내용", [{label:"이어서", value:"cont"}, ...]) → 누른 버튼의 value
  MK.ask = (title, msg, buttons) =>
    new Promise((resolve) => {
      const box = document.getElementById("modal");
      box.querySelector(".m-title").textContent = title;
      box.querySelector(".m-msg").textContent = msg;
      const btns = box.querySelector(".m-btns");
      btns.innerHTML = "";
      buttons.forEach((b) => {
        const el = document.createElement("button");
        el.textContent = b.label;
        if (b.main) el.className = "main";
        el.onclick = () => { box.classList.add("hidden"); resolve(b.value); };
        btns.appendChild(el);
      });
      box.classList.remove("hidden");
    });
})();

/* ---------- 4단계: API 키 · 요약 목록 · 테마 ---------- */
(function () {
  const MK = window.MK;
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const set = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  MK.apiKey = () => localStorage.getItem("mk_apikey") || "";
  MK.setApiKey = (k) => (k ? localStorage.setItem("mk_apikey", k) : localStorage.removeItem("mk_apikey"));

  MK.summaries = () => get("mk_summaries", []);
  MK.addSummary = (s) => { const l = MK.summaries(); l.unshift(s); set("mk_summaries", l); };
  MK.deleteSummary = (id) => set("mk_summaries", MK.summaries().filter((x) => x.id !== id));

  MK.theme = () => localStorage.getItem("mk_theme") || "wall";
  MK.setTheme = (t) => {
    localStorage.setItem("mk_theme", t);
    document.body.classList.remove("theme-wall", "theme-dark", "theme-light");
    document.body.classList.add("theme-" + t);
  };
  MK.setTheme(MK.theme());
})();

/* ---------- 5단계: 녹음 방식 ---------- */
(function () {
  const MK = window.MK;
  MK.recMode = () => localStorage.getItem("mk_recmode") || "cont";
  MK.setRecMode = (m) => localStorage.setItem("mk_recmode", m);
})();

/* ---------- 9단계: 받아쓰기 방식 ---------- */
(function () {
  const MK = window.MK;
  MK.sttMode = () => localStorage.getItem("mk_sttmode") || "live";
  MK.setSttMode = (m) => localStorage.setItem("mk_sttmode", m);
  // 기록을 지우면 그 기록의 녹음 파일도 함께 지움
  const del = MK.deleteMeeting;
  MK.deleteMeeting = (id) => {
    const m = MK.meetings().find((x) => x.id === id);
    if (m && MK.takeDel) m.paragraphs.forEach((p) => p.audioId && MK.takeDel(p.audioId));
    del(id);
  };
})();
