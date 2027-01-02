import type { Metadata } from "next";
import { Check } from "@phosphor-icons/react/dist/ssr";
import { Changed, Folds, Mail, PlainPage } from "@/components/plain-page";
import { APP_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Terms", description: `What you can expect of ${APP_NAME}, and what we ask of you.` };

const SHORT = [
  `${APP_NAME} is free and still new, so things can change or break.`,
  "You’re 16 or older.",
  "What you add stays yours.",
  "Only share what you may share, and nothing that hurts people.",
  "You can stop at any time and take your logs with you.",
];

export default function TermsPage() {
  return (
    <PlainPage title="Terms">
      <ul className="mt-5 grid gap-3.5 px-1 text-[17px] leading-snug">
        {SHORT.map((t) => <li key={t} className="flex gap-3"><Check size={20} weight="bold" className="mt-0.5 shrink-0 text-tk" aria-hidden />{t}</li>)}
      </ul>
      <Folds rows={[
        ["What you can expect", <>
          <p>We do our best, but can’t promise that everything always works, or that every date, place and name is right. Check opening hours and the like with the place itself.</p>
          <p>We make a copy of your logs every night. Download them in Settings now and then if they matter to you.</p>
          <p>If we ever stop, we tell you in time to take your logs with you.</p>
        </>],
        ["What you add", <>
          <p>It stays yours. You allow us to keep it, and to show it to the people you share it with, also in the pictures {APP_NAME} makes for sharing.</p>
          <p>Add only photos and texts that you may share. Nothing illegal, hateful or meant to hurt somebody, and nobody’s private life without their yes.</p>
          <p>A place that you add to one of our lists, or an edit that you suggest, can stay for others when you leave.</p>
          <p>Are you paid for a list? Then say so with the switch “I’m paid for this list”.</p>
        </>],
        ["When something is wrong", <>
          <p>Report a list on its own page, or write to <Mail />.</p>
          <p>We can take down a list that breaks these rules, and close an account that keeps doing so. We tell you why, and you can answer.</p>
        </>],
        ["The law", <>
          <p>Dutch law applies. The rules that protect you as a consumer where you live stay as they are.</p>
          <p>If {APP_NAME} ever gets a new owner, these terms move along with it, and we tell you before that happens.</p>
          <p>If something important here changes, we tell you in the app first.</p>
        </>],
      ]} />
      <Changed on="2 January 2027" />
    </PlainPage>
  );
}
