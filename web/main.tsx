import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ArrowUp,
  ArrowUpRight,
  PanelLeft,
  FileText,
  Plus,
  ChevronDown,
  ChevronRight,
  Layers,
  MessageSquare,
  Copy,
  X,
  Check,
} from "lucide-react";
import "./style.css";

type Section = { id: string; title: string; path: string; text?: string };
type Project = { id: string; sections: Section[] };
type Turn = { question: string; answer: string; source?: Section };
const display = (id: string) =>
  id.replace(/[-_]/g, " ").replace(/\b\w/g, (x) => x.toUpperCase());
async function get(path: string, options?: RequestInit) {
  const res = await fetch("/api/" + path, options);
  if (!res.ok) throw Error("Request failed");
  return res.json();
}
function App() {
  const [data, setData] = useState<{
    projects: Project[];
    mode: string;
    stale: boolean;
  }>();
  const [error, setError] = useState(false);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const refresh = () =>
      get("projects")
        .then((value) => {
          setData(value);
          setError(false);
        })
        .catch(() => setError(true));
    refresh();
    const timer = setInterval(refresh, 10000);
    window.addEventListener("refreshCatalog", refresh);
    const update = () => setHash(location.hash);
    window.addEventListener("hashchange", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("refreshCatalog", refresh);
      window.removeEventListener("hashchange", update);
    };
  }, []);
  if (error && !data)
    return <p>Cannot connect to Folio. Check the API and refresh.</p>;
  if (!data) return <p>Opening library…</p>;
  if (!data.projects.length)
    return (
      <p>
        No projects indexed. Add Markdown files inside a project folder and wait
        for indexing.
      </p>
    );
  const [id, part] = hash.slice(1).split("/");
  const project = data.projects.find((p) => p.id === id) ?? data.projects[0];
  return (
    <Workspace
      key={project.id}
      {...data}
      project={project}
      part={id === project.id ? part : undefined}
    />
  );
}

