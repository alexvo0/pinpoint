"use client";

import { useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowsMerge, CopySimple, Export, Eye, EyeSlash, Flag, House, Lightbulb, ListChecks, NotePencil, PencilSimple, SealCheck } from "@phosphor-icons/react";
import { followChoices } from "@/app/actions";
import { setListHidden } from "@/app/profile-actions";
import { mergedInto, undoMerge, type MergedInto } from "@/app/merge-actions";
import { copyList } from "@/app/own-list-actions";
import { FollowSheet } from "@/components/follow-sheet";
import { OwnSettings, type Hidden, type Settings } from "@/components/follow-button";
import { followList } from "@/components/way-sheet";
import { ListAbout, type About } from "@/components/list-about";
import { SuggestPanel } from "@/components/make/suggest-to";
import { useRemoveTicks } from "@/components/remove-ticks";
import { ShareOwn } from "@/components/make/share-own";
import { MoreMenu } from "@/components/more-menu";
import { SuggestEdit } from "@/components/suggest-edit";
import { showToast } from "@/components/toast";
import { VersionSheet } from "@/components/version-sheet";
import type { Mark } from "@/lib/list-mark";
import { sourceName } from "@/lib/own-lists";
import type { FollowChoices } from "@/lib/list-parts";
import { sharePath } from "@/lib/share";

