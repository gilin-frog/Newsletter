/* 오류 리포트 (테스트 버전): 디자인 캔버스 '오류 신고 시안' 그대로.
   - 모든 페이지 맨 아래 '오류 신고', 오늘 극장에서 각 회차의 '정보가 틀렸어요'에서 열린다 ([data-report]).
   - 로그인한 사람만 보낼 수 있다. 하루 5번, 600자까지 (지금은 브라우저에서만 막음, 서버 제한은 7단계).
   - 저장: reports/{id} = { uid, kind, field, page, part, film, theater, date, time, url, device, text, status, createdAt }
           users/{uid}/report_log/{YYYY-MM-DD} = { n }  (하루 개수 세기)
   이 파일은 site.js가 처음 '오류 신고'를 누를 때 불러온다. Firebase가 없는 페이지면 여기서 불러온다. */
var Report = (function () {
  var MAX_LEN = 600, PER_DAY = 5;
  var KINDS = ["상영 정보 오류", "영화 정보 오류", "페이지 기능 이상", "기타"];
  var FIELDS = ["제목", "감독", "개봉일", "상영시간", "장르", "포스터", "기타"];   // '영화 정보 오류'의 세부
  var PAGES = {
    "오늘 극장에서": ["상영 시간표", "극장 정보 (주소·홈페이지)", "특별전", "필터·검색"],
    "개봉 일정": ["영화 정보", "리뷰 링크", "장르 필터·검색", "내 Pick"],
    "카드 보관함": ["영화 카드", "극장·특별전 카드", "카드 연결"],
    "내 Passport": ["도장", "여행기록", "관람 기록", "영화 추천 버튼"],
    "관람 체크": ["극장 선택", "별점", "한줄평", "저장"],
    "영화 추천": ["받은 추천", "보내기", "설정"],
    "내 ID": ["ID 정하기", "ID 변경"],
    "기타": []
  };
  var FILE_PAGE = { "index.html": "오늘 극장에서", "": "오늘 극장에서", "releases.html": "개봉 일정", "cards.html": "카드 보관함",
    "passport.html": "내 Passport", "checkin.html": "관람 체크", "recs.html": "영화 추천", "me.html": "내 ID" };
  var st = null, root = null, listening = false;

  function esc(s) { return Site.esc(s); }
  function thisPage() { return FILE_PAGE[location.pathname.split("/").pop() || "index.html"] || "기타"; }
  function device() {
    var u = navigator.userAgent;
    var os = /iPhone|iPad/.test(u) ? "iPhone" : /Android/.test(u) ? "Android" : /Mac OS X/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : "기타";
    var br = /Edg\//.test(u) ? "Edge" : /SamsungBrowser/.test(u) ? "삼성 인터넷" : /CriOS|Chrome\//.test(u) ? "Chrome" : /Firefox|FxiOS/.test(u) ? "Firefox" : /Safari/.test(u) ? "Safari" : "기타";
    return os + " · " + br;
  }
  function today() { return Site.nowKST().date; }

  function style() {
    if (document.getElementById("rp-style")) return;
    var s = document.createElement("style");
    s.id = "rp-style";
    s.textContent =
      ".rp-ov[hidden]{display:none}.rp-ov{position:fixed;inset:0;z-index:100;background:rgba(11,11,11,.55);display:flex;align-items:flex-start;justify-content:center;padding:72px 16px;overflow-y:auto}" +
      ".rp{width:480px;max-width:100%;background:#fff;border:2px solid #0B0B0B;border-top:6px solid var(--yellow,#FFD60A);box-shadow:6px 6px 0 #0B0B0B;font-family:var(--sans);color:#0B0B0B}" +
      ".rp-h{display:flex;align-items:center;justify-content:space-between;padding:12px 8px 4px 24px}.rp-h h2{font-size:20px;font-weight:700;margin:0}" +
      ".rp-x{width:44px;height:44px;border:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#0B0B0B}" +
      ".rp-b{padding:12px 24px 24px;display:flex;flex-direction:column;gap:16px}" +
      ".rp-lg{font-size:13px;font-weight:700;margin-bottom:8px}" +
      ".rp-chips{display:flex;flex-wrap:wrap;gap:6px}.rp-chips button{min-height:40px;padding:0 12px;border:2px solid #0B0B0B;background:#fff;font:400 13px var(--sans);color:#0B0B0B;cursor:pointer}" +
      ".rp-chips button[aria-pressed=true]{background:#0B0B0B;color:var(--yellow,#FFD60A);font-weight:700}" +
      ".rp-info{background:#F5F4EF;padding:12px 14px;display:grid;grid-template-columns:56px 1fr;row-gap:6px;column-gap:8px;font-size:13px;align-items:center}" +
      ".rp-info .k{color:#5C5C5C}.rp-info .t{grid-column:1/-1;font-size:12px;font-weight:700;color:#3D3D3D}" +
      ".rp-info select{min-height:44px;border:2px solid #0B0B0B;border-radius:0;padding:0 8px;font:400 13px var(--sans);background:#fff;color:#0B0B0B}" +
      ".rp textarea{width:100%;box-sizing:border-box;border:2px solid #0B0B0B;border-radius:0;padding:10px 12px;font:400 15px var(--sans);line-height:1.5;resize:vertical;min-height:110px}" +
      ".rp-cnt{display:block;text-align:right;font:400 12px var(--mono);color:#5C5C5C;margin-top:4px}" +
      ".rp-f{display:flex;align-items:center;justify-content:space-between;gap:12px}.rp-f span{font-size:12px;color:#5C5C5C}" +
      ".rp-send{min-height:48px;padding:0 28px;border:2px solid #0B0B0B;background:#0B0B0B;color:var(--yellow,#FFD60A);font:700 15px var(--sans);cursor:pointer;flex:none}" +
      ".rp-send:disabled{opacity:.4;cursor:default}.rp-err{color:#C8102E;font-size:13px}" +
      ".rp-done{padding:28px 24px 24px;display:flex;flex-direction:column;gap:16px}.rp-done h2{font-size:24px;margin:0}.rp-done p{margin:0;font-size:15px;color:#3D3D3D;line-height:1.6}" +
      ".rp-sum{border-top:2px solid #0B0B0B;border-bottom:2px solid #0B0B0B;padding:12px 0;display:grid;grid-template-columns:56px 1fr;row-gap:6px;font-size:13px}.rp-sum .k{color:#5C5C5C}" +
      ".rp-more{min-height:44px;border:0;background:transparent;font:700 14px var(--sans);text-decoration:underline;cursor:pointer;color:#0B0B0B}" +
      "@media (max-width:560px){.rp-ov{padding:0;align-items:flex-end}.rp{width:100%;box-shadow:none;border-left:0;border-right:0;border-bottom:0;max-height:92vh;overflow-y:auto}" +
      ".rp-f{flex-direction:column-reverse;align-items:stretch}.rp-send{width:100%}.rp-f span{text-align:center}}" +
      ".rp-link{background:transparent;border:0;padding:12px 0;margin:-12px 0;font:400 12px var(--sans);color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}";
    document.head.appendChild(s);
  }

  function chips(list, cur, name) {
    return '<div class="rp-chips">' + list.map(function (k) {
      return '<button type="button" data-rp-' + name + '="' + esc(k) + '" aria-pressed="' + (k === cur) + '">' + esc(k) + "</button>";
    }).join("") + "</div>";
  }
  function head(title) {
    return '<div class="rp-h"><h2 id="rp-t">' + title + '</h2><button type="button" class="rp-x" data-rp-close aria-label="닫기">' +
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></div>';
  }
  function show(lastFocus) {
    if (!root) {
      root = document.createElement("div");
      root.className = "rp-ov";
      root.addEventListener("click", onClick);
      root.addEventListener("input", onInput);
      root.addEventListener("change", onInput);
      document.body.appendChild(root);
    }
    root.hidden = false;
    paint();
    var t = root.querySelector("textarea, button");
    if (t) t.focus();
  }
  function close() { if (root) root.hidden = true; if (st && st.from) st.from.focus(); }

  function paint() {
    var u = st.user, box;
    if (!u) {
      box = head("오류 리포트") + '<div class="rp-b"><p style="margin:0;font-size:15px;line-height:1.6">오류 리포트는 로그인한 뒤 보낼 수 있어요. 관람 기록과 같은 Google 계정이에요.</p>' +
        '<div class="rp-f"><span></span><button type="button" class="rp-send" data-rp-login>로그인</button></div></div>';
    } else if (st.done) {
      box = '<div class="rp-done"><h2 id="rp-t">접수되었습니다</h2><p>접수해주신 사항 확인 후 반영하겠습니다.</p>' +
        '<div class="rp-sum"><span class="k">종류</span><span>' + esc(st.kind + (st.field ? " · " + st.field : "")) + "</span>" +
        (st.ctx.theater ? '<span class="k">회차</span><span>' + esc([st.ctx.theater, st.ctx.film, st.ctx.time].filter(Boolean).join(" · ")) + "</span>" : '<span class="k">페이지</span><span>' + esc(st.page + (st.part ? " · " + st.part : "")) + "</span>") +
        '</div><button type="button" class="rp-send" data-rp-close>닫기</button><button type="button" class="rp-more" data-rp-again>하나 더 알려주기</button></div>';
    } else {
      var parts = (PAGES[st.page] || []).concat(["기타"]);
      var c = st.ctx;
      box = head("오류 리포트") + '<div class="rp-b">' +
        '<div><div class="rp-lg">무엇이 문제인가요?</div>' + chips(KINDS, st.kind, "kind") + "</div>" +
        (st.kind === "영화 정보 오류" ? '<div><div class="rp-lg">어떤 정보가 틀렸나요?</div>' + chips(FIELDS, st.field, "field") + "</div>" : "") +
        '<div class="rp-info"><span class="t">함께 보내는 정보</span>' +
        '<label class="k" for="rp-page">페이지</label><select id="rp-page">' + Object.keys(PAGES).map(function (p) { return "<option" + (p === st.page ? " selected" : "") + ">" + esc(p) + "</option>"; }).join("") + "</select>" +
        '<label class="k" for="rp-part">세부</label><select id="rp-part">' + parts.map(function (p) { return "<option" + (p === st.part ? " selected" : "") + ">" + esc(p) + "</option>"; }).join("") + "</select>" +
        (c.theater || c.film ? '<span class="k">회차</span><span>' + esc([c.theater, c.film, (c.date || "").slice(5).replace("-", ".") + (c.time ? " " + c.time : "")].filter(Boolean).join(" · ")) + "</span>" : "") +
        '<span class="k">기기</span><span>' + esc(device()) + "</span></div>" +
        '<label><div class="rp-lg">오류 상세</div><textarea id="rp-text" maxlength="' + MAX_LEN + '" placeholder="무엇이 어떻게 틀렸는지 알려 주세요">' + esc(st.text) + '</textarea><span class="rp-cnt" id="rp-cnt">' + st.text.length + " / " + MAX_LEN + "</span></label>" +
        (st.err ? '<div class="rp-err" role="alert">' + esc(st.err) + "</div>" : "") +
        '<div class="rp-f"><span>오류는 하루 ' + PER_DAY + "번까지 접수 가능합니다. 개인정보를 입력하지 마세요.</span>" +
        '<button type="button" class="rp-send" data-rp-send' + (st.busy || !st.text.trim() ? " disabled" : "") + ">보내기</button></div></div>";
    }
    root.innerHTML = '<div class="rp" role="dialog" aria-modal="true" aria-labelledby="rp-t">' + box + "</div>";
  }

  function onInput(e) {
    if (e.target.id === "rp-text") {
      st.text = e.target.value.slice(0, MAX_LEN);
      root.querySelector("#rp-cnt").textContent = st.text.length + " / " + MAX_LEN;
      root.querySelector("[data-rp-send]").disabled = st.busy || !st.text.trim();
    } else if (e.target.id === "rp-page" && e.type === "change") {
      st.page = e.target.value; st.part = (PAGES[st.page] || [])[0] || "기타"; paint();
    } else if (e.target.id === "rp-part") st.part = e.target.value;
  }
  function onClick(e) {
    if (e.target === root || e.target.closest("[data-rp-close]")) return close();
    var b;
    if ((b = e.target.closest("[data-rp-kind]"))) { st.kind = b.dataset.rpKind; if (st.kind !== "영화 정보 오류") st.field = ""; else if (!st.field) st.field = FIELDS[0]; return paint(); }
    if ((b = e.target.closest("[data-rp-field]"))) { st.field = b.dataset.rpField; return paint(); }
    if (e.target.closest("[data-rp-login]")) return Records.signIn().catch(function (err) { alert(Records.explain(err)); });
    if (e.target.closest("[data-rp-again]")) { st.done = false; st.text = ""; return paint(); }
    if (e.target.closest("[data-rp-send]")) send();
  }
  function send() {
    st.busy = true; st.err = ""; paint();
    Records.sendReport({
      kind: st.kind, field: st.field || "", page: st.page, part: st.part || "",
      film: st.ctx.film || "", theater: st.ctx.theater || "", date: st.ctx.date || "", time: st.ctx.time || "",
      url: location.pathname + location.search, device: device(), text: st.text.trim()
    }, today(), PER_DAY).then(function () { st.done = true; })
      .catch(function (err) { st.err = err && err.code === "limit" ? "오늘은 " + PER_DAY + "번을 모두 보냈어요. 내일 다시 보내 주세요." : Records.explain(err); })
      .then(function () { st.busy = false; paint(); });
  }

  // ctx = { film, theater, date, time } (회차에서 열 때)
  function open(ctx, from) {
    style();
    ctx = ctx || {};
    var page = thisPage();
    st = { ctx: ctx, page: page, part: ctx.theater ? "상영 시간표" : (PAGES[page] || [])[0] || "기타",
      kind: ctx.theater ? "상영 정보 오류" : "페이지 기능 이상", field: "", text: "", user: null, done: false, busy: false, err: "", from: from };
    st.user = Records.currentUser();
    if (!listening) { listening = true; Records.onUser(function (u) { if (!st) return; st.user = u; if (root && !root.hidden) paint(); }); }
    show();
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && root && !root.hidden) close(); });
  return { open: open };
})();
