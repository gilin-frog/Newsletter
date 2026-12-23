/* 공통 도우미: 데이터 읽기, 한국 시간 날짜, 글자 처리 */
var Site = (function () {
  function load(name) {
    return fetch("data/" + name + ".json?t=" + Date.now()).then(function (r) {
      if (!r.ok) throw new Error(name + " " + r.status);
      return r.json();
    });
  }
  // 한국 시간 기준 오늘 날짜 "2026-12-17"과 지금 시각 "14:05"
  function nowKST() {
    var d = new Date(Date.now() + 9 * 3600 * 1000);
    var iso = d.toISOString();
    return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
  }
  var DOW = ["일", "월", "화", "수", "목", "금", "토"];
  function dayLabel(iso, today) {
    var d = new Date(iso + "T00:00:00Z");
    var md = (d.getUTCMonth() + 1) + "." + d.getUTCDate();
    var diff = Math.round((d - new Date(today + "T00:00:00Z")) / 86400000);
    var name = diff === 0 ? "오늘" : diff === 1 ? "내일" : DOW[d.getUTCDay()];
    return { name: name, md: md, dow: DOW[d.getUTCDay()] };
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // 제목 비교용: 공백·기호 제거, 소문자
  function norm(s) {
    return String(s || "").toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, "").replace(/[\s:·\-–—,.!?'"~]/g, "");
  }
  // 모든 페이지 공통 상단 메뉴. 메뉴를 바꾸려면 여기만 고치면 된다.
  var MENU = [
    ["index.html", "오늘 극장에서"],
    ["releases.html", "개봉 일정"],
    ["cards.html", "카드 보관함"],
    ["passport.html", "내 Passport"]
  ];
  function header(current) {
    var el = document.getElementById("top");
    if (!el) return;
    el.className = "topbar";
    el.innerHTML = '<div class="wrap"><a class="brand" href="index.html">이번 주에 뭐볼까…</a>' +
      '<nav class="nav" aria-label="주요 메뉴">' + MENU.map(function (m) {
        return '<a href="' + m[0] + '"' + (m[0] === current ? ' class="on" aria-current="page"' : "") + ">" + m[1] + "</a>";
      }).join("") + "</nav>" +
      '<a class="checkbtn' + (current === "checkin.html" ? " on" : "") + '" href="checkin.html">관람 체크</a></div>';
    // 휴대폰에서 메뉴가 옆으로 넘칠 때, 지금 페이지 메뉴가 보이도록 옆으로 밀어 둔다
    var nav = el.querySelector(".nav"), on = el.querySelector(".nav a.on");
    if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - 16);
  }

  // 모든 페이지 맨 아래 데이터 출처 (TMDB 약관상 출처 문구 필수)
  function credits() {
    if (document.getElementById("credits")) return;
    var f = document.createElement("footer");
    f.id = "credits";
    f.className = "credits";
    f.innerHTML = '<span>영화 정보: <a href="https://www.kobis.or.kr" target="_blank" rel="noopener">KOBIS</a> · ' +
      '<a href="https://www.themoviedb.org" target="_blank" rel="noopener">TMDB</a><br>' +
      'This product uses the TMDB API but is not endorsed or certified by TMDB.</span>' +
      '<button type="button" class="rp-foot" data-report>오류 신고</button>';
    document.body.appendChild(f);
  }
  // 오류 리포트: [data-report]를 누르면 필요한 파일(Firebase, records.js, report.js)을 불러와 창을 연다
  function loadScript(src) {
    return new Promise(function (ok, fail) {
      if (document.querySelector('script[src^="' + src.split("?")[0] + '"]')) return ok();
      var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s);
    });
  }
  // Firebase와 records.js가 없는 페이지에서 필요할 때만 불러온다
  function ensureRecords() {
    var fb = "https://www.gstatic.com/firebasejs/9.23.0/firebase-";
    var chain = window.firebase ? Promise.resolve() :
      loadScript(fb + "app-compat.js").then(function () { return loadScript(fb + "auth-compat.js"); }).then(function () { return loadScript(fb + "firestore-compat.js"); });
    return chain.then(function () { return window.Records ? null : loadScript("assets/records.js?v=261223d"); });
  }
  function openReport(el) {
    ensureRecords()
      .then(function () { return window.Report ? null : loadScript("assets/report.js?v=261222b"); })
      .then(function () { var d = el.dataset; Report.open({ film: d.film, theater: d.theater, date: d.date, time: d.time }, el); })
      .catch(function () { alert("오류 리포트 창을 열지 못했어요. 잠시 뒤 다시 눌러 주세요."); });
  }
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-report]");
    if (el) { e.preventDefault(); openReport(el); }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", credits);
  else setTimeout(credits, 0);
  return { load: load, nowKST: nowKST, dayLabel: dayLabel, esc: esc, norm: norm, header: header, ensureRecords: ensureRecords };
})();
