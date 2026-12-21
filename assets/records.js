/* 관람 기록: Google 로그인 + Firebase(Firestore)에 저장
   저장 위치: users/{내 uid}/visits/{기록 id}  (기존 개봉 일정의 '찜'과 같은 프로젝트, 같은 로그인)
   기록 하나: { date, theater, film, format, gv, rating, note, createdAt, updatedAt } */
var Records = (function () {
  var CONFIG = {
    apiKey: "AIzaSyAhD8xXRMNNXArGyKF2SeJJ1eStztXa-CQ",
    authDomain: "wtwcinema-b92a8.firebaseapp.com",
    projectId: "wtwcinema-b92a8",
    storageBucket: "wtwcinema-b92a8.firebasestorage.app",
    messagingSenderId: "1059041455640",
    appId: "1:1059041455640:web:e993ff709bee140827dd6d"
  };
  var auth = null, db = null, user = null, listeners = [];

  function init() {
    if (auth) return;
    firebase.initializeApp(CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
    auth.onAuthStateChanged(function (u) {
      user = u;
      topAuth(u);
      listeners.forEach(function (fn) { fn(u); });
    });
  }
  function onUser(fn) { init(); listeners.push(fn); }
  function signIn() { init(); return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
  function signOut() { return auth.signOut(); }
  function col() { return db.collection("users").doc(user.uid).collection("visits"); }

  function explain(e) {
    if (e && e.code === "permission-denied") {
      return "저장 권한이 없습니다. Firebase 콘솔의 Firestore 규칙에서 users/{uid}/visits 쓰기를 허용해야 합니다. (운영 가이드 참고)";
    }
    return (e && e.message) || String(e);
  }

  // 날짜순(오래된 것부터)으로 정렬하고 카드 번호 Z-001… 를 붙여 돌려준다
  function list() {
    return col().get().then(function (snap) {
      var rows = [];
      snap.forEach(function (d) { var v = d.data(); v.id = d.id; rows.push(v); });
      rows.sort(function (a, b) {
        return (a.date || "").localeCompare(b.date || "") ||
          ((a.createdAt && a.createdAt.seconds) || 0) - ((b.createdAt && b.createdAt.seconds) || 0);
      });
      rows.forEach(function (r, i) { r.no = "Z-" + String(i + 1).padStart(3, "0"); });
      return rows;
    });
  }
  function get(id) { return col().doc(id).get().then(function (d) { return d.exists ? Object.assign({ id: d.id }, d.data()) : null; }); }
  function save(rec, id) {
    var now = firebase.firestore.FieldValue.serverTimestamp();
    var data = {
      date: rec.date, theater: rec.theater, film: rec.film, format: rec.format || "디지털",
      gv: !!rec.gv, rating: rec.rating || null, note: rec.note || "", updatedAt: now
    };
    if (id) return col().doc(id).set(data, { merge: true }).then(function () { return id; });
    data.createdAt = now;
    return col().add(data).then(function (ref) { return ref.id; });
  }
  function remove(id) { return col().doc(id).delete(); }

  // 상단 메뉴의 관람 체크 오른쪽에 로그인/로그아웃 표시 (모양은 topbar.css의 .auth-bar)
  function topAuth(u) {
    var w = document.querySelector("#top .wrap");
    if (!w) return;
    var el = w.querySelector(".auth-bar");
    if (!el) { el = document.createElement("div"); el.className = "auth-bar"; w.appendChild(el); }
    el.innerHTML = u
      ? (u.photoURL ? '<img class="auth-avatar" src="' + Site.esc(u.photoURL) + '" alt="">' : "") +
        '<span class="auth-name">' + Site.esc(u.displayName || u.email) + "</span>" +
        '<button type="button" class="auth-btn signed-in" data-signout>로그아웃</button>'
      : '<button type="button" class="auth-btn" data-signin>로그인</button>';
  }
  // 예전에 페이지 안에 보이던 로그인 상태 줄. 이제 상단 메뉴에 있으므로 비워 둔다.
  function whoHTML(u) { return ""; }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-signin]")) signIn().catch(function (err) { alert(explain(err)); });
    if (e.target.closest("[data-signout]")) signOut();
  });
  var GATE = '<div class="gate"><strong>로그인이 필요해요</strong><p>관람 기록은 내 Google 계정에만 저장됩니다. 개봉 일정의 찜 목록과 같은 계정이에요.</p>' +
    '<button type="button" class="btn dark" data-signin>Google로 로그인</button></div>';

  return { onUser: onUser, signIn: signIn, list: list, get: get, save: save, remove: remove, explain: explain, whoHTML: whoHTML, GATE: GATE };
})();
