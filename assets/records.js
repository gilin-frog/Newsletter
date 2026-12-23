/* 관람 기록: Google 로그인 + Firebase(Firestore)에 저장
   저장 위치: users/{내 uid}/visits/{기록 id}  (기존 개봉 일정의 '찜'과 같은 프로젝트, 같은 로그인)
   기록 하나: { date, theater, film, time, format, gv, rating, note, createdAt, updatedAt }
   내 ID: users/{uid}/profile/main = { handle, handleChangedAt }
          handles/{ID} = { uid }  (같은 ID를 두 사람이 못 쓰게 하는 목록) */
var Records = (function () {
  var CONFIG = {
    apiKey: "AIzaSyAhD8xXRMNNXArGyKF2SeJJ1eStztXa-CQ",
    authDomain: "wtwcinema-b92a8.firebaseapp.com",
    projectId: "wtwcinema-b92a8",
    storageBucket: "wtwcinema-b92a8.firebasestorage.app",
    messagingSenderId: "1059041455640",
    appId: "1:1059041455640:web:e993ff709bee140827dd6d"
  };
  var auth = null, db = null, user = null, listeners = [], profile = null;

  var ready = false;
  function init() {
    if (auth) return;
    firebase.initializeApp(CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
    auth.onAuthStateChanged(function (u) {
      user = u;
      ready = true;
      profile = null;
      topAuth(u);
      if (u) getProfile().then(function () { topAuth(u); }).catch(function () {});
      listeners.forEach(function (fn) { fn(u); });
    });
  }
  // 로그인 상태가 이미 정해진 뒤에 등록해도 바로 한 번 알려 준다
  function onUser(fn) { init(); listeners.push(fn); if (ready) fn(user); }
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
      date: rec.date, theater: rec.theater, film: rec.film, format: rec.home ? "" : (rec.format || "디지털"), home: !!rec.home,
      time: rec.time || "", gv: !!rec.gv, rating: rec.rating || null, note: rec.note || "", updatedAt: now
    };
    if (rec.recommended) data.recommended = true;
    // 목록에 없는 영화를 TMDB에서 골랐을 때만 붙는다
    if (rec.tmdb_id) { data.tmdb_id = rec.tmdb_id; data.poster = rec.poster || ""; data.year = rec.year || ""; }
    if (id) return col().doc(id).set(data, { merge: true }).then(function () { return id; });
    data.createdAt = now;
    return col().add(data).then(function (ref) { return ref.id; });
  }
  // 오류 리포트: reports/{id} 에 남기고, 하루 개수는 users/{uid}/report_log/{날짜} 로 센다
  function sendReport(data, day, perDay) {
    if (!user) return Promise.reject(new Error("로그인이 필요해요."));
    var log = db.collection("users").doc(user.uid).collection("report_log").doc(day);
    return log.get().then(function (d) {
      var n = d.exists ? (d.data().n || 0) : 0;
      if (n >= perDay) { var e = new Error("limit"); e.code = "limit"; throw e; }
      var b = db.batch();
      b.set(db.collection("reports").doc(), Object.assign({ uid: user.uid, status: "새로", createdAt: firebase.firestore.FieldValue.serverTimestamp() }, data));
      b.set(log, { n: n + 1 }, { merge: true });
      return b.commit();
    });
  }
  function currentUser() { init(); return user; }
  // 개봉 일정의 내 Pick: users/{uid}/picks/mypicks = { picks: {영화ID: true}, updatedAt }
  // 개봉 일정의 내 Pick: users/{uid} 한 문서의 picks 칸 (ID와 같은 문서라 페이지마다 한 번만 읽는다)
  function getPicks() { return getProfile().then(function (p) { return p.picks || {}; }); }
  function savePicks(picks) {
    return getProfile().then(function () {
      if (profile) profile.picks = picks;
      return meRef().update({ picks: picks, picksUpdatedAt: firebase.firestore.FieldValue.serverTimestamp() });
    });
  }
  function remove(id) { return col().doc(id).delete(); }

  // ---- 내 ID ----
  var HANDLE_RE = /^[a-z0-9_\uac00-\ud7a3]{3,15}$/;
  var RESERVED = ["admin", "administrator", "root", "system", "official", "support", "help", "staff", "moderator",
    "claude", "tmdb", "kobis", "newsletter", "passport", "cinephile", "null", "undefined", "me",
    "관리자", "운영자", "운영진", "시네필", "뭐볼까", "이번주에뭐볼까", "공식"];
  var CHANGE_DAYS = 30;
  // 내 정보는 users/{uid} 문서 하나에 모은다: { v, handle, handleChangedAt, picks, picksUpdatedAt }
  // 예전 위치(profile/main, picks/mypicks)에 있던 것은 처음 한 번만 옮겨 온다.
  function meRef() { return db.collection("users").doc(user.uid); }
  var profileP = null, profileUid = null;
  function getProfile(fresh) {
    if (!fresh && profileP && profileUid === user.uid) return profileP;
    profileUid = user.uid;
    var me = meRef();
    profileP = me.get().then(function (d) {
      if (d.exists && d.data().v) return d.data();
      return Promise.all([me.collection("profile").doc("main").get(), me.collection("picks").doc("mypicks").get()]).then(function (old) {
        var p = old[0].exists ? old[0].data() : {}, k = old[1].exists ? old[1].data() : {};
        var doc = { v: 1, picks: k.picks || {} };
        if (p.handle) { doc.handle = p.handle; doc.handleChangedAt = p.handleChangedAt || firebase.firestore.FieldValue.serverTimestamp(); }
        return me.set(doc).then(function () { return me.get(); }).then(function (d2) { return d2.data(); });
      });
    }).then(function (data) { profile = data || {}; return profile; });
    profileP.catch(function () { profileP = null; });
    return profileP;
  }
  function normHandle(h) { return String(h || "").trim().replace(/^@/, "").toLowerCase(); }
  // 형식 검사: 문제가 있으면 이유를, 없으면 ""를 돌려준다
  function checkHandle(h) {
    if (h.length < 3 || h.length > 15) return "ID는 3~15자로 정해 주세요.";
    if (!HANDLE_RE.test(h)) return "한글, 영문, 숫자, 밑줄(_)만 쓸 수 있어요.";
    if (RESERVED.indexOf(h) >= 0) return "사이트에서 쓰는 이름이라 ID로 쓸 수 없어요.";
    return "";
  }
  function changedMs(p) {
    var t = p && p.handleChangedAt;
    return t ? (t.toMillis ? t.toMillis() : (t.seconds ? t.seconds * 1000 : 0)) : 0;
  }
  // 다음에 ID를 바꿀 수 있는 날 (지금 바꿀 수 있으면 null)
  function nextChange(p) {
    var ms = changedMs(p);
    if (!p || !p.handle || !ms) return null;
    var next = ms + CHANGE_DAYS * 86400000;
    return next > Date.now() ? new Date(next) : null;
  }
  function setHandle(raw) {
    var h = normHandle(raw), err = checkHandle(h);
    if (err) return Promise.reject(new Error(err));
    return getProfile(true).then(function (p) {
      if (p.handle === h) return h;
      var next = nextChange(p);
      if (next) throw new Error("ID는 30일에 한 번 바꿀 수 있어요. " + next.toISOString().slice(0, 10) + "부터 바꿀 수 있습니다.");
      var ref = db.collection("handles").doc(h);
      return ref.get().then(function (d) {
        if (d.exists && d.data().uid !== user.uid) throw new Error("이미 누군가 쓰고 있는 ID예요.");
        var b = db.batch();
        b.update(meRef(), { handle: h, handleChangedAt: firebase.firestore.FieldValue.serverTimestamp() });
        b.set(ref, { uid: user.uid, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
        if (p.handle) b.delete(db.collection("handles").doc(p.handle));
        return b.commit().then(function () { return getProfile(true); }).then(function () { topAuth(user); return h; });
      });
    }).catch(function (e) {
      if (e && e.code === "permission-denied") throw new Error("ID 저장 권한이 없습니다. Firestore 규칙에 handles 부분을 추가해야 합니다.");
      throw e;
    });
  }

  // 상단 메뉴의 관람 체크 오른쪽에 로그인/로그아웃 표시 (모양은 topbar.css의 .auth-bar)
  function topAuth(u) {
    var w = document.querySelector("#top .wrap");
    if (!w) return;
    var el = w.querySelector(".auth-bar");
    if (!el) { el = document.createElement("div"); el.className = "auth-bar"; w.appendChild(el); }
    el.innerHTML = u
      ? (u.photoURL ? '<img class="auth-avatar" src="' + Site.esc(u.photoURL) + '" alt="">' : "") +
        (profile && profile.handle
          ? '<a class="auth-name auth-id" href="me.html">@' + Site.esc(profile.handle) + "</a>"
          : profile ? '<a class="auth-name auth-setid" href="me.html">ID 정하기</a>'
          : '<span class="auth-name">' + Site.esc(u.displayName || u.email) + "</span>") +
        '<button type="button" class="auth-btn signed-in" data-signout>로그아웃</button>'
      : '<button type="button" class="auth-btn" data-signin>로그인</button>';
  }
  // 예전에 페이지 안에 보이던 로그인 상태 줄. 이제 상단 메뉴에 있으므로 비워 둔다.
  function whoHTML(u) { return ""; }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-signin]")) signIn().catch(function (err) { alert(explain(err)); });
    if (e.target.closest("[data-signout]")) signOut();
  });
  // 집에서 본 영화: 극장 목록 맨 위의 '방구석 1열'. 극장 도장·방문 극장 수에는 넣지 않는다
  var HOME = "방구석 1열";
  function isHome(v) { return !!(v && (v.home || v.theater === HOME)); }
  var GATE = '<div class="gate"><strong>로그인이 필요해요</strong><p>관람 기록은 내 Google 계정에만 저장됩니다. 개봉 일정의 찜 목록과 같은 계정이에요.</p>' +
    '<button type="button" class="btn dark" data-signin>Google로 로그인</button></div>';

  // ---- 영화 추천 (익명, 테스트 1단계: 서버 기능 없이) ----
  // recs_pool/{uid}          = { on }       받기를 켠 사람 목록 (uid만, 이름 없음)
  // users/{받는 uid}/inbox/{id} = { film, phrase, note, sentAt, read }  보낸 사람 정보는 저장하지 않음
  // users/{내 uid}/sent/{id}    = { film, phrase, note, sentAt }        하루 3번 제한 확인용 (id는 받은 쪽 inbox와 같다)
  // alias_of/{uid}             = { alias }   보낸 사람 표시용 무작위 이름. 나만 읽고, 한 번 정하면 못 바꾼다
  // users/{내 uid}/blocks/{alias}            차단한 보낸 사람. 규칙이 이 사람의 추천을 막는다
  // rec_reports/{id}           신고 (운영자만 Firebase 콘솔에서 봄)
  // rec_seen/{id}              받은 사람이 그 영화를 보러 갔다는 표시. 보낸 사람만 읽을 수 있다
  var PHRASES = ["극장에서 꼭 보세요", "혼자 보기 좋아요", "마지막 장면이 오래 남아요", "필름 상영이면 더 좋아요"];
  var SEND_PER_DAY = 3;
  function ts(t) { return t ? (t.toMillis ? t.toMillis() : (t.seconds || 0) * 1000) : 0; }
  function recvOn() {
    return db.collection("recs_pool").doc(user.uid).get().then(function (d) { return d.exists && !!d.data().on; });
  }
  function setRecv(on) {
    var ref = db.collection("recs_pool").doc(user.uid);
    return on ? ref.set({ on: true }) : ref.delete();
  }
  function inbox() {
    return db.collection("users").doc(user.uid).collection("inbox").get().then(function (snap) {
      var rows = [];
      snap.forEach(function (d) { var v = d.data(); v.id = d.id; rows.push(v); });
      return rows.sort(function (a, b) { return ts(b.sentAt) - ts(a.sentAt); });
    });
  }
  function markRead(id) { return db.collection("users").doc(user.uid).collection("inbox").doc(id).set({ read: true }, { merge: true }); }
  function dropRec(id) { return db.collection("users").doc(user.uid).collection("inbox").doc(id).delete(); }
  function sentToday() {
    var today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    return db.collection("users").doc(user.uid).collection("sent").get().then(function (snap) {
      var n = 0;
      snap.forEach(function (d) {
        var t = ts(d.data().sentAt);
        if (t && new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10) === today) n++;
      });
      return n;
    });
  }
  var aliasP = null, aliasUid = null;
  function myAlias() {
    if (aliasP && aliasUid === user.uid) return aliasP;
    aliasUid = user.uid;
    var ref = db.collection("alias_of").doc(user.uid);
    aliasP = ref.get().then(function (d) {
      if (d.exists && d.data().alias) return d.data().alias;
      var abc = "abcdefghijklmnopqrstuvwxyz0123456789", a = "";
      var r = new Uint8Array(20); (window.crypto || window.msCrypto).getRandomValues(r);
      for (var i = 0; i < 20; i++) a += abc[r[i] % abc.length];
      return ref.set({ alias: a, createdAt: firebase.firestore.FieldValue.serverTimestamp() }).then(function () { return a; });
    });
    aliasP.catch(function () { aliasP = null; });
    return aliasP;
  }
  function blockRec(x) {
    if (!x.from) return Promise.reject(new Error("예전에 받은 추천이라 보낸 사람을 차단할 수 없어요. 지우기만 할 수 있어요."));
    var me = db.collection("users").doc(user.uid);
    return me.collection("blocks").doc(x.from).set({ at: firebase.firestore.FieldValue.serverTimestamp() }).then(function () {
      return me.collection("inbox").where("from", "==", x.from).get();
    }).then(function (snap) {
      var b = db.batch(); snap.forEach(function (d) { b.delete(d.ref); }); return b.commit();
    });
  }
  function reportRec(x) {
    return db.collection("rec_reports").add({
      reporter: user.uid, from: x.from || "", g: x.g || "", film: x.film || "", phrase: x.phrase || "", note: x.note || "",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }).then(function () { return x.g ? null : x.from ? blockRec(x) : dropRec(x.id); });
  }
  // 관람 체크한 영화가 받은 추천에 있으면 '보러 갔어요'로 표시하고, 보낸 사람에게 알린다
  function markWatched(film) {
    var key = Site.norm(film || "");
    var fromInbox = inbox().then(function (rows) {
      var hit = rows.filter(function (x) { return !x.watched && Site.norm(x.film || "") === key; });
      return Promise.all(hit.map(function (x) {
        return db.collection("users").doc(user.uid).collection("inbox").doc(x.id).set({ watched: true, read: true }, { merge: true }).then(function () {
          return db.collection("rec_seen").doc(x.id).set({ at: firebase.firestore.FieldValue.serverTimestamp() }).catch(function () {});
        });
      })).then(function () { return hit.length > 0; });
    }).catch(function () { return false; });
    // 친구 그룹에서 다른 사람이 추천한 영화를 봤으면 그 추천에도 '보러 갔어요'를 남긴다
    var fromGroups = Promise.all([myGroups(), mySentIds()]).then(function (r) {
      var mine = r[1];
      return Promise.all(r[0].map(function (g) {
        return groupRecs(g.id).then(function (recs) {
          var hit = recs.filter(function (x) { return !mine[x.id] && Site.norm(x.film || "") === key; });
          return Promise.all(hit.map(function (x) {
            return db.collection("rec_seen").doc(x.id).set({ at: firebase.firestore.FieldValue.serverTimestamp(), g: g.id }).catch(function () {});
          })).then(function () { return hit.length > 0; });
        });
      }));
    }).then(function (a) { return a.some(Boolean); }).catch(function () { return false; });
    return Promise.all([fromInbox, fromGroups]).then(function (a) { return a[0] || a[1]; });
  }
  // 내가 보낸 추천 중 누군가 보러 간 것 (아직 안 알린 것만 new로 센다)
  function sentSeen() {
    var sent = db.collection("users").doc(user.uid).collection("sent");
    return sent.get().then(function (snap) {
      var rows = []; snap.forEach(function (d) { var v = d.data(); v.id = d.id; rows.push(v); });
      rows = rows.filter(function (v) { return v.from || v.g; }).sort(function (a, b) { return ts(b.sentAt) - ts(a.sentAt); }).slice(0, 30);
      return Promise.all(rows.map(function (v) {
        if (v.seen) return v;
        return db.collection("rec_seen").doc(v.id).get().then(function (d) { v.newSeen = d.exists; return v; }).catch(function () { return v; });
      }));
    }).then(function (rows) {
      var fresh = rows.filter(function (v) { return v.newSeen; });
      return Promise.all(fresh.map(function (v) { return sent.doc(v.id).set({ seen: true }, { merge: true }); })).then(function () {
        return { total: rows.filter(function (v) { return v.seen || v.newSeen; }).length, fresh: fresh.map(function (v) { return v.film; }) };
      });
    });
  }
  // ---- 친구 그룹 (초대 링크로 모인 사람끼리 익명 추천) ----
  // groups/{gid}            = { name, owner, members[uid], code, createdAt }  멤버만 읽음
  // groups/{gid}/recs/{id}  = { film, phrase, note, sentAt }  보낸 사람은 저장하지 않음 (내 sent에 같은 id로 남김)
  var GROUP_MIN = 4, GROUP_MAX = 20;
  function randCode(n) {
    var abc = "abcdefghjkmnpqrstuvwxyz23456789", s = "", r = new Uint8Array(n);
    (window.crypto || window.msCrypto).getRandomValues(r);
    for (var i = 0; i < n; i++) s += abc[r[i] % abc.length];
    return s;
  }
  function myGroups() {
    return db.collection("groups").where("members", "array-contains", user.uid).get().then(function (snap) {
      var rows = []; snap.forEach(function (d) { var v = d.data(); v.id = d.id; rows.push(v); });
      return rows.sort(function (a, b) { return ts(b.createdAt) - ts(a.createdAt); });
    });
  }
  function createGroup(name) {
    name = String(name || "").trim().slice(0, 30);
    if (!name) return Promise.reject(new Error("그룹 이름을 적어 주세요."));
    var ref = db.collection("groups").doc();
    return ref.set({ name: name, owner: user.uid, members: [user.uid], code: randCode(12), createdAt: firebase.firestore.FieldValue.serverTimestamp() })
      .then(function () { return ref.id; });
  }
  function joinGroup(gid, code) {
    // joins.{내 uid} 에 초대 코드를 적어야 규칙이 들여보내 준다 (코드를 모르면 못 들어옴)
    var up = { members: firebase.firestore.FieldValue.arrayUnion(user.uid) };
    up["joins." + user.uid] = code;
    return db.collection("groups").doc(gid).update(up)
      .catch(function (e) {
        if (e && (e.code === "permission-denied" || e.code === "not-found")) throw new Error("초대 링크가 맞지 않거나 그룹이 가득 찼어요. 초대한 친구에게 새 링크를 받아 주세요.");
        throw e;
      });
  }
  function leaveGroup(gid) { return db.collection("groups").doc(gid).update({ members: firebase.firestore.FieldValue.arrayRemove(user.uid) }); }
  function groupRecs(gid) {
    return db.collection("groups").doc(gid).collection("recs").get().then(function (snap) {
      var rows = []; snap.forEach(function (d) { var v = d.data(); v.id = d.id; v.g = gid; rows.push(v); });
      return rows.sort(function (a, b) { return ts(b.sentAt) - ts(a.sentAt); });
    });
  }
  function mySentIds() {
    return db.collection("users").doc(user.uid).collection("sent").get().then(function (snap) {
      var ids = {}; snap.forEach(function (d) { ids[d.id] = true; }); return ids;
    });
  }
  function dropGroupRec(gid, id) { return db.collection("groups").doc(gid).collection("recs").doc(id).delete(); }
  function sendGroupRec(g, film, phrase, note) {
    note = String(note || "").trim().slice(0, 80);
    if (!film) return Promise.reject(new Error("보낼 영화를 골라 주세요."));
    if (phrase && PHRASES.indexOf(phrase) < 0) phrase = "";
    if ((g.members || []).length < GROUP_MIN) return Promise.reject(new Error(GROUP_MIN + "명이 모이면 보낼 수 있어요."));
    return sentToday().then(function (n) {
      if (n >= SEND_PER_DAY) throw new Error("오늘은 " + SEND_PER_DAY + "번 모두 보냈어요. 내일 다시 보낼 수 있어요.");
      var id = db.collection("rec_seen").doc().id, now = firebase.firestore.FieldValue.serverTimestamp();
      var b = db.batch();
      b.set(db.collection("groups").doc(g.id).collection("recs").doc(id), { film: film, phrase: phrase, note: note, sentAt: now });
      b.set(db.collection("users").doc(user.uid).collection("sent").doc(id), { film: film, phrase: phrase, note: note, sentAt: now, g: g.id });
      return b.commit();
    });
  }

  // 받기를 켠 사람 중 무작위 한 명(나 제외)에게 보낸다. 아무도 없으면 테스트로 나에게 보낸다.
  // 받는 사람이 나를 차단했으면 규칙이 거절하므로, 다른 사람에게 다시 시도한다.
  function sendRec(film, phrase, note) {
    note = String(note || "").trim().slice(0, 40);
    if (!film) return Promise.reject(new Error("보낼 영화를 골라 주세요."));
    if (PHRASES.indexOf(phrase) < 0) return Promise.reject(new Error("한마디를 골라 주세요."));
    var sent = 0;
    return sentToday().then(function (n) {
      sent = n;
      if (n >= SEND_PER_DAY) throw new Error("오늘은 " + SEND_PER_DAY + "번 모두 보냈어요. 내일 다시 보낼 수 있어요.");
      return Promise.all([db.collection("recs_pool").get(), myAlias()]);
    }).then(function (r) {
      var ids = [], from = r[1];
      r[0].forEach(function (d) { if (d.data().on && d.id !== user.uid) ids.push(d.id); });
      for (var i = ids.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = ids[i]; ids[i] = ids[j]; ids[j] = x; }
      var tries = ids.length ? ids.slice(0, 5) : [user.uid];
      function attempt(k) {
        var to = tries[k];
        var id = db.collection("rec_seen").doc().id;
        var now = firebase.firestore.FieldValue.serverTimestamp();
        var b = db.batch();
        b.set(db.collection("users").doc(to).collection("inbox").doc(id), { film: film, phrase: phrase, note: note, sentAt: now, read: false, from: from });
        b.set(db.collection("users").doc(user.uid).collection("sent").doc(id), { film: film, phrase: phrase, note: note, sentAt: now, from: from });
        return b.commit().then(function () { return { toSelf: to === user.uid, left: SEND_PER_DAY - sent - 1 }; }, function (e) {
          if (e && e.code === "permission-denied" && k + 1 < tries.length) return attempt(k + 1);
          if (e && e.code === "permission-denied" && ids.length) throw new Error("지금은 보낼 수 있는 관객이 없어요. 잠시 뒤 다시 시도해 주세요.");
          throw e;
        });
      }
      return attempt(0);
    }).catch(function (e) {
      if (e && e.code === "permission-denied") throw new Error("추천 보내기 권한이 없습니다. Firestore 규칙에 영화 추천 부분을 추가해야 합니다.");
      throw e;
    });
  }

  return { sendReport: sendReport, currentUser: currentUser, getPicks: getPicks, savePicks: savePicks, onUser: onUser, signIn: signIn, list: list, get: get, save: save, remove: remove, explain: explain, whoHTML: whoHTML, GATE: GATE,
    HOME: HOME, isHome: isHome, PHRASES: PHRASES, SEND_PER_DAY: SEND_PER_DAY, recvOn: recvOn, setRecv: setRecv, inbox: inbox, markRead: markRead, dropRec: dropRec, blockRec: blockRec, reportRec: reportRec, markWatched: markWatched, sentSeen: sentSeen, sentToday: sentToday, sendRec: sendRec,
    myGroups: myGroups, createGroup: createGroup, joinGroup: joinGroup, leaveGroup: leaveGroup, groupRecs: groupRecs, mySentIds: mySentIds,
    dropGroupRec: dropGroupRec, sendGroupRec: sendGroupRec, GROUP_MIN: GROUP_MIN, GROUP_MAX: GROUP_MAX,
    getProfile: getProfile, setHandle: setHandle, checkHandle: checkHandle, normHandle: normHandle, nextChange: nextChange };
})();
