"use client";

import { useRef, useState } from "react";
import { downloadMol, loadMolfile, loadSmiles, notify, useWorkspace } from "@/store/workspace";
import { Icon } from "./ui";

export function SmilesBar() {
  const smiles = useWorkspace((s) => s.smiles);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const value = draft ?? smiles;

  const submit = () => {
    if (draft === null || draft.trim() === smiles) {
      setDraft(null);
      return;
    }
    if (loadSmiles(draft)) setDraft(null);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(smiles);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      notify("Copying is blocked in this browser. Select the text instead.", "error");
    }
  };

  const open = async (f: File | undefined) => {
    if (!f) return;
    const text = await f.text();
    // an SDF holds several records: take the first
    loadMolfile(text.split("$$$$")[0]);
    if (file.current) file.current.value = "";
  };

  return (
    <footer className="dock smiles-bar z-40 flex items-center gap-1 border-t pl-4 pr-2">
      <label htmlFor="smiles" className="shrink-0 font-bold text-signal">
        SMILES
      </label>
      <button type="button" className="smiles-help" popoverTarget="smiles-info" aria-label="What is SMILES?" title="What is SMILES?">
        <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <circle cx="10" cy="10" r="8" />
          <path d="M10 9v5" strokeLinecap="round" />
          <circle cx="10" cy="6" r="1" fill="currentColor" stroke="none" />
        </svg>
      </button>
      <div id="smiles-info" popover="auto" className="float" role="note" aria-label="About SMILES">
        <h2>Simplified Molecular Input Line Entry System</h2>
        <p>SMILES describes how atoms connect using a single line of text. For example, <code>CCO</code> represents ethanol.</p>
        <p>Paste a string here and press <kbd>Enter</kbd> to replace the current model, or copy the string to share its structure.</p>
      </div>
      <form
        className="min-w-0 flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          id="smiles"
          className="field code !min-h-9  text-[13.5px]"
          value={latticeOn ? "" : value}
          disabled={latticeOn}
          placeholder={latticeOn ? "Lattice mode" : "Paste a SMILES string and press Enter, e.g. CC(=O)Oc1ccccc1C(=O)O"}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft !== null && draft.trim() === "" && setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setDraft(null);
              e.currentTarget.blur();
            }
          }}
          data-testid="smiles"
        />
      </form>
      {draft !== null && draft.trim() !== smiles && (
        <button className="ctl ctl-solid" onClick={submit} data-testid="smiles-load">
          Build in 3D
        </button>
      )}
      <button className="ctl !px-2" onClick={copy} disabled={!smiles || latticeOn} aria-label={copied ? "Copied" : "Copy SMILES"} title="Copy SMILES">
        {copied ? <Icon.check /> : <Icon.copy />}
      </button>
      <button className="ctl !px-2 max-sm:hidden" onClick={downloadMol} disabled={!smiles || latticeOn} aria-label="Export MOL" title="Download as a MOL file">
        <Icon.download /><span className="max-md:hidden">Export MOL</span>
      </button>
      <button className="ctl !px-2 max-sm:hidden" onClick={() => file.current?.click()} aria-label="Import a MOL or SDF file" title="Open a MOL or SDF file">
        <Icon.upload /><span className="max-md:hidden">Import</span>
      </button>
      <input ref={file} type="file" accept=".mol,.sdf,.mdl,chemical/x-mdl-molfile" className="hidden" onChange={(e) => void open(e.target.files?.[0])} />
    </footer>
  );
}
