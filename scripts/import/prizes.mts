// Prizes add up: a list only knows its own prize, so what it brings must never take another one off a thing.

const name = (x: string) => `regexp_replace(coalesce(${x} ->> 'name', ${x} #>> '{}'), ' \\d{4}$', '')`;
const array = (x: string) => `(case when jsonb_typeof(${x}) = 'array' then ${x} else '[]' end)`;

/** In SQL: the prizes `had`, with those of `now` added. Of a prize that `now` knows, what it says counts. Written as {name, year} or as "Tony Best Play 1948". */
export const addPrizes = (had: string, now: string): string => `(select coalesce(jsonb_agg(p.x order by p.at), '[]') from (
  select a.x, a.at from jsonb_array_elements(${array(had)}) with ordinality a(x, at)
    where ${array(now)} @> jsonb_build_array(a.x) or ${name("a.x")} not in (select ${name("b")} from jsonb_array_elements(${array(now)}) b)
  union all select b.x, 1000 + b.at from jsonb_array_elements(${array(now)}) with ordinality b(x, at)
    where not ${array(had)} @> jsonb_build_array(b.x)) p)`;

/** In SQL: another list vouches for this thing too. It has a prize that `now` doesn't know, or gets its first one from it. */
export const anotherPrizeList = (had: string, now: string): string => `((coalesce(${had}, ${now}) is not null) and not coalesce((
  select bool_and(${name("h")} in (select ${name("x")} from jsonb_array_elements(${array(now)}) x)) from jsonb_array_elements(${array(had)}) h), false))`;
