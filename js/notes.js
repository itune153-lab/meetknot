/* =========================================================
   MeetKNOT.Ai — 회의·예배 기록 목록
   ========================================================= */
(function () {
  const MK = window.MK;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // 목록 위 탭: 전체 / 회의 / 예배
  let filter = "all";
  MK.bindTabs = (boxId, onChange) => {
    document.querySelectorAll("#" + boxId + " button").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll("#" + boxId + " button").forEach((x) => x.classList.toggle("on", x === b));
        onChange(b.dataset.f);
      };
    });
  };
  MK.bindTabs("noteTabs", (f) => { filter = f; MK.showNotes(); });

  MK.showNotes = () => {
    $("noteDetail").classList.add("hidden");
    $("noteListWrap").classList.remove("hidden");
    const all = MK.meetings();
    const list = filter === "all" ? all : all.filter((m) => MK.modeOf(m) === filter);
    const box = $("noteList");
    if (!list.length) {
      box.innerHTML = all.length
        ? '<div class="empty-card">이 분류에 저장된 기록이 없어요.</div>'
        : '<div class="empty-card">저장된 기록이 아직 없어요.<br>회의나 예배 기록을 마치고 "저장하고 마치기"를 누르면 여기에 쌓여요.</div>';
      return;
    }
    box.innerHTML = "";
    list.forEach((m) => {
      const w = MK.isWorship(m);
      const sub = MK.infoRows(m).slice(0, 1).map((r) => " · " + esc(r[1])).join("");
      const el = document.createElement("button");
      el.className = "note-item" + (w ? " worship" : "");
      el.innerHTML = `
        <div class="n-title"><span class="badge">${w ? "✝ 예배" : "💼 회의"}</span>${esc(m.title)}</div>
        <div class="n-sub">${MK.fmtDate(m.date)} · 단락 ${m.paragraphs.length}개${sub}</div>`;
      el.onclick = () => openNote(m.id);
      box.appendChild(el);
    });
  };

  function openNote(id) {
    const m = MK.meetings().find((x) => x.id === id);
    if (!m) return;
    $("noteListWrap").classList.add("hidden");
    const d = $("noteDetail");
    d.classList.remove("hidden");
    d.querySelector(".d-body").innerHTML = `
      <div class="badge big">${MK.isWorship(m) ? "✝ 예배" : "💼 회의"}</div>
      <h2 class="d-title">${esc(m.title)}</h2>
      <div class="d-sub">${MK.fmtDate(m.date)}</div>
      ${MK.infoRows(m).map((r) => `<div class="d-row"><b>${r[0]}</b> ${esc(r[1])}</div>`).join("")}
      ${MK.noteBox(m).text ? `<div class="d-sec">${MK.noteBox(m).label}</div><div class="d-text">${esc(MK.noteBox(m).text)}</div>` : ""}
      <div class="d-sec">${MK.isWorship(m) ? "설교 내용" : "회의 내용"} (단락 ${m.paragraphs.length}개)</div>
      ${m.paragraphs.map((p, i) => `<div class="d-para"><span>${i + 1}. ${p.time}</span>${esc(p.text)}</div>`).join("")}
    `;
    d.querySelector(".d-ai").onclick = () => MK.summarize(m);
    d.querySelector(".d-pdf").onclick = async () => {
      // 이 회의의 요약본이 있으면 같이 넣을지 물어봄
      const sum = MK.summaries().find((x) => x.meetingId === m.id);
      let withSum = null;
      if (sum) {
        const c = await MK.ask("PDF 만들기", `이 ${MK.modeName(m)}의 AI 요약본이 있어요. PDF에 같이 넣을까요?`, [
          { label: MK.isWorship(m) ? "설교 기록만" : "회의록만", value: "no" },
          { label: MK.isWorship(m) ? "요약 + 설교 기록" : "요약 + 회의록", value: "yes", main: true },
        ]);
        if (c === "yes") withSum = sum;
      }
      MK.makePdf("meeting", m, withSum);
    };
    d.querySelector(".d-share").onclick = () => MK.shareText(m.title, MK.meetingText(m));
    d.querySelector(".d-del").onclick = async () => {
      const ok = await MK.ask(MK.modeName(m) + " 기록 삭제", `"${m.title}"을(를) 삭제할까요?\n삭제하면 되돌릴 수 없어요.`, [
        { label: "취소", value: false },
        { label: "삭제", value: true, main: true },
      ]);
      if (!ok) return;
      MK.deleteMeeting(m.id);
      MK.showNotes();
    };
    window.scrollTo(0, 0);
  }

  $("noteBack").onclick = () => MK.showNotes();
})();
