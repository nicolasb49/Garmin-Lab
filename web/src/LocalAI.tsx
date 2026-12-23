import { useEffect, useState } from "react";
import { Cpu } from "lucide-react";
import { api } from "./model";

type Preferences = {
  enabled: boolean;
  weekly: boolean;
  journal: boolean;
  context: number;
  idle: number;
  language: "de" | "en";
};
type Status = {
  state: string;
  available: boolean;
  model: string;
  settings: Preferences;
};
export function LocalAI() {
  const [info, update] = useState<Status>(),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  async function read() {
    try {
      update(await api<Status>("analyst/settings"));
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  useEffect(() => {
    void read();
  }, []);
  async function save(change: Partial<Preferences>) {
    if (!info || busy) return;
    const settings = { ...info.settings, ...change };
    update({ ...info, settings });
    setBusy(true);
    setNotice("");
    try {
      await api("analyst/settings", "PUT", settings);
      setNotice("Saved on this Mac.");
      await read();
    } catch (e) {
      update(info);
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function check() {
    setBusy(true);
    setNotice("Checking a synthetic example…");
    try {
      await read();
      const r = await api<{
        elapsed: number;
        notice: string;
        example: string;
      }>("analyst/check", "POST");
      setNotice(
        r.notice || "Example completed in " + r.elapsed + " s. " + r.example,
      );
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const p = info?.settings;
  return (
    <section className="panel form local-ai">
      <div className="section-title">
        <h2>Local analyst</h2>
        <Cpu size={21} />
      </div>
      {p && info ? (
        <>
          <strong>
            {info.model} · {info.state}
          </strong>
          <p>
            Runs on this Mac through Ollama. Only selected evidence is shared
            with the model. There is no cloud fallback.
          </p>
          {(
            [
              ["enabled", "Enable local AI"],
              ["weekly", "Prepare a review each week"],
              ["journal", "Include excerpts from matching journal notes"],
            ] as const
          ).map(([field, text]) => (
            <label
              key={field}
              style={{ display: "flex", alignItems: "center", gap: 9 }}
            >
              <input
                type="checkbox"
                checked={p[field]}
                disabled={busy}
                onChange={(e) => void save({ [field]: e.target.checked })}
              />
              {text}
            </label>
          ))}
          <small>
            When enabled, up to three short notes can inform explanations,
            including archived reviews. Check-in notes and GPS tracks stay out.
          </small>
          <div className="formgrid">
            <label>
              Charts and weekly summaries
              <select
                value={p.language}
                disabled={busy}
                onChange={(e) =>
                  void save({
                    language: e.target.value as Preferences["language"],
                  })
                }
              >
                <option value="de">Deutsch</option>
                <option value="en">English</option>
              </select>
              <small>Ask follows the language of your question.</small>
            </label>
            <label>
              Context tokens
              <select
                value={p.context}
                onChange={(e) => void save({ context: Number(e.target.value) })}
                disabled={busy}
              >
                <option>4096</option>
                <option>8192</option>
              </select>
            </label>
            <label>
              Unload after
              <select
                value={p.idle}
                disabled={busy}
                onChange={(e) => void save({ idle: Number(e.target.value) })}
              >
                {[0, 2, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n ? n + " min" : "Each answer"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            className="secondary"
            disabled={!p.enabled || busy}
            onClick={check}
          >
            Test with sample data
          </button>
        </>
      ) : (
        !notice && <p>Checking Ollama…</p>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
