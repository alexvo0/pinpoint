"use client";

import { useState } from "react";
import { CARD, Folded } from "@/components/my-logs";
import { QuickLog as QuickLogLine } from "@/components/quick-log";
import type { EntityLog, FieldDef } from "@/lib/data";
import { isBare } from "@/lib/log-lines";
import { QuickLog } from "@/lib/quick-log";
import { spottedFields } from "@/lib/ways";

/**
 * On the page of a car somebody spotted: when, and a note. It opens by itself right after the tick, and everything saves by itself.
 * Its photos stand below it, like those of a log.
 */
export function SpottedLog({ entityId, name, fields, log, photos }: { entityId: string; name: string; fields: FieldDef[]; /** Null: not spotted yet. */ log: EntityLog | null; photos: number }) {
  const [saver, setSaver] = useState<QuickLog | null>(null), [was, setWas] = useState(!!log);
  const start = () => setSaver(new QuickLog({ id: entityId, name, way: "spotted" }));
  if (!!log !== was) { setWas(!!log); if (!log) setSaver(null); else if (isBare(log)) start(); }
  if (!log) return null;
  return (
    <section className="mt-6" aria-label="Spotted">
      <h2 className="mb-2 text-sm font-medium text-mut">Your log</h2>
      <div className={CARD}>
        {saver ? (
          <>
            <div className="flex min-h-11 items-center justify-between gap-3 px-4 pt-1">
              <h3 className="font-medium">Spotted</h3>
              <button type="button" onClick={() => setSaver(null)} className="-mr-2 min-h-11 px-2 text-[15px] font-medium text-acc">Done</button>
            </div>
            {/* Photos have their own button below the card. */}
            <QuickLogLine flat t={{ id: entityId, fields: spottedFields(fields).filter((f) => f.key !== "photos") }} saver={saver} had={{ log, photos }} />
          </>
        ) : <Folded log={log} label="Spotted" onOpen={start} />}
      </div>
    </section>
  );
}
