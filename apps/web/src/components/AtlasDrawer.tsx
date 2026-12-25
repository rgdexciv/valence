"use client";

import { useMemo, useState } from "react";
import { searchAtlas } from "@/wasm/engine";
import { deleteFromLibrary, loadSmiles, openLibraryItem, saveToLibrary, setPanel, useWorkspace } from "@/store/workspace";
import { Formula, Icon, Sheet, SheetHeader } from "./ui";

type Tab = "molecules" | "reactions" | "constants" | "saved";

export function AtlasDrawer() {
  const open = useWorkspace((s) => s.panel === "atlas");
  const ready = useWorkspace((s) => s.ready);
  const library = useWorkspace((s) => s.library);
  const hasMolecule = useWorkspace((s) => (s.summary?.atoms ?? 0) > 0);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("molecules");
  const [name, setName] = useState("");
  const data = useMemo(() => (ready ? searchAtlas(q) : { molecules: [], reactions: [], constants: [] }), [q, ready]);

  const groups = useMemo(() => {
    const m = new Map<string, typeof data.molecules>();
    for (const e of data.molecules) m.set(e.category, [...(m.get(e.category) ?? []), e]);
    return [...m.entries()];
  }, [data]);

  const load = (smiles: string, title?: { name: string; formula: string; note?: string }) => {
    if (loadSmiles(smiles, true, title)) setPanel("atlas");
  };

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "molecules", label: "Molecules", count: data.molecules.length },
    { id: "reactions", label: "Reactions", count: data.reactions.length },
    { id: "constants", label: "Constants", count: data.constants.length },
    { id: "saved", label: "Saved", count: library.length },
  ];

  return (
    <Sheet open={open} from="right" label="Chemical Atlas" className="dock absolute inset-y-0 right-0 z-30 flex w-[min(440px,100%)] flex-col border-l">
      <SheetHeader title="Chemical Atlas" onClose={() => setPanel("atlas")} />
      <div className="border-b border-line px-4 py-3">
        <div className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3">
            <Icon.search />
          </span>
          <input className="field !pl-9" type="search" placeholder="Search by name, formula or class" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the atlas" data-testid="atlas-search" />
        </div>
        <div className="atlas-tabs mt-2 gap-0.5" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className="ctl !min-h-8 !px-2.5 text-[12.5px]" data-on={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
              <span className="num text-[11px] text-ink-3">{t.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="scroll min-h-0 flex-1 px-2 py-3">
        {tab === "molecules" &&
          (groups.length === 0 ? (
            <Empty text={`Nothing matches "${q}". Try a formula such as C6H6, or paste a SMILES string in the bar below.`} />
          ) : (
            groups.map(([cat, items]) => (
              <div key={cat} className="mb-3">
                <h3 className="label px-2 pb-1 text-signal">{cat}</h3>
                <ul>
                  {items.map((e) => (
                    <li key={e.id} className="row flex items-center gap-2 rounded-ctl px-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[13.5px] font-bold">{e.name}</p>
                        <p className="mt-0.5 text-[12px] text-ink-2">
                          <span className="num text-ink">
                            <Formula value={e.formula} />
                          </span>
                          {e.note && <span className="ml-2">{e.note}</span>}
                        </p>
                      </div>
                      <button className="ctl ctl-quiet shrink-0 !min-h-8 text-[12.5px]" onClick={() => load(e.smiles, { name: e.name, formula: e.formula, note: e.note })} data-testid={`atlas-${e.id}`}>
                        Load into 3D
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ))}

        {tab === "reactions" &&
          (data.reactions.length === 0 ? (
            <Empty text={`No named reaction matches "${q}".`} />
          ) : (
            <ul className="space-y-1.5 px-1.5">
              {data.reactions.map((r) => (
                <li key={r.id} className="rounded-ctl border border-line p-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[13.5px] font-medium">{r.name}</p>
                    <span className="text-[11.5px] text-ink-3">{r.class}</span>
                  </div>
                  <p className="mt-1 text-[12.5px] leading-snug text-ink-2">{r.note}</p>
                  <div className="mt-2 flex gap-1">
                    <button className="ctl ctl-quiet !min-h-8 text-[12.5px]" onClick={() => load(r.reactants)} data-testid={`rxn-${r.id}`}>
                      Load reactants
                    </button>
                    <button className="ctl !min-h-8 text-[12.5px]" onClick={() => load(r.products)}>
                      Load products
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ))}

        {tab === "constants" && (
          <ul className="px-1.5">
            {data.constants.map((c) => (
              <li key={c.symbol} className="flex items-baseline gap-2 border-b border-line py-1.5 text-[13px] last:border-0">
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span className="num text-ink-2">{c.symbol.replace("_", " ")}</span>
                <span className="num">{c.value}</span>
                <span className="w-20 text-right text-[12px] text-ink-2">{c.unit}</span>
              </li>
            ))}
          </ul>
        )}

        {tab === "saved" && (
          <div className="px-1.5">
            <form
              className="mb-3 flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                void saveToLibrary(name);
                setName("");
              }}
            >
              <input className="field" placeholder="Name the current molecule" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name for the saved molecule" />
              <button className="ctl ctl-quiet shrink-0" disabled={!hasMolecule}>
                Save
              </button>
            </form>
            {library.length === 0 ? (
              <Empty text="Molecules you save stay on this device. Nothing is uploaded." />
            ) : (
              <ul>
                {[...library].reverse().map((item) => (
                  <li key={item.id} className="row flex items-center gap-2 rounded-ctl px-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[13.5px] font-bold">{item.name}</p>
                      <p className="num text-[12px] text-ink-2">
                        <Formula value={item.formula} /> {item.flat ? "sketch" : "3D model"}
                      </p>
                    </div>
                    <button className="ctl ctl-quiet !min-h-8 text-[12.5px]" onClick={() => openLibraryItem(item)}>
                      Open
                    </button>
                    <button className="ctl !min-h-8 !px-2" onClick={() => item.id !== undefined && void deleteFromLibrary(item.id)} aria-label={`Delete ${item.name}`}>
                      <Icon.trash />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-3 py-6 text-center text-[13px] text-ink-2">{text}</p>;
}
