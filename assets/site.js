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
  }
  return { load: load, nowKST: nowKST, dayLabel: dayLabel, esc: esc, norm: norm, header: header };
})();