function Workspace({
  projects,
  project,
  stale,
  mode,
  part,
}: {
  projects: Project[];
  project: Project;
  stale: boolean;
  mode: string;
  part?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(false);
  async function memory(note?: Record<string, FormDataEntryValue>) {
    setSaving(true);
    setFailure(false);
    try {
      const response = await fetch(
        "/api/" +
          project.id +
          "/decisions" +
          (note ? "" : "/" + section?.id.split("#").pop()),
        {
          method: note ? "POST" : "DELETE",
          headers: { "Content-Type": "application/json" },
          body: note ? JSON.stringify(note) : undefined,
        },
      );
      if (!response.ok) throw Error();
      setEditing(false);
      window.dispatchEvent(new Event("refreshCatalog"));
      if (note) location.hash = link(await response.json());
      else close();
    } catch {
      setFailure(true);
    } finally {
      setSaving(false);
    }
  }
  const [open, setOpen] = useState(innerWidth > 760);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [section, setSection] = useState<Section>();
  const [copied, setCopied] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const files = [...new Set(project.sections.map((s) => s.path))];
  const name = display(project.id);
  const link = (s: Section) =>
    "#" + project.id + "/" + encodeURIComponent(s.id);
  const close = () => {
    location.hash = project.id;
  };
  const hideMobile = () => {
    if (innerWidth <= 760) setOpen(false);
  };
  useEffect(() => {
    let active = true;
    setSection(undefined);
    setCopied(false);
    if (part)
      get(project.id + "/section?id=" + part)
        .then((s) => {
          if (active) setSection(s);
        })
        .catch(() => {
          if (active)
            setSection({
              title: "Section unavailable",
              path: "",
              id: "",
              text: "Browse the current sources to find this passage.",
            });
        });
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEditing(false);
        if (part) close();
        hideMobile();
      }
    };
    document.addEventListener("keydown", escape);
    return () => {
      active = false;
      document.removeEventListener("keydown", escape);
    };
  }, [part]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, busy]);
  async function ask(value: string) {
    const question = value.trim();
    if (!question || busy) return;
    setBusy(true);
    setText("");
    hideMobile();
    setTurns((t) => [...t, { question, answer: "Searching sources…" }]);
    try {
      const answer = await get(project.id + "/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      setTurns((t) => [...t.slice(0, -1), { question, ...answer }]);
    } catch {
      setTurns((t) => [
        ...t.slice(0, -1),
        {
          question,
          answer: "Search failed. Check the connection and try again.",
        },
      ]);
      setText(question);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }
  return (
    <div className="shell">
      {open && (
        <>
          <div className="veil" onClick={() => setOpen(false)} />
          <aside>
            <div className="brand">
              <BookOpen size={29} /> Folio
            </div>
            <label>
              <Layers size={18} />
              <select
                aria-label="Project"
                value={project.id}
                onChange={(e) => (location.hash = e.target.value)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {display(p.id)}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} />
            </label>
            <button
              className="new"
              disabled={busy}
              onClick={() => {
                setTurns([]);
                setText("");
                hideMobile();
                input.current?.focus();
              }}
            >
              <Plus size={18} />
              New chat
            </button>
            <button
              onClick={() => {
                hideMobile();
                setEditing(true);
                setFailure(false);
              }}
            >
              <BookOpen size={17} />
              Save decision
            </button>
            {stale && (
              <p role="alert">Index refresh failed. Showing older sources.</p>
            )}
            <h3>
              Sources <span>{files.length}</span>
            </h3>
            <nav>
              {files.map((f) => (
                <details key={f}>
                  <summary>
                    <FileText size={17} />
                    {f}
                    <ChevronRight size={14} />
                  </summary>
                  {project.sections
                    .filter((s) => s.path === f)
                    .map((s) => (
                      <a key={s.id} href={link(s)} onClick={hideMobile}>
                        {s.title}
                      </a>
                    ))}
                </details>
              ))}
            </nav>
            <small>
              <i />
              {mode} search · {project.sections.length} sections
            </small>
          </aside>
        </>
      )}
      <main>
        <header>
          <button aria-label="Toggle sidebar" onClick={() => setOpen(!open)}>
            <PanelLeft size={19} />
          </button>
          {name}
          <ChevronRight size={14} /> <span>Chat</span>
        </header>
        <article>
          {turns.length === 0 ? (
            <div className="welcome">
              <img src="/book.svg" width="172" height="114" alt="" />
              <h1>Ask about {name}</h1>
              <p>
                Find answers with citations from {files.length} project{" "}
                {files.length === 1 ? "file" : "files"}.
              </p>
              <div className="suggestions">
                {files.slice(0, 3).map((f) => {
                  const s = project.sections.find((x) => x.path === f)!;
                  return (
                    <button key={f} onClick={() => ask(s.title)}>
                      <MessageSquare size={16} />
                      {s.title}
                      <ArrowUpRight size={16} />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="thread">
              {turns.map((t, i) => (
                <div key={i}>
                  <div className="question">{t.question}</div>
                  <strong>
                    <BookOpen size={18} />
                    Folio
                  </strong>
                  <p>{t.answer}</p>
                  {t.source && (
                    <a className="cite" href={link(t.source)}>
                      <FileText size={16} />
                      {t.source.path} · {t.source.title}
                      <ArrowUpRight size={16} />
                    </a>
                  )}
                </div>
              ))}
              <div ref={end} />
            </div>
          )}
        </article>
        <footer>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
          >
            <input
              aria-label="Question"
              ref={input}
              placeholder={"Ask about " + name + "…"}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={1000}
            />
            <button aria-label="Send question" disabled={busy || !text.trim()}>
              <ArrowUp size={21} />
            </button>
          </form>
          <small>
            Answers quote your sources. Each question is searched independently.
          </small>
        </footer>
      </main>
      {editing && (
        <div className="overlay">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Project decision"
          >
            <header>
              Decision · {name}
              <button
                aria-label="Cancel"
                disabled={saving}
                onClick={() => setEditing(false)}
              >
                <X />
              </button>
            </header>
            <form
              className="note"
              onSubmit={(e) => {
                e.preventDefault();
                memory(Object.fromEntries(new FormData(e.currentTarget)));
              }}
            >
              <input
                required
                autoFocus
                name="title"
                placeholder="Decision title"
                maxLength={120}
              />
              <textarea
                required
                name="text"
                placeholder="What did we decide and why?"
                maxLength={1600}
              />
              <small>
                Saved in this project and searchable by connected agents. Omit
                secrets.
              </small>
              {failure && <p role="alert">Could not save this decision.</p>}
              <button disabled={saving}>Save to {name}</button>
            </form>
          </section>
        </div>
      )}
      {part && (
        <div className="overlay" onClick={close}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Source"
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <FileText size={18} />
              {section?.path}
              <button aria-label="Close" onClick={close}>
                <X size={20} />
              </button>
            </header>
            <h2>{section?.title}</h2>
            <p>{section?.text}</p>
            {section?.path === "@memory/Decisions" && (
              <button
                disabled={saving}
                onClick={() => {
                  if (confirm("Delete this saved decision?")) memory();
                }}
              >
                Delete decision
              </button>
            )}
            {failure && <p role="alert">Could not update this decision.</p>}
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(location.href);
                setCopied(true);
              }}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? "Copied" : "Copy section link"}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
