/* =========================================================
   MeetKNOT.Ai — 녹음 후 AI 받아쓰기
   - 잡음 제거를 끈 채로 녹음 (TV·스피커 소리도 그대로)
   - 10분마다 조각으로 나눠 폰(IndexedDB)에 바로 저장 → 앱이 꺼져도 남음
   - 녹음이 끝나면 조각마다 Gemini에게 들려주고 받아쓰기 (화자 구분)
   - 다른 녹음 앱 파일 불러오기
   ========================================================= */
(function () {
  const MK = window.MK;
  const SEG_MS = 10 * 60 * 1000;     // 10분마다 한 조각
  const INLINE_MAX = 14 * 1024 * 1024; // 한 번에 바로 보낼 수 있는 크기(약 14MB)
  const WAV_PIECE_SEC = 240;         // 형식 변환이 필요할 때 4분씩

  /* ---------------- 녹음 보관함 ---------------- */
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((ok, no) => {
      const r = indexedDB.open("meetknot_audio", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("takes", { keyPath: "id" });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((ok, no) => {
      const t = d.transaction("takes", mode);
      const req = fn(t.objectStore("takes"));
      t.oncomplete = () => ok(req && req.result);
      t.onerror = () => no(t.error);
    });
  }
  MK.takePut = (t) => tx("readwrite", (s) => s.put(t));
  MK.takeGet = (id) => tx("readonly", (s) => s.get(id));
  MK.takeAll = () => tx("readonly", (s) => s.getAll());
  MK.takeDel = (id) => tx("readwrite", (s) => s.delete(id)).catch(() => {});

  /* ---------------- 녹음기 ---------------- */
  function pickMime() {
    const list = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    if (!window.MediaRecorder) return "";
    return list.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || "";
  }

  class AudioRec {
    constructor(opts) {
      this.onLevel = opts.onLevel || (() => {});
      this.want = false;
    }

    async start(meetingId) {
      if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error("이 브라우저는 녹음을 지원하지 않아요. 크롬으로 열어주세요.");
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
        });
      } catch (e) {
        throw new Error("마이크를 쓸 수 없어요. 주소창 왼쪽 자물쇠 → 권한 → 마이크 '허용'으로 바꿔주세요.");
      }
      this.mime = pickMime();
      this.take = { id: "a" + Date.now(), meetingId, source: "rec", segments: [], secs: 0, createdAt: new Date().toISOString() };
      this.pending = 0;
      this.want = true;
      this.startSeg();
      this.rot = setInterval(() => this.rotate(), SEG_MS);
      this.meter();
      this.keepScreenOn();
    }

    startSeg() {
      const chunks = [];
      const opt = { audioBitsPerSecond: 32000 };
      if (this.mime) opt.mimeType = this.mime;
      const mr = new MediaRecorder(this.stream, opt);
      const t0 = Date.now();
      this.pending++;
      mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = async () => {
        const type = (mr.mimeType || this.mime || "audio/webm").split(";")[0];
        const blob = new Blob(chunks, { type });
        const secs = Math.round((Date.now() - t0) / 1000);
        if (blob.size > 0) {
          this.take.segments.push({ blob, mime: type, secs });
          this.take.secs += secs;
          try { await MK.takePut(this.take); } catch (e) {} // 조각마다 바로 저장
        }
        this.pending--;
        if (this.pending === 0 && this._done) this._done();
      };
      mr.start(1000);
      this.mr = mr;
    }

    rotate() {
      if (!this.want) return;
      const old = this.mr;
      this.startSeg();
      try { old.stop(); } catch (e) {}
    }

    stop() {
      return new Promise((resolve) => {
        this.want = false;
        clearInterval(this.rot);
        cancelAnimationFrame(this.raf);
        let fin = false;
        const finish = async () => {
          if (fin) return;
          fin = true;
          this._done = null;
          try { this.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
          try { this.ctx && this.ctx.close(); } catch (e) {}
          this.releaseScreen();
          this.onLevel(0);
          resolve(this.take);
        };
        this._done = finish;
        try { this.mr.stop(); } catch (e) { finish(); }
        setTimeout(finish, 4000);
      });
    }

    meter() {
      try {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = this.ctx.createMediaStreamSource(this.stream);
        const an = this.ctx.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        const buf = new Uint8Array(an.fftSize);
        const loop = () => {
          if (!this.want) return;
          an.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
          this.onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
          this.raf = requestAnimationFrame(loop);
        };
        loop();
      } catch (e) {}
    }

    async keepScreenOn() {
      try { if ("wakeLock" in navigator) this.lock = await navigator.wakeLock.request("screen"); } catch (e) {}
    }
    releaseScreen() { try { this.lock && this.lock.release(); } catch (e) {} this.lock = null; }
  }
  MK.AudioRec = AudioRec;

  /* ---------------- 받아쓰기 ---------------- */
  const blobToB64 = (blob) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });

  const fmtT = (s) => `${Math.floor(s / 60)}분 ${String(Math.round(s % 60)).padStart(2, "0")}초`;

  function promptFor(meeting, idx, total, from, to, prevTail) {
    const worship = MK.isWorship(meeting);
    return `아래 오디오는 한국어 ${worship ? "예배 설교" : "회의"} 녹음의 ${total > 1 ? `${idx}/${total}번째 부분(${fmtT(from)} ~ ${fmtT(to)})` : "전체"}이야.
들리는 말을 빠짐없이 그대로 받아써.

규칙
- 요약하거나 문장을 바꾸지 말고, 들리는 그대로 적어. 말버릇이나 반복은 자연스럽게 정리해도 돼.
- 말하는 사람이 바뀌면 줄을 바꾸고 [화자 1], [화자 2]처럼 표시해. 같은 사람은 끝까지 같은 번호를 써.${worship ? "\n- 대부분 설교자 한 사람이 말해. 한 사람만 말하면 화자 표시는 하지 마." : ""}
- 2~4문장마다 줄을 바꿔서 읽기 쉽게 해.
- 음악, 박수, 잡음은 (음악), (박수)처럼 짧게만 표시해. 알아들을 수 없는 부분은 (불명확)이라고 적어.
- 받아쓴 글 말고 다른 설명은 쓰지 마.${prevTail ? `\n\n앞부분의 마지막 내용(화자 번호를 이어서 쓸 때 참고만 해, 다시 적지 마):\n${prevTail}` : ""}

참고 정보: 제목 "${meeting.title}"${meeting.preacher ? `, 설교자 ${meeting.preacher}` : ""}${meeting.attendees && meeting.attendees.length ? `, 참석자 ${meeting.attendees.join(", ")}` : ""}`;
  }

  // 소리 조각 → 16kHz 모노 WAV 여러 개 (형식을 못 읽을 때 대비)
  async function toWavPieces(blob) {
    const ab = await blob.arrayBuffer();
    const tmp = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 16000, 16000);
    const buf = await tmp.decodeAudioData(ab);
    // 16kHz 모노로 다시 그리기
    const len = Math.ceil(buf.duration * 16000);
    const off = new OfflineAudioContext(1, len, 16000);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    const out = await off.startRendering();
    const data = out.getChannelData(0);
    const pieces = [];
    const step = WAV_PIECE_SEC * 16000;
    for (let i = 0; i < data.length; i += step) pieces.push(encodeWav(data.subarray(i, Math.min(data.length, i + step))));
    return pieces;
  }
  function encodeWav(f32) {
    const n = f32.length;
    const b = new ArrayBuffer(44 + n * 2);
    const v = new DataView(b);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, f32[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([b], { type: "audio/wav" });
  }

  async function askOne(parts, key, onChunk) {
    const r = await MK.callGemini(parts, key, onChunk, { lite: true, temperature: 0, audio: true, what: "받아쓰기" });
    return r;
  }

  // 큰 파일: Gemini 파일 올리기(Files API)
  async function uploadFile(blob, key, name) {
    const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(blob.size),
        "X-Goog-Upload-Header-Content-Type": blob.type || "audio/mpeg",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: name || "meetknot-audio" } }),
    });
    const url = start.headers.get("x-goog-upload-url");
    if (!start.ok || !url) throw new Error("UPLOAD_START");
    const up = await fetch(url, {
      method: "POST",
      headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
      body: blob,
    });
    const j = await up.json();
    let file = j.file;
    if (!file || !file.uri) throw new Error("UPLOAD_FAIL");
    for (let i = 0; i < 60 && file.state === "PROCESSING"; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      file = await (await fetch("https://generativelanguage.googleapis.com/v1beta/" + file.name, { headers: { "x-goog-api-key": key } })).json();
    }
    if (file.state === "FAILED") throw new Error("UPLOAD_FAIL");
    return file;
  }

  function audioDuration(blob) {
    return new Promise((ok) => {
      const a = document.createElement("audio");
      a.preload = "metadata";
      a.onloadedmetadata = () => { const d = a.duration; URL.revokeObjectURL(a.src); ok(isFinite(d) ? d : 0); };
      a.onerror = () => ok(0);
      a.src = URL.createObjectURL(blob);
    });
  }

  // 녹음 묶음 하나를 받아쓴다. onStep("문구", 미리보기 글)
  MK.transcribeTake = async (takeId, meeting, onStep) => {
    const key = MK.apiKey();
    const take = await MK.takeGet(takeId);
    if (!take || !take.segments.length) throw new Error("녹음 파일을 찾지 못했어요. 이미 지웠을 수 있어요.");

    // 보낼 조각 목록 만들기: {kind:"inline", blob, mime, from, to} 또는 {kind:"file", uri, mime, from, to}
    const jobs = [];
    let t = 0;
    for (const seg of take.segments) {
      let secs = seg.secs || (await audioDuration(seg.blob));
      if (seg.blob.size <= INLINE_MAX && secs <= 15 * 60) {
        jobs.push({ kind: "inline", blob: seg.blob, mime: seg.mime, from: t, to: t + secs });
      } else {
        // 큰 파일(불러온 녹음 등): 올린 뒤 10분씩 나눠 받아쓰기
        onStep && onStep("큰 녹음 파일을 올리는 중…", "");
        let file = null;
        try { file = await uploadFile(seg.blob, key, take.name); } catch (e) { file = null; }
        if (file) {
          if (!secs) secs = 3600;
          for (let s = 0; s < secs; s += 600) jobs.push({ kind: "file", uri: file.uri, mime: file.mimeType || seg.mime, from: t + s, to: t + Math.min(secs, s + 600), local: [s, Math.min(secs, s + 600)] });
        } else {
          // 올리기가 안 되면 폰에서 형식을 바꿔 4분씩
          onStep && onStep("녹음 파일을 변환하는 중…", "");
          const pieces = await toWavPieces(seg.blob);
          pieces.forEach((p, i) => jobs.push({ kind: "inline", blob: p, mime: "audio/wav", from: t + i * WAV_PIECE_SEC, to: t + Math.min(secs || (i + 1) * WAV_PIECE_SEC, (i + 1) * WAV_PIECE_SEC) }));
        }
      }
      t += secs;
    }

    const results = [];
    let tail = "";
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      const head = `AI가 받아쓰는 중… (${i + 1} / ${jobs.length})`;
      const done = results.join("\n\n");
      const show = (txt) => onStep && onStep(head, (done ? done + "\n\n" : "") + txt);
      show("");
      const prompt = promptFor(meeting, i + 1, jobs.length, j.from, j.to, tail);
      let text = "";
      if (j.kind === "file") {
        const p = `${prompt}\n\n이 오디오 파일에서 ${fmtT(j.local[0])}부터 ${fmtT(j.local[1])}까지만 받아써.`;
        text = (await askOne([{ file_data: { mime_type: j.mime, file_uri: j.uri } }, { text: p }], key, show)).text;
      } else {
        try {
          const b64 = await blobToB64(j.blob);
          text = (await askOne([{ inline_data: { mime_type: j.mime, data: b64 } }, { text: prompt }], key, show)).text;
        } catch (e) {
          if (e.message !== "BAD_AUDIO") throw e;
          // 이 형식을 못 읽으면 WAV로 바꿔서 다시
          onStep && onStep("녹음 형식을 바꾸는 중…", done);
          const pieces = await toWavPieces(j.blob);
          const sub = [];
          for (let k = 0; k < pieces.length; k++) {
            const b64 = await blobToB64(pieces[k]);
            const r = await askOne([{ inline_data: { mime_type: "audio/wav", data: b64 } }, { text: prompt }], key, (x) => show(sub.concat(x).join("\n")));
            sub.push(r.text);
          }
          text = sub.join("\n");
        }
      }
      results.push(text.trim());
      tail = text.trim().slice(-300);
    }
    return results.join("\n\n");
  };

  /* ---------------- 다른 녹음 앱 파일 불러오기 ---------------- */
  MK.importAudioFile = async (file, meetingId) => {
    const secs = Math.round(await audioDuration(file));
    const take = {
      id: "a" + Date.now(),
      meetingId,
      source: "file",
      name: file.name,
      segments: [{ blob: file, mime: file.type || "audio/mpeg", secs }],
      secs,
      createdAt: new Date().toISOString(),
    };
    await MK.takePut(take);
    return take;
  };

  /* ---------------- 녹음 듣기 (조각을 차례로 재생) ---------------- */
  let player = null;
  MK.playTake = async (takeId, onEnd) => {
    if (player) { player.pause(); player = null; onEnd && onEnd(); return false; }
    const take = await MK.takeGet(takeId);
    if (!take) return false;
    let i = 0;
    const next = () => {
      if (i >= take.segments.length) { player = null; onEnd && onEnd(); return; }
      const url = URL.createObjectURL(take.segments[i++].blob);
      player = new Audio(url);
      player.onended = () => { URL.revokeObjectURL(url); next(); };
      player.play().catch(() => { player = null; onEnd && onEnd(); });
    };
    next();
    return true;
  };
  MK.fmtMinutes = (secs) => (secs >= 60 ? Math.round(secs / 60) + "분" : secs + "초");
})();