const dayMonth = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
/** The three dots on a list. The maker edits where others suggest an edit. `left`: its maker took it back, so nobody can change or share it. */
export function ListMenu({ listId, name, category, mark, about, mine, adds, settings, hides = null, onlyMe, left, guest, signedIn, parts, part, partName, fact, typeId, copyable, share, ticks = null }: {
  listId: string; name: string; /** What it is a list of. */ category: string | null; /** What Share sends: this list, or the part that stands here as one. */ share: { path: string; name: string; /** Not a part of it. */ whole?: boolean }; mark: Mark | null; about: About; mine: boolean; /** Somebody else’s, and you may put things on it. */ adds: boolean; onlyMe: boolean; left: boolean; /** Private, and shared with you by link. */ guest: boolean; signedIn: boolean;
  /** Your own list: how you follow it. */ settings: Settings | null; /** You did something on it without following it whole: whether you hid that. Null: nothing to choose here. */ hides?: Hidden; /** Parts of it can be followed. */ parts: boolean; /** The part on screen. */ part: string | null; partName: string | null; /** The type on screen: its number, and how the address says it ("setting:indoor"). */ typeId: string | null; fact: string | null; copyable: boolean; /** What "Remove all my ticks" is about: the list, or the part that stands here as one. Null: not here. */ ticks?: { some: boolean; part: string | null; fact: string | null } | null;
}) {
  const router = useRouter();
  const path = usePathname();
  const who = useRef<HTMLDialogElement>(null), suggest = useRef<HTMLDialogElement>(null), report = useRef<HTMLDialogElement>(null);
  const [ask, setAsk] = useState<FollowChoices | null>(null);
  const [idea, setIdea] = useState(false);
  const [shareOwn, setShareOwn] = useState(false);
  const [home, setHome] = useState(false);
  const [versions, setVersions] = useState(false);
  const [pending, start] = useTransition();
  // What was merged into it, up to thirty days ago. Only asked when somebody opens the menu.
  const [merged, setMerged] = useState<MergedInto[]>([]);
  const remove = useRemoveTicks({ listId, name: share.name, category, part: ticks?.part ?? null, fact: ticks?.fact ?? null, some: !!ticks?.some });
  const look = () => {
    if (ticks) remove.look();
    if (signedIn && !left && !guest) void mergedInto(listId).then(setMerged, () => {});
  };
  const back = (m: MergedInto) => start(async () => {
    const r = await undoMerge(m.id, false).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return showToast({ title: "That didn\u2019t work", line: r.error });
    showToast({ title: `${m.name} is back` });
    router.push(`/l/${r.data.slug}`);
  });
  const choose = () => start(async () => {
    const c = await followChoices(listId, part ?? typeId).catch(() => null);
    if (c) setAsk({ ...c, mode: "part" }); else showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const follow = () => start(async () => {
    const r = await followList(listId, null, path).catch(() => ({ ok: false }));
    showToast(r.ok ? { title: `${name} is on Home` } : { title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const hide = () => start(async () => {
    const r = await setListHidden(listId, !hides).catch(() => ({ ok: false }));
    showToast(r.ok ? { title: hides ? "Others see it again" : "Only you see it now" } : { title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const copy = () => {
    if (!signedIn) return router.push(`/login?next=${encodeURIComponent(path)}`);
    start(async () => {
      const r = await copyList(listId).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
      if (!r.ok) return showToast({ title: "That didn\u2019t work", line: r.error });
      setVersions(false);
      showToast({ title: "This version is yours", line: "Only you see it" });
      router.push(`/make/${r.data.id}`);
    });
  };
  const byMaker = about.by.kind === "person";
  const byPerson = about.by.kind === "person" && !mine && !left && !guest;
  return (
    <>
      <MoreMenu label="More about this list" onOpen={look} items={[
        ...(onlyMe ? (mine ? [{ label: "Share", icon: <Export size={21} />, onSelect: () => router.push(`/make/${listId}?tab=people`) }] : []) : left ? [] : [{ label: "Share", icon: <Export size={21} />, onSelect: () => (mine && share.whole ? setShareOwn(true) : void sharePath(share.path, share.name)) }]),
        ...(signedIn && parts ? [{ label: "Choose what you follow", icon: <ListChecks size={21} />, onSelect: choose }] : []),
        ...(settings ? [settings.followed ? { label: settings.yours ? "On your Home" : "Following", icon: <House size={21} />, onSelect: () => setHome(true) } : { label: "Follow it, for on Home", icon: <House size={21} />, onSelect: follow }] : []),
        ...(hides !== null ? [hides ? { label: "Let others see it", icon: <Eye size={21} />, onSelect: hide } : { label: "Hide from others", icon: <EyeSlash size={21} />, onSelect: hide }] : []),
        ...(mine ? [{ label: "Edit list", icon: <PencilSimple size={21} />, onSelect: () => router.push(`/make/${listId}`) }]
          : [...(adds ? [{ label: "Edit list", icon: <PencilSimple size={21} />, onSelect: () => router.push(`/make/${listId}`) }] : []), { label: "Make your own version", icon: <CopySimple size={21} />, onSelect: () => setVersions(true) }]),
        ...merged.map((m) => ({ label: `Bring back ${m.name}`, line: `Until ${dayMonth(m.until)}`, icon: <ArrowsMerge size={21} />, onSelect: () => back(m) })),
        ...(mine || left || adds ? [] : [byMaker && signedIn ? { label: "Suggest something", icon: <Lightbulb size={21} />, onSelect: () => setIdea(true) } : { label: "Suggest an edit", icon: <NotePencil size={21} />, onSelect: () => suggest.current?.showModal() }]),
        // Left out when a list of facts has nothing to say about itself.
        ...(mark || about.by.kind !== "pinpoint" || about.line || about.source || about.data ? [{ label: "About this list", icon: <SealCheck size={21} />, onSelect: () => who.current?.showModal() }] : []),
        ...(byPerson ? [{ label: "Report this list", icon: <Flag size={21} />, onSelect: () => report.current?.showModal() }] : []),
        ...(ticks ? remove.items : []),
      ]} />
      {remove.sheet}
      {ask && <FollowSheet listId={listId} name={name} choices={ask} onClose={() => setAsk(null)} />}
      {shareOwn && <ShareOwn listId={listId} name={name} path={share.path} onClose={() => setShareOwn(false)} />}
      {home && settings && <OwnSettings listId={listId} {...settings} onClose={() => setHome(false)} />}
      {idea && <SuggestPanel list={{ id: listId, name, category, by: about.by.name, on: [], open: !guest }} onClose={() => setIdea(false)} />}
      {versions && <VersionSheet from={`/make?from=${listId}${part ? `&part=${part}` : ""}${fact ? `&fact=${encodeURIComponent(fact)}` : ""}`} name={sourceName({ name, part: partName, fact })} pending={pending} onCopy={copyable ? copy : null} onClose={() => setVersions(false)} />}
      <ListAbout ref={who} mark={mark} about={about} />
      {!mine && !left && !guest && <SuggestEdit ref={suggest} listId={listId} signedIn={signedIn} />}
      {byPerson && <SuggestEdit ref={report} listId={listId} signedIn={signedIn} report />}
    </>
  );
}
