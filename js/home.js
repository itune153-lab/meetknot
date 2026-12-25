/* =========================================================
   MeetKNOT.Ai — 홈 화면 · 화면 이동 · 가운데 번쩍 효과
   ========================================================= */
(function () {
  const MK = (window.MK = window.MK || {});
  const $ = (id) => document.getElementById(id);

  const FLASH = {
    prep: "img/ICON_MEETING.png",
    meeting: "img/ICON_MEETING.png",
    notes: "img/ICON_NOTES.png",
    ai: "img/ICON_AI.png",
    pdf: "img/ICON_PDFList.png",
    setting: "img/ICON_SETTING.png",
  };
  // 화면이 열릴 때 내용을 채우는 함수
  const ON_SHOW = {
    prep: () => MK.showPrep && MK.showPrep(),
    meeting: () => MK.showMeeting && MK.showMeeting(),
    notes: () => MK.showNotes && MK.showNotes(),
    ai: () => MK.showSummaries && MK.showSummaries(),
    setting: () => MK.showSetting && MK.showSetting(),
    pdf: () => MK.showPdfs && MK.showPdfs(),
  };

  const PITCH =
    "By the time your meeting ends, everything is already organized.\n" +
    "Record. Transcribe. Summarize. Share.\n" +
    "AI-powered meeting intelligence that transforms conversations into clear, actionable outcomes.\n" +
    "No more manual notes. No more missed details. Just better meetings.";

  let current = "home";
  let typedOnce = false;
  let busy = false;

  // ---------- 홈: 아이콘 날아오기 + 문구 타자 ----------
  function playHome() {
    document.querySelectorAll(".hi").forEach((el) => {
      el.classList.remove("fly");
      void el.offsetWidth;
      el.classList.add("fly");
    });
    const p = $("pitch");
    if (typedOnce) { p.textContent = PITCH; p.classList.add("done"); return; }
    typedOnce = true;
    p.textContent = "";
    p.classList.remove("done");
    let i = 0;
    setTimeout(function type() {
      i += 2;
      p.textContent = PITCH.slice(0, i);
      if (i < PITCH.length) setTimeout(type, 14);
      else p.classList.add("done");
    }, 700);
  }

  // ---------- 회의 버튼: 진행 중인 회의가 있으면 물어보기 ----------
  async function pickMode() {
    return MK.ask("어떤 기록을 시작할까요?", "회의는 안건·참석자를, 예배는 설교 제목·본문 말씀을 적어요.", [
      { label: "💼 회의", value: "meeting", main: true },
      { label: "✝ 예배·설교", value: "worship", main: true },
      { label: "취소", value: "" },
    ]);
  }

  async function enterMeeting() {
    const m = MK.current();
    if (!m) {
      const mode = await pickMode();
      if (!mode) return;
      MK.prepMode = mode;
      return go("prep", { direct: true });
    }
    if (current === "meeting") return;
    const n = m.paragraphs.length;
    const nm = MK.modeName(m);
    const choice = await MK.ask(
      `진행 중인 ${nm} 기록이 있어요`,
      `"${m.title}"\n단락 ${n}개`,
      [
        { label: "새로 시작", value: "new" },
        { label: "이어서 하기", value: "cont", main: true },
      ]
    );
    if (choice === "cont") return go("meeting", { direct: true });
    const mode = await pickMode();
    if (!mode) return;
    MK.archiveCurrent();
    MK.prepMode = mode;
    go("prep", { direct: true });
  }

  // ---------- 화면 이동 ----------
  function go(name, opts) {
    opts = opts || {};
    if (busy) return;
    if (current === "meeting" && name !== "meeting" && window.meetRec && window.meetRec.want) {
      window.meetSetStatus && window.meetSetStatus("녹음 중이에요. 녹음을 먼저 멈춰주세요.", true);
      return;
    }
    if (name === "meeting" && !opts.direct) return enterMeeting();
    if (name === current && !opts.direct) return;

    busy = true;
    const navKey = name === "prep" ? "meeting" : name;
    document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.go === navKey));

    const show = () => {
      document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
      const v = $("page-" + name);
      v.classList.remove("hidden", "enter");
      void v.offsetWidth;
      v.classList.add("enter");
      window.scrollTo(0, 0);
      current = name;
      if (ON_SHOW[name]) ON_SHOW[name]();
      if (name === "home") playHome();
    };

    if (name === "home" || !FLASH[name]) { show(); busy = false; return; }

    const f = $("flash");
    const img = f.querySelector("img");
    let src = FLASH[name];
    if (name === "prep" && MK.prepMode === "worship") src = "img/ICON_WORSHIP.png";
    if (name === "meeting" && MK.isWorship && MK.isWorship(MK.current())) src = "img/ICON_WORSHIP.png";
    img.src = src;
    img.style.animation = "none";
    void img.offsetWidth;
    img.style.animation = "";
    f.classList.remove("hidden");
    setTimeout(show, 280);
    setTimeout(() => { f.classList.add("hidden"); busy = false; }, 680);
  }

  document.querySelectorAll("[data-go]").forEach((el) => {
    el.addEventListener("click", () => go(el.dataset.go));
  });

  // ---------- 짧은 안내 ----------
  let toastTimer = null;
  MK.toast = (t) => {
    const el = $("toast");
    el.textContent = t;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2000);
  };

  // ---------- 폰의 뒤로 버튼 ----------
  // 앱 안에 기록을 하나 더 만들어 두고, 뒤로 버튼을 누르면 앱이 대신 처리한다
  const isOpen = (id) => !$(id).classList.contains("hidden");
  let exitArmed = 0;
  history.replaceState({ mk: "base" }, "");
  history.pushState({ mk: "app" }, "");

  window.addEventListener("popstate", () => {
    const stay = () => history.pushState({ mk: "app" }, "");
    if (document.getElementById("splash")) return stay();                 // 시작 화면 중
    if (isOpen("modal") || isOpen("aiBusy") || isOpen("pdfBusy")) return stay();               // 질문 창 · 요약 중
    if (current === "meeting" && window.meetRec && window.meetRec.want) { // 녹음 중
      window.meetSetStatus && window.meetSetStatus("녹음 중이에요. 녹음을 먼저 멈춰주세요.", true);
      MK.toast("녹음을 먼저 멈춰주세요");
      return stay();
    }
    if (current === "notes" && isOpen("noteDetail")) { MK.showNotes(); return stay(); }
    if (current === "ai" && isOpen("sumDetail")) { MK.showSummaries(); return stay(); }
    if (current !== "home") { busy = false; go("home", { direct: true }); return stay(); }
    // 홈: 2초 안에 한 번 더 누르면 종료
    if (Date.now() - exitArmed < 2000) { history.back(); return; }
    exitArmed = Date.now();
    MK.toast("한 번 더 누르면 종료돼요");
    stay();
  });

  window.meetStartHome = () => playHome();
  MK.go = go;
})();
