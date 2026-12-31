import { Client } from "pg";
import { allMigrations, connection } from "./connection.mts";
import { Steps } from "./load.mts";
import { SAME_ANSWERS } from "./one-answer.mts";

/**
 * Two words for one kind of museum become one ("War" is "Military"; Alex, 31 December 2026). The words are in one-answer.mts, which
 * every load reads too, so the old ones don't come back.
 *
 *   node scripts/import/same-answers.mts             says how many, changes nothing
 *   node scripts/import/same-answers.mts --apply     changes them, 25 at a time, with a rest after each step
 *
 * By hand and in a quiet hour. Stopped halfway it goes on where it was. It prints which things had which word, to put back by hand.
 */
const PER_STEP = 25;

export type Old = { id: string; key: string; was: string };
export async function oldAnswers(db: Client): Promise<Old[]> {
  const { rows } = await db.query<Old>(`
    select e.id, s.key, e.attributes ->> s.key as was
    from (select k.key, w.key as old from jsonb_each($1::jsonb) k cross join lateral jsonb_each(k.value) w) s
    join public.entity_types t on t.key = 'museum'
    join public.entities e on e.entity_type_id = t.id and e.attributes ->> s.key = s.old
    where e.status <> 'merged' order by e.id`, [JSON.stringify(SAME_ANSWERS)]);
  return rows;
}

/** One step. The trigger on `entities` counts the parts again ("Military museums"). */
export async function toOneAnswer(db: Client, olds: Old[]): Promise<void> {
  await db.query(`
    update public.entities e set attributes = case when w.now is null then e.attributes - o.key else jsonb_set(e.attributes, array[o.key], to_jsonb(w.now)) end, updated_at = now()
    from jsonb_to_recordset($1::jsonb) o(id bigint, key text, was text)
    cross join lateral (select $2::jsonb -> o.key ->> o.was as now) w
    where e.id = o.id and e.attributes ->> o.key = o.was`, [JSON.stringify(olds), JSON.stringify(SAME_ANSWERS)]);
}

if (process.argv[1] === import.meta.filename) {
  const apply = process.argv.includes("--apply"), db = new Client(await connection());
  await db.connect();
  try {
    if (apply) await allMigrations(db);
    const todo = await oldAnswers(db);
    console.log(`${todo.length} things with a word we no longer use`);
    if (apply && todo.length) {
      const steps = new Steps(db, true);
      await steps.start();
      try {
        for (let at = 0; at < todo.length; at += PER_STEP) {
          const some = todo.slice(at, at + PER_STEP);
          await steps.one(() => toOneAnswer(db, some));
          console.log(some.map((o) => `${o.id} ${o.was}`).join(", "));
        }
      } finally {
        await steps.end();
      }
      console.log(`${(await oldAnswers(db)).length} left`);
    }
  } finally {
    await db.end();
  }
}
