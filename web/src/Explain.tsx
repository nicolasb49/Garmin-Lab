import { useEffect, useState, useRef } from "react";
import { Sparkles } from "lucide-react";
import { api } from "./model";
import { Modal } from "./components";
import { type Report, type Focus, Answer } from "./Answer";
import { recordUse } from "./recordUse";

export function Explain({
  focus,
  label = "Explain this",
}: {
  focus: Focus;
  label?: string;
}) {
  const [active, show] = useState(false);
  const [result, set] = useState<Report>();
  const [error, fail] = useState("");
  const generation = useRef(0);
  const key = JSON.stringify(focus);
  useEffect(() => {
    generation.current++;
    show(false);
  }, [key]);
  async function open() {
    const id = ++generation.current;
    show(true);
    recordUse("explain");
    fail("");
    set(undefined);
    try {
      const report = await api<Report>("analyst/explain", "POST", focus);
      if (id === generation.current) set(report);
    } catch (e) {
      if (id === generation.current) fail((e as Error).message);
    }
  }
  return (
    <>
      <button className="link explain" onClick={open}>
        <Sparkles size={15} />
        {label}
      </button>
      {active && (
        <Modal close={() => show(false)}>
          <h2>
            {result?.answer?.language === "de"
              ? "Dein Vergleich"
              : "About this comparison"}
          </h2>
          {error ? (
            <p role="alert">{error}</p>
          ) : result ? (
            <Answer report={result} source="explain" />
          ) : (
            <p role="status">
              Reading the selected measurements with your local analyst…
            </p>
          )}
          {result?.notice && (
            <a href="#settings" className="link">
              Local analyst settings
            </a>
          )}
        </Modal>
      )}
    </>
  );
}
