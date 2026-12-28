import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, ShieldCheck, AlertCircle, MoreVertical, Flag, Ban, Search, ChevronDown, Users } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useLocation, useNavigate } from "react-router-dom";
import BackButton from "../../components/BackButton";
import PlatformIcon from "../../components/PlatformIcon";
import Mascot, { mascotReact, TitlePeek } from "../../components/Mascot";
import { useStore } from "../../context/AppStore";
import { QUICK_REPLIES, maskContact } from "../../data/messages";
import type { ChatMessage, ChatThread } from "../../types";
import { t, tn, LOCALE, localized } from "../../lib/i18n";
import { PeoplePicker } from "../business/shared";

function timeLabel(at: number) { return new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }); }
function dayLabel(at: number) { return new Date(at).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "short", year: "numeric" }); }

function listTime(at: number) {
  const d = new Date(at), now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) return timeLabel(at);
  if (days === 1) return t("Yesterday");
  if (days < 7) return d.toLocaleDateString(LOCALE, { weekday: "short" });
  return d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
}

const AV_TINTS = ["#0e7c7b", "#c2462b", "#7a5bd1", "#2a7fd4", "#d48a14", "#3f8f4e"];

function initialsOf(name: string) {
  const parts = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter((p) => /^\p{L}/u.test(p));
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

function ThreadAvatar({ t, size = 30, photo, name, initials }: { t: ChatThread; size?: number; photo?: string; name?: string; initials?: boolean }) {
  if (photo) {
    return (
      <img src={photo} alt="" className="threadrow__photo"
        style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover" }} />
    );
  }
  if (t.kind === "cleaner" || initials) {
    const label = name || t.guest || "";
    const tint = AV_TINTS[[...label].reduce((h, c) => h + c.charCodeAt(0), 0) % AV_TINTS.length];
    return (
      <span className="avinit" style={{ width: size, height: size, fontSize: size * 0.38, background: tint }}>
        {initialsOf(label)}
      </span>
    );
  }
  return <PlatformIcon platform={t.platform} size={size} />;
}

// The counterparty uid on a thread, from the current user's perspective.
function otherUid(t: ChatThread, myUid: string | null): string | undefined {
  if (!t.customerId || !t.cleanerUid) return undefined;
  return t.customerId === myUid ? t.cleanerUid : t.customerId;
}

export default function Messages() {
  const { messageThreads, markThreadRead } = useStore();
  const loc = useLocation();
  // allow deep-link: /messages?thread=ID
  const initial = new URLSearchParams(loc.search).get("thread");
  const [openId, setOpenId] = useState<string | null>(initial);
  const openThread = messageThreads.find((t) => t.id === openId) || null;
  const nav = useNavigate();

  // The pager keeps this page mounted as a neighbour tab, so a later
  // /messages?thread=ID navigation must open the thread here (not just on mount).
  useEffect(() => {
    if (initial) { markThreadRead(initial); setOpenId(initial); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  function open(id: string) { markThreadRead(id); setOpenId(id); }
  function close() {
    setOpenId(null);
    // drop ?thread= so the same deep link can reopen it next time
    if (initial) nav("/messages", { replace: true });
  }

  return (
    <div className="pad">
      <div className="msgtitle">
        <h1 className="h1">{t("Messages")}</h1>
        <TitlePeek />
      </div>
      <ThreadList onOpen={open} />
      {/* Open chat is a full-screen overlay rendered into the phone frame, so it
          escapes the tab pager / pull-to-refresh height chain, the header pins,
          only messages scroll, composer sits at the very bottom. */}
      {openThread && <Thread thread={openThread} onBack={close} />}
    </div>
  );
}

function ThreadList({ onOpen }: { onOpen: (id: string) => void }) {
  const { messageThreads: allThreads, messages, pro, myUid, nameForUid, photoForUid, jobs, role, addresses, bookings } = useStore();
  const nav = useNavigate();
  // A company owner wears two hats: Business = chats with their clients,
  // Customer = chats with cleaners they booked for their own office.
  const messageThreads = useMemo(
    () => role === "business" ? allThreads.filter((th) => th.cleanerUid === myUid)
      : role === "customer" ? allThreads.filter((th) => th.kind === "guest" || th.cleanerUid !== myUid)
      : allThreads,
    [allThreads, role, myUid]
  );
  const lastMsg = useMemo(() => {
    const m = new Map<string, ChatMessage>();
    for (const x of messages) { const p = m.get(x.threadId); if (!p || x.at > p.at) m.set(x.threadId, x); }
    return m;
  }, [messages]);
  const previewOf = (th: ChatThread) => {
    const m = lastMsg.get(th.id);
    if (!m) return propOf(th) || th.subject || t("Say hello");
    const mine = m.senderUid ? m.senderUid === myUid : m.from === "host";
    const body = m.body.replace(/\s+/g, " ");
    return m.status === "failed" ? t("Not sent: {body}", { body }) : mine ? t("You: {body}", { body }) : body;
  };
  const [q, setQ] = useState("");
  const [autoOpen, setAutoOpen] = useState(false);
  // live name for a thread's counterparty (not the frozen guest field)
  const baseName = (th: ChatThread) => {
    const other = otherUid(th, myUid);
    return (other && nameForUid(other)) || th.guest || t("Chat");
  };
  const nameCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const t of messageThreads) { const n = baseName(t); c.set(n, (c.get(n) ?? 0) + 1); }
    return c;
  }, [messageThreads, jobs]); // eslint-disable-line react-hooks/exhaustive-deps
  const nameOf = (t: ChatThread) => {
    const n = baseName(t);
    const p = propOf(t);
    return (nameCounts.get(n) ?? 0) > 1 && p ? n + " · " + p.split(",")[0] : n;
  };
  const photoOf = (t: ChatThread) => {
    const other = otherUid(t, myUid);
    return other ? photoForUid(other) : undefined;
  };
  const propOf = (t: ChatThread) => {
    const job = t.jobId ? jobs.find((j) => j.id === t.jobId) : undefined;
    return job?.address || t.property || "";
  };
  // The inbox remembers the last filter, so "Unread" sticks between visits.
  const [unreadOnly, setUnreadOnlyRaw] = useState(() => localStorage.getItem("msg-unread-only") === "1");
  const setUnreadOnly = (v: boolean) => { setUnreadOnlyRaw(v); localStorage.setItem("msg-unread-only", v ? "1" : "0"); };
  const isBiz = role === "business";
  // Business inbox is organised by the worker who did (or will do) the job.
  const workerOf = (th: ChatThread) => {
    const job = th.jobId ? jobs.find((j) => j.id === th.jobId) : undefined;
    return job?.cleanerUid ? { id: job.cleanerUid, name: job.cleanerName || nameForUid(job.cleanerUid) || t("Cleaner") } : null;
  };
  const workers = useMemo(() => {
    if (!isBiz) return [];
    const m = new Map<string, { id: string; name: string; chats: number; unread: number; lastAt: number }>();
    for (const th of messageThreads) {
      const w = workerOf(th);
      if (!w) continue;
      const cur = m.get(w.id) ?? { ...w, chats: 0, unread: 0, lastAt: 0 };
      cur.chats++; if (th.unread) cur.unread++; cur.lastAt = Math.max(cur.lastAt, th.lastAt);
      m.set(w.id, cur);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [isBiz, messageThreads, jobs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [workerRaw, setWorkerRaw] = useState<string | null>(() => localStorage.getItem("biz-msg-worker") || null);
  const worker = workers.some((w) => w.id === workerRaw) ? workerRaw : null;
  const setWorker = (id: string | null) => { setWorkerRaw(id); if (id) localStorage.setItem("biz-msg-worker", id); else localStorage.removeItem("biz-msg-worker"); };
  const [pickingWorker, setPickingWorker] = useState(false);
  const workerSel = workers.find((w) => w.id === worker);
  const list = useMemo(
    () => [...messageThreads]
      .filter((t) => !unreadOnly || t.unread)
      .filter((t) => !worker || workerOf(t)?.id === worker)
      .filter((t) => (nameOf(t) + t.subject + propOf(t)).toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => b.lastAt - a.lastAt),
    [messageThreads, q, jobs, unreadOnly, worker] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const grouped = isBiz ? !worker : role !== "agent" && (pro || addresses.length >= 2);
  const groupOf = (th: ChatThread) => {
    if (isBiz) return workerOf(th)?.id ?? "";
    if (th.kind === "guest") return th.property || "";
    const job = th.jobId ? jobs.find((j) => j.id === th.jobId) : undefined;
    const booking = th.jobId ? bookings.find((b) => b.jobId === th.jobId || (!!job?.bookingId && b.id === job.bookingId)) : undefined;
    return booking?.addressNickname || job?.address.split(",")[0].trim() || th.property || "";
  };
  // list is newest first, so Map insertion order = groups by their newest thread
  const groups = useMemo(() => {
    if (!grouped) return [];
    const m = new Map<string, ChatThread[]>();
    for (const th of list) { const k = groupOf(th); m.set(k, [...(m.get(k) ?? []), th]); }
    const out = [...m.entries()].filter(([k]) => k);
    if (m.has("")) out.push(["", m.get("")!]);
    return out;
  }, [list, grouped, bookings]); // eslint-disable-line react-hooks/exhaustive-deps
  // search only surfaces once there are enough threads to warrant it
  const showSearch = messageThreads.length > 6;
  const showAuto = role === "agent" || pro;
  const row = (th: ChatThread) => {
    const name = nameOf(th);
    const at = lastMsg.get(th.id)?.at ?? th.lastAt;
    return (
      <button key={th.id} className={"threadrow" + (th.unread ? " threadrow--unread" : "")} onClick={() => onOpen(th.id)}>
        <span className="threadrow__av"><ThreadAvatar t={th} size={40} photo={photoOf(th)} name={name} initials /></span>
        <div className="threadrow__body">
          <div className="threadrow__top">
            <span className="threadrow__name">{name}</span>
            {pro && th.kind === "guest" && <span className="threadrow__plat"><PlatformIcon platform={th.platform} size={15} /></span>}
            <span className="threadrow__time">{listTime(at)}</span>
          </div>
          <div className="threadrow__bottom">
            <span className="threadrow__preview">{previewOf(th)}</span>
            {th.unread && <span className="threadrow__dot" aria-label={t("Unread")} />}
          </div>
        </div>
      </button>
    );
  };
  return (
    <>
      {messageThreads.length > 0 && (
        <div className="msgfilters">
          <button type="button" className={"msgchip" + (!unreadOnly ? " msgchip--on" : "")} aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>{t("All")}</button>
          <button type="button" className={"msgchip" + (unreadOnly ? " msgchip--on" : "")} aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>{t("Unread")}</button>
          {isBiz && workers.length > 1 && (
            <button type="button" className={"msgwho" + (worker ? " msgwho--on" : "")} onClick={() => setPickingWorker(true)}>
              {workerSel ? (
                <span className="msgwho__av">
                  {photoForUid(workerSel.id) ? <img src={photoForUid(workerSel.id)} alt="" /> : initialsOf(workerSel.name)}
                </span>
              ) : <Users size={14} />}
              <span className="msgwho__name">{workerSel ? workerSel.name.split(" ")[0] : t("All staff")}</span>
              <ChevronDown size={14} />
            </button>
          )}
          {showAuto && (
            <button type="button" className="msgpill" onClick={() => setAutoOpen(true)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4z" /></svg>
              {t("Auto send")}
            </button>
          )}
        </div>
      )}
      {showSearch && (
        <div className="msgsearch">
          <Search size={16} aria-hidden="true" />
          <input className="input" placeholder={t("Search messages")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}
      {messageThreads.length === 0 ? (
        <div className="emptyjobs">
          <Mascot mood="hello" size={96} style={{ marginBottom: 14 }} />
          <b style={{ fontSize: 16 }}>{t("No messages yet")}</b>
          <p className="sub" style={{ marginTop: 4, maxWidth: 260 }}>
            {role === "agent"
              ? t("When you accept a job, you can chat with the client here.")
              : role === "business"
                ? t("When customers book your company, their messages show up here.")
                : t("Once you book a cleaner, you can chat with them here, before and on the day.")}
          </p>
          {role === "customer" && (
            <button className="btn" style={{ width: "auto", padding: "12px 22px", marginTop: 6 }} onClick={() => nav("/book")}>{t("Book a cleaner")}</button>
          )}
        </div>
      ) : list.length === 0 && (
        <div className="emptyjobs" style={{ padding: "28px 16px" }}>
          <Mascot mood={unreadOnly && !q ? "cool" : "peekLedge"} size={64} style={{ marginBottom: 10 }} />
          <b style={{ fontSize: 15 }}>{unreadOnly && !q ? t("No unread messages") : t("No chats match your search.")}</b>
        </div>
      )}
      <div className="threadlist">
        {grouped
          ? groups.map(([k, ths]) => (
            <div key={k || "_"} style={{ display: "contents" }}>
              {k && isBiz && (() => {
                const w = workers.find((x) => x.id === k);
                const unread = ths.filter((x) => x.unread).length;
                return (
                  <button type="button" className="threadgrp threadgrp--who" onClick={() => setWorker(k)}>
                    <span className="threadgrp__av">{photoForUid(k) ? <img src={photoForUid(k)} alt="" /> : initialsOf(w?.name ?? "?")}</span>
                    <span>{w?.name ?? t("Cleaner")}</span>
                    <span className="threadgrp__count">{tn(ths.length, "{n} chat", "{n} chats")}</span>
                    {unread > 0 && <span className="threadgrp__unread">{unread}</span>}
                  </button>
                );
              })()}
              {!k && isBiz && <div className="threadgrp threadgrp--who"><span className="threadgrp__av">?</span><span>{t("Not assigned yet")}</span></div>}
              {k && !isBiz && (
                <div className="threadgrp">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>
                  <span>{k}</span>
                </div>
              )}
              <div className="threadbox">{ths.map(row)}</div>
            </div>
          ))
          : list.map(row)}
      </div>
      {autoOpen && <AutomationModal onClose={() => setAutoOpen(false)} />}
      {pickingWorker && (
        <PeoplePicker
          title={t("Whose chats?")}
          value={worker}
          allLabel={t("All staff")}
          allSub={tn(messageThreads.length, "{n} chat", "{n} chats")}
          people={workers.map((w) => ({ id: w.id, name: w.name, photo: photoForUid(w.id), sub: tn(w.chats, "{n} chat", "{n} chats"), dot: w.unread > 0 }))}
          onPick={setWorker}
          onClose={() => setPickingWorker(false)}
        />
      )}
    </>
  );
}

function Thread({ thread, onBack }: { thread: ChatThread; onBack: () => void }) {
  const { messages, addMessage, retryMessage, myUid, nameForUid, photoForUid, jobs } = useStore();
  const msgs = useMemo(
    () => messages.filter((m) => m.threadId === thread.id).sort((a, b) => a.at - b.at),
    [messages, thread.id]
  );
  const [draft, setDraft] = useState("");
  const [showQuick, setShowQuick] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [kbInset, setKbInset] = useState(0);

  // iOS keeps the layout viewport full-height when the keyboard opens, so lift
  // the chat by the hidden area to keep the composer above the keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onVV = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInset(inset > 80 ? inset : 0);
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    };
    vv.addEventListener("resize", onVV);
    vv.addEventListener("scroll", onVV);
    return () => { vv.removeEventListener("resize", onVV); vv.removeEventListener("scroll", onVV); };
  }, []);

  // keep the view pinned to the newest message
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs.length]);

  // resolve the counterparty + the linked job (for property + finished state)
  const otherId = otherUid(thread, myUid);
  const displayName = (otherId && nameForUid(otherId)) || thread.guest || t("Chat");
  const otherPhoto = otherId ? photoForUid(otherId) : undefined;
  const job = thread.jobId ? jobs.find((j) => j.id === thread.jobId) : undefined;
  const isGuest = thread.kind === "guest";
  const propertyLine = isGuest
    ? [thread.property, thread.dateRange].filter(Boolean).join(" · ")
    : job?.address || thread.property || "";
  // One thread spans every booking between the pair, so it only closes once
  // none of their bookings is still active.
  const isActive = (s: string) => s === "pending" || s === "approved" || s === "modified";
  const pairJobs = thread.customerId && thread.cleanerUid
    ? jobs.filter((j) => j.customerUid === thread.customerId && j.cleanerUid === thread.cleanerUid)
    : job ? [job] : [];
  const finished = pairJobs.length > 0 && !pairJobs.some((j) => isActive(j.status));

  // Block state for this pair: null = none, else who placed it. The server
  // refuses sends either way; this only drives the UI.
  const [block, setBlock] = useState<{ byMe: boolean } | null>(null);
  const [sheet, setSheet] = useState<null | "menu" | "block" | "report">(null);
  const failedCount = msgs.filter((m) => m.status === "failed").length;
  useEffect(() => {
    if (!otherId) return;
    let live = true;
    supabase.rpc("chat_blocks").then(({ data }) => {
      if (!live || !data) return;
      const row = (data as { thread_id: string; by_me: boolean }[]).find((r) => r.thread_id === thread.id);
      setBlock(row ? { byMe: row.by_me } : null);
    });
    return () => { live = false; };
  }, [thread.id, otherId, failedCount]);

  async function doBlock() {
    if (!otherId) return;
    const { error } = await supabase.from("user_blocks").insert({ blocked_id: otherId });
    if (!error || error.code === "23505") setBlock({ byMe: true });
    setSheet(null);
  }
  async function doUnblock() {
    if (!otherId || !myUid) return;
    const { error } = await supabase.from("user_blocks").delete().eq("blocker_id", myUid).eq("blocked_id", otherId);
    if (!error) {
      // a block the other side placed still stands, so re-read rather than clear
      const { data } = await supabase.rpc("chat_blocks");
      const row = ((data ?? []) as { thread_id: string; by_me: boolean }[]).find((r) => r.thread_id === thread.id);
      setBlock(row ? { byMe: row.by_me } : null);
    }
    setSheet(null);
  }

  function send(text: string) {
    // guests reach the host through the OTA, so contact details pass through
    const body = isGuest ? text.trim() : maskContact(text.trim());
    if (!body || finished || block) return;
    const channel = !isGuest ? "airbnb" : thread.platform === "airbnb" ? "airbnb" : thread.platform === "booking" ? "booking" : "email";
    addMessage(thread.id, { id: crypto.randomUUID(), threadId: thread.id, from: "host", senderUid: myUid ?? undefined, body, at: Date.now(), channel });
    setDraft(""); setShowQuick(false);
    mascotReact("sent");
  }

  // "mine" by author uid so both sides see their own on the right (Messenger).
  const isMine = (m: ChatMessage) => (m.senderUid ? m.senderUid === myUid : m.from === "host");

  const host = (typeof document !== "undefined" && document.querySelector(".phone")) || (typeof document !== "undefined" ? document.body : null);
  if (!host) return null;

  let lastDay = "";
  const view = (
    <div className="chatview" style={kbInset ? { bottom: kbInset } : undefined}>
      {/* fixed header — never scrolls */}
      <div className="chathead">
        <button className="chathead__back" onClick={onBack} aria-label={t("Back")}>
          <svg viewBox="0 0 24 24" width="20" height="20"><path d="M15 4 L7 12 L15 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <span className="chathead__av"><ThreadAvatar t={thread} size={40} photo={otherPhoto} name={displayName} /></span>
        <div className="chathead__meta">
          <b className="chathead__name">{displayName}</b>
          {propertyLine && <div className="chathead__sub">{propertyLine}</div>}
        </div>
        {otherId && (
          <button className="chathead__more" onClick={() => setSheet("menu")} aria-label={t("More options")}>
            <MoreVertical size={20} />
          </button>
        )}
      </div>

      <div className="chatscroll chatview__scroll" ref={scrollRef}>
        {msgs.map((m, i) => {
          const day = dayLabel(m.at);
          const sep = day !== lastDay; lastDay = day;
          const mine = isMine(m);
          // group: show the counterparty avatar only on the LAST bubble of a run
          // of their messages (Messenger style), keep alignment otherwise.
          const next = msgs[i + 1];
          const lastOfRun = !next || isMine(next) !== mine || dayLabel(next.at) !== day;
          return (
            <div key={m.id}>
              {sep && <div className="msgdaysep">{day}</div>}
              <div className={"msgrow " + (mine ? "msgrow--me" : "msgrow--them")}>
                {!mine && (
                  <span className="msgrow__av">
                    {lastOfRun ? <ThreadAvatar t={thread} size={28} photo={otherPhoto} name={displayName} /> : null}
                  </span>
                )}
                <div className={"bubble " + (mine ? "me" : "them") + (m.status ? " bubble--" + m.status : "")}>
                  {m.title && <b style={{ display: "block", marginBottom: 4 }}>{m.title}</b>}
                  <span style={{ whiteSpace: "pre-wrap" }}>{m.body}</span>
                  <div className="bubble__t">{m.status === "sending" ? t("Sending…") : timeLabel(m.at)}</div>
                </div>
              </div>
              {m.status === "failed" && (
                <button className="msgfail" onClick={() => retryMessage(thread.id, m.id)}>
                  <AlertCircle size={14} /> {t("Not sent. Tap to retry")}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {showQuick && !finished && !block && (
        <div className="quickreplies">
          {QUICK_REPLIES.map((qr, i) => <button key={i} className="quickreplies__item" onClick={() => send(qr)}>{qr}</button>)}
        </div>
      )}

      {block ? (
        <div className="chatfinished">
          {block.byMe ? (
            <>{t("You blocked {name}.", { name: displayName })} <button className="linkbtn" onClick={doUnblock}>{t("Unblock")}</button></>
          ) : t("Messaging is unavailable in this chat.")}
        </div>
      ) : finished ? (
        <div className="chatfinished">{t("This booking is finished, messaging is closed.")}</div>
      ) : (
        <>
          {!isGuest && maskContact(draft) !== draft && (
            <div className="chatguard" role="status">
              <ShieldCheck size={15} />
              <span>{t("Phone numbers, emails and links are hidden to keep you protected. Use the in-app chat and the Call button on the day.")}</span>
            </div>
          )}
          <div className="chatbar chatview__bar">
            <button className="chatbar__quick" onClick={() => setShowQuick((v) => !v)} aria-label={t("Quick replies")}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" /></svg>
            </button>
            <input className="input" placeholder={t("Message…")} value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(draft); } }} />
            <button className="chatbar__send" onClick={() => send(draft)} disabled={!draft.trim()} aria-label={t("Send")}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3.4 20.6 21 12 3.4 3.4 3 10l12 2-12 2Z" /></svg>
            </button>
          </div>
        </>
      )}

      {sheet === "menu" && (
        <div className="modal__backdrop" onClick={() => setSheet(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={t("Chat options")} onClick={(e) => e.stopPropagation()}>
            <div className="sheetlist">
              <button className="sheetlist__item" onClick={() => setSheet("report")}><Flag size={18} /> {t("Report {name}", { name: displayName })}</button>
              {block?.byMe ? (
                <button className="sheetlist__item" onClick={doUnblock}><Ban size={18} /> {t("Unblock {name}", { name: displayName })}</button>
              ) : (
                <button className="sheetlist__item sheetlist__item--danger" onClick={() => setSheet("block")}><Ban size={18} /> {t("Block {name}", { name: displayName })}</button>
              )}
              <button className="sheetlist__item sheetlist__item--muted" onClick={() => setSheet(null)}>{t("Cancel")}</button>
            </div>
          </div>
        </div>
      )}
      {sheet === "block" && (
        <div className="modal__backdrop" onClick={() => setSheet(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={t("Block {name}", { name: displayName })} onClick={(e) => e.stopPropagation()}>
            <b style={{ fontSize: 16 }}>{t("Block {name}?", { name: displayName })}</b>
            <p className="sub">{t("Neither of you will be able to send messages in this chat. They are not notified. Existing bookings are not cancelled.")}</p>
            <button className="btn danger" onClick={doBlock}>{t("Block")}</button>
            <div style={{ height: 8 }} />
            <button className="btn secondary" onClick={() => setSheet(null)}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      {sheet === "report" && otherId && (
        <ReportSheet reportedId={otherId} threadId={thread.id} name={displayName} onClose={() => setSheet(null)}
          onBlock={block?.byMe ? undefined : () => setSheet("block")} />
      )}
    </div>
  );
  return createPortal(view, host);
}

const REPORT_REASONS: { id: string; label: string }[] = localized(() => [
  { id: "harassment", label: t("Harassment or abuse") },
  { id: "inappropriate", label: t("Inappropriate content") },
  { id: "scam", label: t("Scam or fraud") },
  { id: "off_platform", label: t("Asking to pay or talk outside the app") },
  { id: "spam", label: t("Spam") },
  { id: "other", label: t("Something else") },
]);

function ReportSheet({ reportedId, threadId, name, onClose, onBlock }: {
  reportedId: string; threadId: string; name: string; onClose: () => void; onBlock?: () => void;
}) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "dup" | "error">("idle");
  const [reportId, setReportId] = useState("");

  async function submit() {
    if (!reason) return;
    setState("sending");
    const { data, error } = await supabase.from("user_reports").insert({ reported_id: reportedId, thread_id: threadId, reason, details: details.trim() }).select("id").maybeSingle();
    if (data?.id) setReportId(String(data.id));
    setState(!error ? "done" : error.code === "23505" ? "dup" : "error");
  }

  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={t("Report {name}", { name })} onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 8 }}>
          <b style={{ fontSize: 16 }}>{t("Report {name}", { name })}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {state === "done" || state === "dup" ? (
          <>
            <p className="sub" style={{ marginTop: 0 }}>
              {state === "done"
                ? t("Thanks. Our team reviews every report, including the messages in this chat. We don't tell them who reported.")
                : t("You already have an open report about {name}. Our team is reviewing it.", { name })}
            </p>
            {state === "done" && reportId && (
              <div className="tiny muted" style={{ marginBottom: 12, fontFamily: "monospace" }}>{t("Report")} #{reportId.slice(0, 8).toUpperCase()}</div>
            )}
            {onBlock && <button className="btn danger" onClick={onBlock}>{t("Block {name}", { name })}</button>}
            <div style={{ height: 8 }} />
            <button className="btn secondary" onClick={onClose}>{t("Done")}</button>
          </>
        ) : (
          <>
            <p className="sub" style={{ marginTop: 0 }}>{t("What's wrong? Our team sees this chat's messages when reviewing.")}</p>
            <div className="reasonlist" role="radiogroup">
              {REPORT_REASONS.map((r) => (
                <label key={r.id} className={"reasonlist__item" + (reason === r.id ? " is-on" : "")}>
                  <input type="radio" name="report-reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
                  {r.label}
                </label>
              ))}
            </div>
            <textarea className="input" style={{ minHeight: 90, resize: "vertical", marginTop: 10 }} maxLength={1000}
              placeholder={t("Add details (optional)")} value={details} onChange={(e) => setDetails(e.target.value)} />
            {state === "error" && <div className="note" style={{ color: "var(--red)", marginTop: 8 }}>{t("Report not sent. Check your connection and try again.")}</div>}
            <div style={{ height: 12 }} />
            <button className="btn" disabled={!reason || state === "sending"} onClick={submit}>{state === "sending" ? t("Sending…") : t("Send report")}</button>
          </>
        )}
      </div>
    </div>
  );
}

function AutomationModal({ onClose }: { onClose: () => void }) {
  const { autoMessageTemplate, setAutoMessageTemplate } = useStore();
  const [tpl, setTpl] = useState(autoMessageTemplate);
  return (
    <div className="modal__backdrop" onClick={onClose}>
      <div className="modal tall" role="dialog" aria-modal="true" aria-label={t("Auto message on booking")} onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ marginBottom: 8 }}>
          <b style={{ fontSize: 16 }}>{t("Auto message on booking")}</b>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        <p className="sub" style={{ marginTop: 0 }}>{t("Sent automatically when a booking is created. Use {guest}, {property}, {date}, {cleaner}.")}</p>
        <textarea className="input" style={{ minHeight: 160, resize: "vertical" }} value={tpl} onChange={(e) => setTpl(e.target.value)} />
        <div style={{ height: 12 }} />
        <button className="btn" onClick={() => { setAutoMessageTemplate(tpl); onClose(); }}>{t("Save template")}</button>
      </div>
    </div>
  );
}
